import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { git, defaultBranch, readSettingsFromDefaultBranch, uncommittedSettingsWarning, ensureGoalBranch, pinGoalRef, removeGoalBranches, removeGoalRefs, factoryBranches, enterBranch, leaveFactoryBranch, currentBranch, excludeGoalRecords, restoreGoalBranch, readGoalRecords, writeGoalRecord } from "../../lib/git.mjs";

const sh = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" }).trim();
function repo() {
  const d = mkdtempSync(join(tmpdir(), "fac-git-")); sh(d, "init", "-q", "-b", "main");
  mkdirSync(join(d, "factory")); writeFileSync(join(d, ".factory.json"), '{"verification":{"maxRounds":2}}');
  sh(d, "add", "."); sh(d, "commit", "-qm", "init"); return d;
}

test("F-104: a goal branch editing settings does not change the effective settings", () => {
  const d = repo();
  sh(d, "checkout", "-qb", "factory/g1/main");
  writeFileSync(join(d, ".factory.json"), '{"verification":{"maxRounds":10}}'); sh(d, "commit", "-qam", "loosen");
  assert.equal(defaultBranch(d), "main");
  assert.equal(readSettingsFromDefaultBranch(d).verification.maxRounds, 2);
});
test("F-107: goal branch created from base; a replay adopts it; a second Factory branch refused", () => {
  const d = repo();
  const g = ensureGoalBranch(d, "g1", "main");
  assert.equal(g.branch, "factory/g1/main"); assert.equal(g.tip, git(d, "rev-parse", "main")); assert.equal(g.adopted, false);
  assert.equal(ensureGoalBranch(d, "g1", "main").adopted, true, "a replay adopts the branch it made");
  assert.throws(() => ensureGoalBranch(d, "Bad Goal", "main"), /bad goal id/);
  assert.throws(() => ensureGoalBranch(d, "g2", "main"), /only one is allowed at a time/);
  assert.deepEqual(factoryBranches(d), ["factory/g1/main"]);
  assert.equal(git(d, "worktree", "list").split("\n").length, 1);
  writeFileSync(join(d, "later.txt"), "x"); sh(d, "add", "."); sh(d, "commit", "-qm", "main moved on");
  assert.throws(() => ensureGoalBranch(d, "g1", "main"), /does not descend from main/);
});
test("enterBranch switches the checkout in place, resets to a ref, and refuses uncommitted tracked changes", () => {
  const d = repo(); const base = git(d, "rev-parse", "main");
  ensureGoalBranch(d, "g1", "main");
  assert.equal(enterBranch(d, "factory/g1/main"), base);
  assert.equal(currentBranch(d), "factory/g1/main");
  writeFileSync(join(d, "x.txt"), "x"); sh(d, "add", "."); sh(d, "commit", "-qm", "work"); const tip = git(d, "rev-parse", "HEAD");
  assert.equal(enterBranch(d, "factory/g1/main", base), base, "reset to the given ref");
  assert.equal(git(d, "rev-parse", tip), tip, "the discarded commit still exists");
  writeFileSync(join(d, ".factory.json"), "owner edit");
  assert.throws(() => enterBranch(d, "factory/g1/main", tip), /uncommitted changes/);
  assert.equal(readFileSync(join(d, ".factory.json"), "utf8"), "owner edit", "nothing was discarded");
  assert.equal(leaveFactoryBranch(d, "main"), false, "a dirty checkout stays where it is");
  sh(d, "checkout", "--", ".factory.json");
  assert.throws(() => enterBranch(d, "main"), /not a Factory branch/);
  assert.equal(leaveFactoryBranch(d, "main"), true); assert.equal(currentBranch(d), "main");
  writeFileSync(join(d, "untracked.txt"), "u");
  assert.equal(enterBranch(d, "factory/g1/main"), base, "untracked files do not stop a switch");
});
test("excludeGoalRecords keeps a goal's records out of `git add -A` and is idempotent", () => {
  const d = repo();
  assert.equal(excludeGoalRecords(d, "factory", "g1"), true); assert.equal(excludeGoalRecords(d, "factory", "g1"), false);
  mkdirSync(join(d, "factory", "g1")); writeFileSync(join(d, "factory", "g1", "plan.json"), "{}"); writeFileSync(join(d, "factory", "keep.txt"), "k");
  sh(d, "add", "-A"); assert.equal(sh(d, "diff", "--cached", "--name-only"), "factory/keep.txt");
});
test("F-108: records of another project are ignored on read", () => {
  const d = repo();
  const plan = { planId: "plan-a", revision: "R1", projectId: "A", goal: "g", requirements: [], state: "draft" };
  writeGoalRecord(d, "factory", "g1", "plan.json", "FactoryPlan", plan, "A");
  writeGoalRecord(d, "factory", "g1", "plan-b.json", "FactoryPlan", { ...plan, planId: "plan-b", projectId: "B" }, "B");
  assert.deepEqual(readGoalRecords(d, "factory", "g1", "A").map((r) => r.record.planId), ["plan-a"]);
  assert.deepEqual(readGoalRecords(d, "factory", "g1", "B").map((r) => r.record.planId), ["plan-b"]);
  assert.throws(() => readGoalRecords(d, "factory", "../..", "A"), /escapes/);
});
test("removeGoalBranches returns to the base branch, deletes the goal's branch safely, honors keep, and cleans hidden refs", () => {
  const d = repo(); const base = git(d, "rev-parse", "main");
  ensureGoalBranch(d, "g4", "main");
  enterBranch(d, "factory/g4/main");
  writeFileSync(join(d, "ok.txt"), "ok"); sh(d, "add", "."); sh(d, "commit", "-qm", "work");
  const tip = pinGoalRef(d, "g4", "tip", "factory/g4/main");
  assert.notEqual(tip, base); assert.equal(git(d, "for-each-ref", "refs/factory/g4/").split("\n").length, 1);
  assert.deepEqual(removeGoalBranches(d, "g4", { keep: ["factory/g4/main"], base: "main" }).kept, ["factory/g4/main"]);
  assert.deepEqual(removeGoalBranches(d, "g4", { base: "main" }).kept, ["factory/g4/main"], "unmerged work survives a safe delete");
  assert.equal(currentBranch(d), "main", "the checkout left the branch before the delete was tried");
  sh(d, "merge", "--no-ff", "-qm", "m", "factory/g4/main");
  const r = removeGoalBranches(d, "g4", { base: "main" });
  assert.deepEqual(r.removed, ["factory/g4/main"]);
  assert.equal(git(d, "branch", "--list", "factory/*"), "");
  assert.equal(git(d, "for-each-ref", "refs/factory/g4/"), "");
  assert.deepEqual(removeGoalRefs(d, "g4"), []);
});
test("F-701, F-702: restoreGoalBranch rolls the checked-out goal branch back and keeps the discarded commit reachable", () => {
  const d = repo(); const base = git(d, "rev-parse", "main");
  ensureGoalBranch(d, "g5", "main"); enterBranch(d, "factory/g5/main");
  writeFileSync(join(d, "f1.txt"), "v1"); sh(d, "add", "."); sh(d, "commit", "-qm", "pkg1");
  const tip1 = pinGoalRef(d, "g5", "tip", "factory/g5/main");
  writeFileSync(join(d, "bad.txt"), "oops"); sh(d, "add", "."); sh(d, "commit", "-qm", "bad");
  assert.equal(restoreGoalBranch(d, "g5", tip1), tip1);
  assert.equal(git(d, "rev-parse", "factory/g5/main"), tip1); assert.equal(currentBranch(d), "factory/g5/main");
  assert.ok(!existsSync(join(d, "bad.txt")));
  assert.notEqual(tip1, base);
});
test("uncommittedSettingsWarning warns when .factory.json is untracked or modified on disk", () => {
  const d = mkdtempSync(join(tmpdir(), "fac-u-"));
  sh(d, "init", "-q", "-b", "main");
  writeFileSync(join(d, "a.txt"), "1"); sh(d, "add", "."); sh(d, "commit", "-qm", "init");
  assert.equal(uncommittedSettingsWarning(d), null);
  writeFileSync(join(d, ".factory.json"), '{"factoryFolder":".factory-records"}\n');
  assert.match(uncommittedSettingsWarning(d), /not committed on main/);
  sh(d, "add", ".factory.json"); sh(d, "commit", "-qm", "add cfg");
  assert.equal(uncommittedSettingsWarning(d), null);
  writeFileSync(join(d, ".factory.json"), '{"factoryFolder":".factory-records","verification":{"maxRounds":5}}\n');
  assert.match(uncommittedSettingsWarning(d), /uncommitted edits/);
});
