import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lastReply, launchPackage } from "../../lib/agents.mjs";
import { checkEntry, redact, sha256File } from "../../lib/evidence.mjs";
import { assertProposalPath } from "../../lib/harness.mjs";
import { improveFactory } from "../../lib/improve.mjs";
import { install, uninstall, workflowsDir } from "../../install.mjs";
import { validateRecord } from "../../lib/records.mjs";
import { overlaps } from "../../lib/files.mjs";
import { goalIdFor, modeProblem, standingApprovalState } from "../../lib/schedule.mjs";

const root = fileURLToPath(new URL("../..", import.meta.url));
const tmp = () => mkdtempSync(join(tmpdir(), "fac-r-"));

test("every workflow file parses and imports only helpers that exist", () => {
  for (const f of ["factory.ts", "factory-hook.ts", "factory-recurring.ts", "factory-monitor.ts", "factory-intake.ts"]) {
    const src = readFileSync(join(root, f), "utf8");
    const stripped = stripTypeScriptTypes(src);
    const checked = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: stripped, encoding: "utf8" });
    assert.equal(checked.status, 0, `${f}: ${checked.stderr}`);
    for (const [, name] of src.matchAll(/from "\.\/factory-lib\/([a-z0-9_-]+)\.mjs"/g))
      assert.ok(name === "source" || existsSync(join(root, "lib", `${name}.mjs`)), `${f} imports ${name}`);
  }
});

test("a prompt is never read as the agent's answer", () => {
  assert.equal(lastReply("[user]\nend with Findings: none"), "");
  assert.equal(lastReply("[user]\nFindings: none\n[assistant]\nfive bugs"), "five bugs");
});

test("a failed or modeless thread is not taken as finished work", async () => {
  for (const bad of [{ status: "failed", runtimeMode: "auto" }, { status: "completed" }]) {
    const runCli = async () => JSON.stringify([{ threadId: "t", title: "x [factory:g:p:1]", ...bad }]);
    await assert.rejects(launchPackage({ runCli, goal: "g", pkg: "p", attempt: 1, label: "x", message: "m", approvedMode: "auto" }));
  }
});

test("linked evidence is checked at its source", () => {
  const f = join(tmp(), "big.log"); writeFileSync(f, "data");
  const entry = { linked: true, source: f, sha256: sha256File(f), path: "link:big.log" };
  assert.equal(checkEntry(tmp(), entry).ok, true);
  writeFileSync(f, "changed");
  assert.equal(checkEntry(tmp(), entry).ok, false);
});

test("current token shapes are redacted and a proposal cannot climb out of its folder", () => {
  for (const s of ["sk-ant-api03-" + "a".repeat(24), "sk-proj-" + "b".repeat(24), "github_pat_" + "c".repeat(30), "gho_" + "d".repeat(30)])
    assert.equal(redact(s).redactions, 1, s.slice(0, 8));
  const dir = tmp();
  assert.throws(() => assertProposalPath(`${dir}/goal/../../agents/x.json`, join(dir, "goal"), join(dir, "agents")));
});

test("uninstall leaves no helper folder behind", () => {
  const dir = join(tmp(), "workflows");
  install({ dir }); uninstall({ dir });
  assert.equal(existsSync(join(dir, "factory-lib")), false);
});

test("a trigger's goal id is always usable, and a full-access project override is refused up front", () => {
  assert.match(goalIdFor("Nightly_Dependency_Update_For_Everything", 1796677695627), /^[a-z0-9][a-z0-9-]{0,40}$/);
  const file = join(tmp(), "settings.json");
  writeFileSync(file, JSON.stringify({ projectSettingsOverrides: { p: { defaultRuntimeMode: "full-access" } } }));
  assert.match(modeProblem(file, "p", "auto"), /full access/);
  assert.equal(modeProblem(file, "p", "full-access"), null);
  writeFileSync(file, JSON.stringify({ projectSettingsOverrides: { p: { defaultRuntimeMode: "auto" } } }));
  assert.match(modeProblem(file, "p", "approval-required"), /allows approval-required/);
  assert.equal(modeProblem(file, "p", "auto"), null);
});

test("records accept adversary role and block current token shapes", () => {
  const T = "2026-12-07T10:00:00Z";
  validateRecord("Verification", { verificationId: "ver-1", candidateId: "cand-1", criterionId: "AC-1", verifierThread: "t2", providerFamily: "codex", role: "adversary", outcome: "pass", commandsRun: [], limitations: [], timestamp: T });
  for (const s of ["sk-ant-api03-" + "a".repeat(24), "sk-proj-" + "b".repeat(24), "github_pat_" + "c".repeat(30)]) {
    assert.throws(() => validateRecord("Decision", { decisionId: "dec-1", gateKind: "factory.plan", subject: "s", revision: "R1", choice: s, answeredBy: "cli", answeredAt: T }), /secret/);
  }
});

test("improveFactory skips non-git copies cleanly when testCommand is omitted", async () => {
  const dir = tmp();
  mkdirSync(join(dir, "factory"), { recursive: true });
  writeFileSync(join(dir, "factory", "factory.ts"), "");
  const r = await improveFactory({ repo: dir, project: async () => "[]", factory: async () => "[]", goal: "g", outcome: "ok", since: 1, attempt: 1, reviewer: { provider: "codex", model: "m", modelOptions: [] }, approvedMode: "auto", settleMs: 0 });
  assert.equal(r.status, "skipped");
});

test("scope checks normalize Windows slashes and leading dot-slash, and reject non-array approval scope", () => {
  assert.equal(overlaps(["./src/a.ts"], ["src/"]), true);
  const now = new Date("2026-12-07T00:00:00Z");
  assert.equal(standingApprovalState({ templateHash: "h", approvedAt: "2026-12-06T00:00:00Z", scope: ["src\\api"] }, { templateHash: "h", baseChangedFiles: ["src/api/x.ts"], now }).valid, true);
  assert.equal(standingApprovalState({ templateHash: "h", approvedAt: "2026-12-06T00:00:00Z", scope: "src/" }, { templateHash: "h", baseChangedFiles: [], now }).valid, false);
});

test("assertProposalPath refuses a symlink inside the goal folder pointing to the harness repository", () => {
  const dir = tmp(), goal = join(dir, "goal"), agents = join(dir, "agents");
  mkdirSync(goal, { recursive: true }); mkdirSync(agents, { recursive: true });
  try { symlinkSync(agents, join(goal, "proposals"), "junction"); } catch { return; }
  assert.throws(() => assertProposalPath(join(goal, "proposals", "x.json"), goal, agents), /harness repository/);
});

test("install honors T3CODE_HOME and checks ownership of source.mjs", () => {
  const home = tmp();
  assert.equal(workflowsDir({ env: { T3CODE_HOME: home } }), join(home, "workflows"));
  const dir = join(tmp(), "workflows");
  mkdirSync(join(dir, "factory-lib"), { recursive: true });
  writeFileSync(join(dir, "factory-lib", "source.mjs"), "// foreign");
  assert.throws(() => install({ dir }), /not owned by the Factory/);
  install({ dir, force: true });
  writeFileSync(join(dir, "factory-lib", "source.mjs"), "export const repo = 'other';\n");
  assert.equal(install({ dir }).action, "installed");
});
