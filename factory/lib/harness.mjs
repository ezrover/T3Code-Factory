// Harness baseline and drift (F-601..F-604). Digests rule and skill files of the harness repository, never mtimes.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { insideReal } from "./git.mjs";

const ROOTS = ["CLAUDE.md", "AGENTS.md", "skills", "rules", "docs/agents", "hooks", "scripts"];
function walk(dir, out, seen = new Set()) {
  const real = realpathSync(dir);
  if (seen.has(real)) return;
  seen.add(real);
  for (const n of readdirSync(dir).sort()) {
    if (n === ".git" || n === "node_modules") continue;
    const p = join(dir, n); const s = statSync(p);
    if (s.isDirectory()) walk(p, out, seen); else if (/\.(md|json|ya?ml|txt|m?js|py|sh)$/i.test(n)) out.push(p);
  }
}
/** Deterministic digest of the rule and skill files: path and content only, so mtimes never change it. */
export function digestAgentsRepo(repoPath) {
  if (!repoPath) throw new Error("harness.agentsRepoPath is not set");
  if (!existsSync(repoPath)) throw new Error(`harness repository not found: ${repoPath}`);
  const files = [];
  for (const r of ROOTS) { const p = join(repoPath, r); if (!existsSync(p)) continue; if (statSync(p).isDirectory()) walk(p, files); else files.push(p); }
  const h = createHash("sha256");
  const parts = files.map((f) => ({ path: relative(repoPath, f).replaceAll("\\", "/"), sha: createHash("sha256").update(readFileSync(f)).digest("hex") }));
  for (const p of parts) h.update(p.path + "\0" + p.sha + "\n");
  let commit = ""; try { commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoPath, encoding: "utf8" }).trim(); } catch { commit = "(not a git repository)"; }
  return { commit, digest: h.digest("hex"), fileCount: parts.length, coverage: "rule and skill files only; installed plugin copies are not covered" };
}
/** F-604: the rules a run is held to: the configured harness repository, else the Factory's own folder with its skills. */
export const harnessRoot = (settings, factoryRepo) => settings.harness?.agentsRepoPath || join(factoryRepo, "factory");
/** F-602: drift between the approved baseline and now. */
export function drift(baseline, current) {
  if (baseline.digest === current.digest) return { drifted: false };
  return { drifted: true, message: `The rule and skill files changed since plan approval (baseline ${baseline.digest.slice(0, 8)}, now ${current.digest.slice(0, 8)}).` };
}
/** F-603: a proposal may be written only under the Factory goal folder, never the harness repository. */
export function assertProposalPath(path, goalDir, agentsRepoPath) {
  if (agentsRepoPath && insideReal(agentsRepoPath, path)) throw new Error("proposals must not be written into the harness repository");
  if (!insideReal(goalDir, path)) throw new Error("proposals are written only inside the goal folder");
}
