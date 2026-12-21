#!/usr/bin/env node
// One-time install for the Factory (F-101, F-110). Copies factory.ts and lib/*.mjs into the T3 workflows folder.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmdirSync, rmSync, writeFileSync, realpathSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSettings } from "./lib/settings.mjs";
import { git } from "./lib/git.mjs";
import { withProjectMode } from "./lib/inherit.mjs";
import { options, reportFailure } from "./lib/cli.mjs";
import { outputPath } from "./lib/files.mjs";

const SRC = dirname(fileURLToPath(import.meta.url));
const ENTRIES = ["factory.ts", "factory-hook.ts", "factory-recurring.ts", "factory-monitor.ts", "factory-intake.ts"];
const LIBDIR = "factory-lib";
const MANIFEST = join(LIBDIR, ".manifest.json");
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

export function workflowsDir({ home, env = process.env } = {}) {
  if (home) return join(home, ".t3", "workflows");
  if (env.T3CODE_WORKFLOWS) return resolve(env.T3CODE_WORKFLOWS);
  if (env.T3CODE_HOME) return join(resolve(env.T3CODE_HOME), "workflows");
  return join(homedir(), ".t3", "workflows");
}

const RUNTIME_MODES = ["approval-required", "auto-accept-edits", "auto", "full-access"];

