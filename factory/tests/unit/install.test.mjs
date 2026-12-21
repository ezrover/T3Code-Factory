import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, uninstall, workflowsDir, setupProject, nextStepsMessage } from "../../install.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fresh = () => { const d = mkdtempSync(join(tmpdir(), "fac-inst-")); return join(d, ".t3", "workflows"); };

test("setup configures a throwaway repository and isolated T3 mode without replacing policy", () => {
  const dir = fresh(), project = join(dir, "..", "..", "project"), agentsRepo = join(project, "agents");
  mkdirSync(agentsRepo, { recursive: true });
  writeFileSync(join(agentsRepo, "AGENTS.md"), "# rules\n");
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  mkdirSync(join(dir, "..", "userdata"), { recursive: true });
  const sf = join(dir, "..", "userdata", "settings.json");
  writeFileSync(sf, JSON.stringify({ workflowsEnabled: true, projectSettingsOverrides: { other: { defaultRuntimeMode: "auto-accept-edits" } } }));
  install({ dir });
  const { file } = setupProject({ project, agentsRepo, dir, projectId: "test" });
  const cfg = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(cfg.factoryFolder, ".factory-records");
  assert.equal(JSON.parse(readFileSync(sf)).projectSettingsOverrides.test.defaultRuntimeMode, "auto");
  assert.equal(JSON.parse(readFileSync(sf)).projectSettingsOverrides.other.defaultRuntimeMode, "auto-accept-edits");
  writeFileSync(file, JSON.stringify({ ...cfg, custom: 42 }));
  const before = readFileSync(file, "utf8");
  setupProject({ project, agentsRepo, dir, projectId: "test" });
  assert.equal(readFileSync(file, "utf8"), before);
  const state = JSON.parse(readFileSync(sf)); state.projectSettingsOverrides.test.defaultRuntimeMode = "approval-required";
  writeFileSync(sf, JSON.stringify(state));
  assert.throws(() => setupProject({ project, agentsRepo, dir, projectId: "test" }), /change it explicitly/);
  // Explicit --runtime-mode updates only the target project's T3 override without writing full-access into .factory.json.
  const explicit = setupProject({ project, agentsRepo, dir, projectId: "test", runtimeMode: "full-access" });
  assert.equal(explicit.mode, "full-access");
  assert.equal(JSON.parse(readFileSync(sf)).projectSettingsOverrides.test.defaultRuntimeMode, "full-access");
  assert.equal(JSON.parse(readFileSync(sf)).projectSettingsOverrides.other.defaultRuntimeMode, "auto-accept-edits");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).agents?.permissionMode, undefined);
  assert.throws(() => setupProject({ project, agentsRepo, dir, projectId: "test", runtimeMode: "invalid" }), /--runtime-mode/);
});

test("setup needs no rules repository", () => {
  const dir = fresh(), project = join(dir, "..", "..", "plain");
  execFileSync("git", ["init", "-q", "-b", "main", project]);
  const { file } = setupProject({ project, dir });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { factoryFolder: ".factory-records" });
});

