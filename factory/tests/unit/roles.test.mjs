import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROLE_SKILLS, gateApprovalPrompt, kickoff, logDecision, parsePackages } from "../../lib/roles.mjs";

const skills = fileURLToPath(new URL("../../skills", import.meta.url));

test("F-905 every skill a role is told to read is in the project", () => {
  for (const role of Object.keys(ROLE_SKILLS)) {
    const paths = kickoff(skills, role).split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    assert.equal(paths.length, ROLE_SKILLS[role].length, role);
    for (const p of paths) assert.ok(existsSync(p), `${role}: ${p}`);
  }
});

test("F-906 a planning reply gives its last json block of packages, and a bad one stops the run", () => {
  const ok = '[user]\n```json\n{"packages":[{"id":"pkg-user","title":"U","message":"U"}]}\n```\n[assistant]\ndraft\n```json\n{"packages":[]}\n```\nfinal\n```json\n{"packages":[{"id":"pkg-1","title":"T","message":"M"}]}\n```';
  assert.equal(parsePackages(ok)[0].id, "pkg-1");
  for (const bad of ["no block", '[user]\n```json\n{"packages":[{"id":"pkg-1","title":"T","message":"M"}]}\n```\n[assistant]\nno block',
    '```json\n{"packages":[]}\n```', '```json\n{"packages":[{"id":"auth","title":"T","message":"M"}]}\n```',
    '```json\n{"packages":[{"id":"../x","title":"T","message":"M"}]}\n```',
    '```json\n{"packages":[{"id":"pkg-a","title":"T","message":"M"},{"id":"pkg-a","title":"T","message":"M"}]}\n```']) assert.throws(() => parsePackages(bad));
});

test("F-907 decisions are appended, never rewritten", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-log-"));
  logDecision(dir, "plan", "approved"); logDecision(dir, "merge", "pkg-1");
  assert.deepEqual(readFileSync(join(dir, "decisions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).step), ["plan", "merge"]);
});

test("F-906 wrong field types are refused, and F-907 a replayed decision is written once", () => {
  for (const extra of ['"dependencies":"pkg-0"', '"checks":[1]', '"fileScope":"a"', '"criterion":1'])
    assert.throws(() => parsePackages('```json\n{"packages":[{"id":"pkg-1","title":"T","message":"M",' + extra + "}]}\n```"), extra);
  const dir = mkdtempSync(join(tmpdir(), "fac-log-"));
  logDecision(dir, "plan", "Approve", "run1:plan"); logDecision(dir, "plan", "Approve", "run1:plan");
  assert.equal(readFileSync(join(dir, "decisions.jsonl"), "utf8").trim().split("\n").length, 1);
});

test("gateApprovalPrompt includes run/gate ids, choices, signal command, plan packages, accept diff review, and forbids auto-approval", () => {
  const accept = gateApprovalPrompt({
    goalId: "g1",
    runId: "run123",
    gateName: "gate-accept",
    kind: "factory.accept",
    title: "Accept goal g1",
    baseBranch: "main",
    goalBranch: "factory/g1/main",
    choices: [{ value: "Accept", description: "Merge it" }, { value: "Reject", description: "Rebuild", requireReason: true }],
  });
  for (const part of ["g1", "run123", "gate-accept", "factory.accept", "Accept goal g1", "git diff --stat main...factory/g1/main", "git log --oneline main..factory/g1/main", "git status --short", "NEVER approve", "t3 workflow questions", "t3 workflow signal", "--run run123 --wait gate-accept", "requires a brief reason"]) {
    assert.ok(accept.includes(part), part);
  }
  const plan = gateApprovalPrompt({
    goalId: "g1",
    runId: "run123",
    gateName: "gate-plan",
    kind: "factory.plan",
    title: "Approve plan R1",
    packages: [{ id: "pkg-1", title: "Fix parser", fileScope: ["src/parse.mjs"], checks: ["node --test"] }],
    choices: [{ value: "Approve", description: "Start agents" }],
  });
  for (const part of ["Proposed packages (1)", "`pkg-1`: Fix parser", "src/parse.mjs", "node --test"]) {
    assert.ok(plan.includes(part), part);
  }
});