/** Prepare a project without overwriting its existing policy or committing anything. */
export function setupProject({ project, agentsRepo, dir, projectId, runtimeMode }) {
  if (runtimeMode !== undefined && !RUNTIME_MODES.includes(runtimeMode)) {
    throw new Error(`--runtime-mode must be one of ${RUNTIME_MODES.join(", ")}`);
  }
  const root = realpathSync(project);
  if (realpathSync(git(root, "rev-parse", "--show-toplevel")) !== root) throw new Error("--project must name the repository root");
  const file = join(root, ".factory.json");
  const existing = existsSync(file);
  const raw = existing ? JSON.parse(readFileSync(file, "utf8")) : { factoryFolder: ".factory-records" };
  const settings = parseSettings(JSON.stringify(raw), file);
  const requested = agentsRepo ? realpathSync(agentsRepo) : settings.harness.agentsRepoPath;
  if (requested && !existsSync(join(requested, "AGENTS.md"))) throw new Error("--agents-repo must point to a rules repository with an AGENTS.md.");
  if (settings.harness.agentsRepoPath && agentsRepo && realpathSync(settings.harness.agentsRepoPath) !== requested) throw new Error("Existing harness.agentsRepoPath differs; edit .factory.json explicitly.");
  const next = requested ? { ...raw, harness: { ...raw.harness, agentsRepoPath: requested.replaceAll("\\", "/") } } : raw;
  const cfg = parseSettings(JSON.stringify(next), file);
  const targetMode = runtimeMode ?? cfg.agents.permissionMode;
  let settingsFile, t3Settings, current;
  if (projectId) {
    settingsFile = join(dir, "..", "userdata", "settings.json");
    t3Settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    if (t3Settings.workflowsEnabled !== true) throw new Error(workflowsOffMessage(dir));
    current = t3Settings.projectSettingsOverrides?.[projectId]?.defaultRuntimeMode;
    if (current && current !== targetMode && runtimeMode === undefined) {
      throw new Error(`Project override is ${current}; change it explicitly in T3 Code to ${cfg.agents.permissionMode} (or pass --runtime-mode ${current}).`);
    }
  }
  if (!existing || (requested && !settings.harness.agentsRepoPath)) writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
  if (settingsFile && current !== targetMode) {
    const temp = `${settingsFile}.factory-${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(withProjectMode(t3Settings, projectId, targetMode), null, 2) + "\n", { flag: "wx" });
    renameSync(temp, settingsFile);
  }
  return { file, mode: targetMode };
}

const neededLibs = () => {
  const seen = new Set();
  const queue = ENTRIES.map((e) => join(SRC, e));
  while (queue.length) {
    const src = readFileSync(queue.pop(), "utf8");
    for (const [, name] of src.matchAll(/from\s+["'](?:\.\/factory-lib\/|\.\/)([a-z0-9_-]+\.mjs)["']/g)) {
      if (name === "source.mjs" || seen.has(name)) continue;
      const full = join(SRC, "lib", name);
      if (existsSync(full)) { seen.add(name); queue.push(full); }
    }
  }
  return [...seen].sort();
};

const sources = () => [
  ...ENTRIES.map((e) => [join(SRC, e), e]),
  ...neededLibs().map((f) => [join(SRC, "lib", f), join(LIBDIR, f)]),
];

function readManifest(dir) {
  const p = outputPath(dir, MANIFEST);
  if (!existsSync(p)) return { files: {} };
  const manifest = JSON.parse(readFileSync(p, "utf8"));
  if (!manifest?.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) throw new Error(`Invalid installation manifest at ${p}. Restore the manifest and retry.`);
  return manifest;
}

/** F-102: are Workflows on in this T3 home? Returns an instruction when not, else null. */
export function workflowsOffMessage(dir) {
  const settings = join(dir, "..", "userdata", "settings.json");
  let on = false;
  try { on = JSON.parse(readFileSync(settings, "utf8")).workflowsEnabled === true; } catch { on = false; }
  return on ? null : "Workflows are off in T3 Code. Turn on Settings > Labs > Workflows (or set workflowsEnabled to true in ~/.t3/userdata/settings.json), then start the Factory. No records were created.";
}

/** The nearest package.json above the workflows, when it makes T3 Code read them as CommonJS and load none. Else null. */
export function commonjsPackageAbove(dir) {
  for (let at = resolve(dir); ; at = dirname(at)) {
    const file = join(at, "package.json");
    if (existsSync(file)) {
      try { return JSON.parse(readFileSync(file, "utf8")).type === "commonjs" ? file : null; } catch { return null; }
    }
    if (dirname(at) === at) return null;
  }
}

/** Install. Returns { action, files } or throws with the reason. A foreign file blocks unless force. */
export function install({ dir, force = false }) {
  const manifest = readManifest(dir);
  const plan = sources();
  const source = join(LIBDIR, "source.mjs");
  const owned = (rel) => manifest.files[rel] ?? manifest.files[rel.replaceAll("\\", "/")];
  for (const [, rel] of [...plan, [null, source]]) {
    const dest = outputPath(dir, rel);
    // source.mjs is generated for this checkout and is refreshed on every upgrade.
    if (rel !== source && existsSync(dest) && owned(rel) && sha(dest) !== owned(rel) && !force) {
      throw new Error(`${dest} has local changes. Save them before using --force to replace the file.`);
    }
    if (existsSync(dest) && !owned(rel) && !force) {
      throw new Error(`${dest} exists and is not owned by the Factory. Rename it, or pass --force to replace it.`);
    }
  }
  let changed = 0;
  mkdirSync(join(dir, LIBDIR), { recursive: true });
  const files = {};
  for (const [src, rel] of plan) {
    const dest = join(dir, rel);
    const digest = sha(src);
    files[rel] = digest;
    if (existsSync(dest) && sha(dest) === digest) continue;
    copyFileSync(src, dest); changed++;
  }
  // F-902: the installed workflow needs to know where its own source is, to improve it after a run.
  const sourceDest = join(dir, source);
  const sourceBody = `export const repo = ${JSON.stringify(resolve(SRC, ".."))};\n`;
  const sourceDigest = createHash("sha256").update(sourceBody).digest("hex");
  if (!existsSync(sourceDest) || sha(sourceDest) !== sourceDigest) { writeFileSync(sourceDest, sourceBody); changed++; }
  files[source.replaceAll("\\", "/")] = sourceDigest;
  // Prune previously manifest-owned files that are no longer needed by the workflows (if unmodified).
  const KNOWN = /^(factory(-hook|-recurring|-monitor|-intake)?\.ts|factory-lib[\\/][a-z0-9_-]+\.mjs)$/;
  const currentKeys = new Set(Object.keys(files).map((k) => k.replaceAll("\\", "/")));
  for (const [rel, prevDigest] of Object.entries(manifest.files)) {
    const norm = rel.replaceAll("\\", "/");
    if (currentKeys.has(norm) || !KNOWN.test(rel)) continue;
    const stale = outputPath(dir, rel);
    if (existsSync(stale) && (force || sha(stale) === prevDigest)) { rmSync(stale); changed++; }
  }
  writeFileSync(join(dir, MANIFEST), JSON.stringify({ files }, null, 2) + "\n");
  return { action: changed === 0 ? "unchanged" : "installed", files: Object.keys(files) };
}

/** Uninstall removes only files recorded in the manifest, and only if still unmodified unless force. */
export function uninstall({ dir, force = false }) {
  const manifest = readManifest(dir);
  const removed = [], kept = [];
  const KNOWN = /^(factory(-hook|-recurring|-monitor|-intake)?\.ts|factory-lib[\\/][a-z0-9_-]+\.mjs)$/;
  for (const [rel, digest] of Object.entries(manifest.files)) {
    if (!KNOWN.test(rel)) { kept.push(rel); continue; }
    const p = outputPath(dir, rel);
    if (!existsSync(p)) continue;
    if (sha(p) !== digest && !force) { kept.push(rel); continue; }
    rmSync(p); removed.push(rel);
  }
  if (kept.length === 0) { rmSync(join(dir, MANIFEST), { force: true }); try { rmdirSync(join(dir, LIBDIR)); } catch { /* not empty: leave it */ } }
  return { removed, kept };
}

/** Clear post-install/setup guidance for finding Workflows and answering gates in T3 Code or via CLI. */
export function nextStepsMessage({ cmd, projectFile, mode, hasProjectId, workflowsOff }) {
  const lines = [];
  if (cmd === "setup") {
    lines.push(`Project configured: ${projectFile}.`);
    lines.push(`Next steps:`);
    lines.push(`  1. Review and commit .factory.json on your project's default branch (Factory reads the committed copy).`);
    lines.push(`     Optional: add ".factory-records/" to .gitignore if goal records should remain local.`);
    if (!hasProjectId) {
      lines.push(`  2. Set the project's default runtime mode to "${mode}" in T3 Code (or re-run setup with --project-id <id>).`);
    }
  } else {
    lines.push(`Next steps:`);
  }
  if (workflowsOff) {
    lines.push(`  - ${workflowsOff}`);
    lines.push(`  - Reload or reopen T3 Code after turning Workflows on so the Workflows view appears.`);
  }
  lines.push(`  - Verify workflows loaded: t3 workflow hooks`);
  lines.push(`  - Approve gates in the project sidebar (default): every waiting gate automatically spawns a visible no-worktree thread ("Needs approval (<gate>): <goalId>") to review diffs/plans and approve.`);
  lines.push(`  - Or open Workflows in T3 Code: press Cmd+K (macOS) or Ctrl+K (Windows/Linux) -> "Open workflows" (/workflows -> Needs you).`);
  lines.push(`    If you do not see Workflows in the UI, verify Settings > Labs > Workflows is on for this environment and reload T3 Code.`);
  lines.push(`  - Approve or inspect gates from CLI anytime:`);
  lines.push(`      t3 workflow questions`);
  lines.push(`      t3 workflow signal '{"choice":"Approve"}' --run <run-id> --wait gate-plan`);
  return lines.join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  try {
    const opt = options(rest, cmd === "setup" ? ["home", "project", "agents-repo", "project-id", "runtime-mode"] : ["home"], ["force"]);
    const force = opt("--force", false);
    const dir = workflowsDir({ home: opt("--home") });
    if (cmd === "install" || cmd === "setup") {
      if (cmd === "setup" && !opt("--project")) throw new Error("setup requires --project <repository root>");
      const r = install({ dir, force }); console.log(`${r.action}: ${dir}`);
      const blocking = commonjsPackageAbove(dir);
      if (blocking) console.warn(`Warning: ${blocking} sets "type": "commonjs", so T3 Code cannot load the workflows. Remove that line, or move the file if you do not use it.`);
      let p;
      if (cmd === "setup") {
        p = setupProject({ project: opt("--project"), agentsRepo: opt("--agents-repo"), projectId: opt("--project-id"), runtimeMode: opt("--runtime-mode"), dir });
      }
      const off = workflowsOffMessage(dir);
      console.log(nextStepsMessage({ cmd, projectFile: p?.file, mode: p?.mode, hasProjectId: Boolean(opt("--project-id")), workflowsOff: off }));
    }
    else if (cmd === "uninstall") { const r = uninstall({ dir, force }); console.log(`removed ${r.removed.length} file(s)${r.kept.length ? `; kept modified: ${r.kept.join(", ")}` : ""}`); }
    else { console.error("usage: node install.mjs install|uninstall [--home <dir>] [--force]\n       node install.mjs setup --project <repo> [--agents-repo <rules repo>] [--project-id <id>] [--runtime-mode <mode>] [--home <dir>]"); process.exit(2); }
  } catch (error) { reportFailure(error); }
}