test("install creates only workflow-needed files, skips CLI-only libs, and prunes stale manifest files on upgrade", () => {
  const dir = fresh();
  assert.equal(install({ dir }).action, "installed");
  assert.ok(existsSync(join(dir, "factory.ts")) && existsSync(join(dir, "factory-monitor.ts")) && existsSync(join(dir, "factory-intake.ts")) && existsSync(join(dir, "factory-lib", "intake.mjs")) && existsSync(join(dir, "factory-lib", "quota.mjs")) && existsSync(join(dir, "factory-lib", "settings.mjs")) && existsSync(join(dir, "factory-lib", "monitor.mjs")) && existsSync(join(dir, "factory-lib", "records.mjs")));
  for (const cliOnly of ["inherit.mjs", "proposals.mjs", "stop.mjs"]) {
    assert.equal(existsSync(join(dir, "factory-lib", cliOnly)), false, `${cliOnly} should not be copied into workflows`);
  }
  assert.equal(install({ dir }).action, "unchanged");
  // Simulate an older install that still had inherit.mjs in its manifest; re-installing prunes it cleanly.
  const stalePath = join(dir, "factory-lib", "inherit.mjs");
  writeFileSync(stalePath, "// old helper\n");
  const manifestPath = join(dir, "factory-lib", ".manifest.json");
  const m = JSON.parse(readFileSync(manifestPath, "utf8"));
  m.files["factory-lib/inherit.mjs"] = createHash("sha256").update("// old helper\n").digest("hex");
  writeFileSync(manifestPath, JSON.stringify(m));
  assert.equal(install({ dir }).action, "installed");
  assert.equal(existsSync(stalePath), false);
});
test("a foreign factory.ts blocks the install and is left untouched; --force replaces it", () => {
  const dir = fresh(); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "factory.ts"), "// mine");
  assert.throws(() => install({ dir }), /not owned by the Factory/);
  assert.equal(readFileSync(join(dir, "factory.ts"), "utf8"), "// mine");
  install({ dir, force: true });
  assert.notEqual(readFileSync(join(dir, "factory.ts"), "utf8"), "// mine");
});
test("uninstall removes only owned files and keeps a foreign neighbour and a modified file", () => {
  const dir = fresh(); install({ dir });
  writeFileSync(join(dir, "mine.ts"), "// user");
  writeFileSync(join(dir, "factory-lib", "settings.mjs"), "// edited");
  const r = uninstall({ dir });
  assert.deepEqual(r.kept, ["factory-lib/settings.mjs"].map((x) => x.replace("/", process.platform === "win32" ? "\\" : "/")));
  assert.ok(existsSync(join(dir, "mine.ts")));
  assert.ok(!existsSync(join(dir, "factory.ts")));
});
test("--home wins over T3CODE_WORKFLOWS, which wins over the default", () => {
  assert.match(workflowsDir({ home: "/h", env: { T3CODE_WORKFLOWS: "/w" } }).replaceAll("\\", "/"), /\/h\/\.t3\/workflows$/);
  assert.equal(workflowsDir({ env: { T3CODE_WORKFLOWS: "/w" } }).replaceAll("\\", "/").replace(/^[A-Za-z]:/, ""), "/w");
  assert.match(workflowsDir({ home: "/h", env: {} }).replaceAll("\\", "/"), /\/h\/\.t3\/workflows$/);
});

import { commonjsPackageAbove, workflowsOffMessage } from "../../install.mjs";
test("F-102.S1 with Workflows off the install says how to turn them on; with it on, nothing", () => {
  const dir = fresh(); mkdirSync(join(dir, "..", "userdata"), { recursive: true });
  assert.match(workflowsOffMessage(dir), /Settings > Labs > Workflows/);
  writeFileSync(join(dir, "..", "userdata", "settings.json"), JSON.stringify({ workflowsEnabled: true })); assert.equal(workflowsOffMessage(dir), null);
});

test("finding 9: a tampered manifest cannot make uninstall delete outside the install", () => {
  const dir = fresh(); install({ dir }); const victim = join(dir, "..", "victim.txt"); writeFileSync(victim, "keep");
  const m = JSON.parse(readFileSync(join(dir, "factory-lib", ".manifest.json"), "utf8")); m.files["../victim.txt"] = "x";
  writeFileSync(join(dir, "factory-lib", ".manifest.json"), JSON.stringify(m));
  uninstall({ dir, force: true }); assert.ok(existsSync(victim));
});

test("nextStepsMessage explains how to open Workflows UI and approve gates via CLI", () => {
  const msg = nextStepsMessage({
    cmd: "setup",
    projectFile: "/path/to/my-project/.factory.json",
    mode: "auto",
    hasProjectId: false,
    workflowsOff: "Workflows are off in T3 Code. Turn on Settings > Labs > Workflows.",
  });
  assert.match(msg, /commit \.factory\.json/i);
  assert.match(msg, /Cmd\+K.*Ctrl\+K.*Open workflows/);
  assert.match(msg, /t3 workflow hooks/);
  assert.match(msg, /t3 workflow questions/);
  assert.match(msg, /t3 workflow signal/);
  assert.match(msg, /Reload or reopen T3 Code/);
});

test("F-101 install warns about a package.json that would stop T3 Code loading the workflows", () => {
  const home = mkdtempSync(join(tmpdir(), "fac-cjs-")), dir = join(home, ".t3", "workflows");
  const cli = fileURLToPath(new URL("../../install.mjs", import.meta.url));
  const run = () => spawnSync(process.execPath, [cli, "install", "--home", home], { encoding: "utf8" });
  writeFileSync(join(home, "package.json"), '{"type":"commonjs"}');
  const r = run();
  assert.equal(r.status, 0); assert.match(r.stderr, /cannot load the workflows/);
  assert.equal(commonjsPackageAbove(dir), join(home, "package.json"));
  writeFileSync(join(home, "package.json"), "{}");
  assert.equal(run().stderr, "");
});
