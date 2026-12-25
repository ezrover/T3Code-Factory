import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { integrationTestAtCommit, recheckBeforeMerge, layers, harnessFirstProblem, nextAction, integrationTest, acceptanceOutcome } from "../../lib/pipeline.mjs";
import { evaluateProposal } from "../../lib/proposals.mjs";

test("F-208.S1 dependency-aware decomposition orders layers; cycles and unknown deps throw", async () => {
  assert.deepEqual(layers([{ id: "pkg-c", dependencies: ["pkg-a", "pkg-b"] }, { id: "pkg-a" }, { id: "pkg-b", dependencies: ["pkg-a"] }]), [["pkg-a"], ["pkg-b"], ["pkg-c"]]);
  assert.deepEqual(layers([{ id: "pkg-a" }, { id: "pkg-b" }]), [["pkg-a", "pkg-b"]]);
  assert.throws(() => layers([{ id: "pkg-a", dependencies: ["pkg-b"] }, { id: "pkg-b", dependencies: ["pkg-a"] }]), /cycle/);
  assert.throws(() => layers([{ id: "pkg-a", dependencies: ["pkg-z"] }]), /unknown package pkg-z/);
  assert.throws(() => layers([{ id: "pkg-a" }, { id: "pkg-a" }]), /duplicate package id/);
  assert.throws(() => layers([{ id: "A b" }]), /bad package id/);
});
test("F-208.S3 harness-first rejects a package with no checks", async () => {
  assert.match(harnessFirstProblem({ id: "p", checks: [] }), /names no verification checks/); assert.equal(harnessFirstProblem({ id: "p", checks: ["npm test"] }), null);
});
test("F-208.S4 bounded correction rounds and S5 diminishing-returns stop", async () => {
  assert.equal(nextAction({ history: [], maxRounds: 3 }).action, "correct");
  assert.equal(nextAction({ history: [["t1"]], maxRounds: 3 }).action, "correct");
  assert.equal(nextAction({ history: [["t1", "t2"], ["t1"]], maxRounds: 3 }).action, "correct", "progress continues");
  assert.match(nextAction({ history: [["t1"], ["t1"]], maxRounds: 3 }).reason, /diminishing returns/);
  assert.match(nextAction({ history: [["a"], ["b"], ["c"]], maxRounds: 3 }).reason, /3 rounds used/);
  assert.equal(nextAction({ history: [["a"], []], maxRounds: 3 }).action, "verify");
});
test("F-208.S7 integration test runs on the assembled tree", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-it-")); writeFileSync(join(d, "ok.js"), "process.exit(0)"); writeFileSync(join(d, "bad.js"), "console.error('boom');process.exit(3)");
  assert.equal((await integrationTest({ cwd: d, command: process.execPath, args: ["ok.js"] })).ok, true);
  const bad = await integrationTest({ cwd: d, command: process.execPath, args: ["bad.js"] }); assert.equal(bad.ok, false); assert.match(bad.reason, /exit 3/);
  assert.match((await integrationTest({ cwd: d })).reason, /no integration test command/);
});
test("F-605.S1..S3 a proposal is adoptable only if compatible, loaded, fixes something and regresses nothing", async () => {
  const ok = { ok: true }, mk = (o, n) => ({ name: "x", run: (v) => (v === "old" ? o : n) });
  assert.equal(evaluateProposal({ cases: [mk("fail", "pass")], compatible: ok, loads: ok }).adoptable, true);
  assert.match(evaluateProposal({ cases: [mk("pass", "fail"), mk("fail", "pass")], compatible: ok, loads: ok }).reason, /regresses/);
  assert.match(evaluateProposal({ cases: [mk("pass", "pass")], compatible: ok, loads: ok }).reason, /improves nothing/);
  assert.match(evaluateProposal({ cases: [], compatible: { ok: false, reason: "api" }, loads: ok }).reason, /incompatible/);
  assert.match(evaluateProposal({ cases: [], compatible: ok, loads: { ok: false, reason: "syntax" } }).reason, /did not load/);
});

import { execFileSync } from "node:child_process";
test("finding 3: the integration command runs in a clean checkout of the given commit, not the owner's tree", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-itc-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "t.js"), "const fs=require('fs');process.exit(fs.existsSync('dirty.txt')?1:0)"); g("add", "."); g("commit", "-qm", "i");
  const r = await integrationTestAtCommit({ repo: d, sha: g("rev-parse", "HEAD"), command: process.execPath, args: ["t.js"] });
  assert.equal(r.ok, true); assert.equal(r.sha, g("rev-parse", "HEAD"));
  assert.equal(g("worktree", "list").split("\n").length, 1, "the check made no worktree");
  writeFileSync(join(d, "t.js"), "process.exit(0)");
  const blocked = await integrationTestAtCommit({ repo: d, sha: g("rev-parse", "HEAD"), command: process.execPath, args: ["t.js"] });
  assert.deepEqual([blocked.ok, /uncommitted changes/.test(blocked.reason)], [false, true], "uncommitted tracked work stops the check and is never reset");
  assert.equal(readFileSync(join(d, "t.js"), "utf8"), "process.exit(0)");
});
test("a withdrawn acceptance question is neither Accept nor Reject", async () => {
  assert.equal(acceptanceOutcome(undefined, { cycle: 1, rebuilds: 3 }), "withdrawn");
  assert.equal(acceptanceOutcome("Accept", { cycle: 4, rebuilds: 3 }), "accept");
  // limits.acceptCycles is how many times a rejected result is rebuilt: the first build and then three more.
  assert.deepEqual([1, 2, 3, 4].map((cycle) => acceptanceOutcome("Reject", { cycle, rebuilds: 3 })), ["rebuild", "rebuild", "rebuild", "stop"]);
  assert.equal(acceptanceOutcome("Reject", { cycle: 1, rebuilds: 1 }), "rebuild");
});

test("F-409: the final check runs on the goal merged into the base branch as it is now", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-base-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a.txt"), "one\n");
  // Passes only on a clean tree that has the moved base's file and the goal's file committed at HEAD.
  writeFileSync(join(d, "t.js"), "const {execSync}=require('child_process');const fs=require('fs');const clean=execSync('git status --porcelain').toString()==='';let head=true;try{execSync('git cat-file -e HEAD:g.txt',{stdio:'ignore'})}catch{head=false}process.exit(fs.existsSync('later.txt')&&clean&&head?0:4)");
  g("add", "."); g("commit", "-qm", "i");
  g("branch", "goal"); g("checkout", "-q", "goal"); writeFileSync(join(d, "g.txt"), "goal\n"); g("add", "."); g("commit", "-qm", "goal");
  g("checkout", "-q", "main"); writeFileSync(join(d, "later.txt"), "moved on\n"); g("add", "."); g("commit", "-qm", "base moved");
  const tip = g("rev-parse", "goal");
  // The test file needs later.txt, which only the moved base has: it passes only if the base was merged in.
  assert.equal((await integrationTestAtCommit({ repo: d, sha: tip, base: "main", command: process.execPath, args: ["t.js"] })).ok, true);
  assert.equal((await integrationTestAtCommit({ repo: d, sha: tip, command: process.execPath, args: ["t.js"] })).ok, false);
  assert.equal((await integrationTestAtCommit({ repo: d, sha: tip, base: "main" })).ok, true, "no command: the merge alone is checked");
  g("checkout", "-q", "goal"); writeFileSync(join(d, "a.txt"), "goal side\n"); g("commit", "-qam", "goal edit");
  g("checkout", "-q", "main"); writeFileSync(join(d, "a.txt"), "base side\n"); g("commit", "-qam", "base edit");
  const clash = await integrationTestAtCommit({ repo: d, sha: g("rev-parse", "goal"), base: "main", command: process.execPath, args: ["t.js"] });
  assert.deepEqual([clash.ok, clash.reason], [false, "conflicts with the current main"]);
  assert.equal(g("worktree", "list").split("\n").length, 1, "no worktree was made");
  assert.equal(g("status", "--porcelain"), "", "the owner's checkout is as it was");
  assert.equal(g("rev-parse", "--abbrev-ref", "HEAD"), "main", "the checkout returned to its branch");
  writeFileSync(join(d, "a.txt"), "wip\n");
  const blocked = await integrationTestAtCommit({ repo: d, sha: tip, base: "main", command: process.execPath, args: ["t.js"] });
  assert.deepEqual([blocked.ok, /uncommitted changes/.test(blocked.reason)], [false, true], "uncommitted work stops the check and is never reset");
  assert.equal(readFileSync(join(d, "a.txt"), "utf8"), "wip\n");
});

test("F-409: an accepted goal is checked again when the base moved after its integration check", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-re-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a.txt"), "one\n");
  // Fails once the base has broken.txt: a base change that breaks the goal after its first check.
  writeFileSync(join(d, "t.js"), "process.exit(require('fs').existsSync('broken.txt')?3:0)");
  g("add", "."); g("commit", "-qm", "i");
  g("branch", "goal"); g("checkout", "-q", "goal"); writeFileSync(join(d, "g.txt"), "goal\n"); g("add", "."); g("commit", "-qm", "goal");
  const tip = g("rev-parse", "goal"); g("checkout", "-q", "main");
  const run = (testedBase) => recheckBeforeMerge({ repo: d, sha: tip, base: "main", testedBase, command: process.execPath, args: ["t.js"] });
  assert.deepEqual(await run(""), { ok: true, rechecked: false, base: g("rev-parse", "main"), reason: "" }, "a base already in the goal needs no recheck");
  writeFileSync(join(d, "broken.txt"), "x\n"); g("add", "."); g("commit", "-qm", "base breaks the goal");
  const moved = g("rev-parse", "main");
  assert.equal((await run(moved)).rechecked, false, "the tip the integration check already ran on is not checked twice");
  const r = await run("");
  assert.deepEqual([r.ok, r.rechecked], [false, true]);
  assert.match(r.reason, new RegExp(`main moved to ${moved.slice(0, 8)} and the integration check failed on it`));
});

test("F-409: the integration merge ignores the owner's commit signing and merge hooks", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-sign-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a.txt"), "one\n"); g("add", "."); g("commit", "-qm", "i");
  g("branch", "goal"); g("checkout", "-q", "goal"); writeFileSync(join(d, "g.txt"), "goal\n"); g("add", "."); g("commit", "-qm", "goal");
  g("checkout", "-q", "main"); writeFileSync(join(d, "b.txt"), "base\n"); g("add", "."); g("commit", "-qm", "base moved");
  // Signing with a program that does not exist and a hook that refuses every merge commit would both stop a plain merge.
  g("config", "commit.gpgsign", "true"); g("config", "gpg.program", join(d, "no-such-gpg"));
  writeFileSync(join(d, ".git", "hooks", "pre-merge-commit"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const r = await integrationTestAtCommit({ repo: d, sha: g("rev-parse", "goal"), base: "main" });
  assert.deepEqual([r.ok, r.reason], [true, ""]);
});

test("F-409: work that appears in the checkout while the integration check runs is never reset or left behind", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-live-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a.txt"), "one\n");
  // Stand-ins for someone working during the check: one edits a tracked file, one commits.
  writeFileSync(join(d, "edit.js"), "require('fs').writeFileSync('a.txt','my unsaved work\\n')");
  writeFileSync(join(d, "commit.js"), "const {execSync}=require('child_process');require('fs').writeFileSync('a.txt','committed work\\n');execSync('git -c user.email=t@t.t -c user.name=t commit -qam mine')");
  writeFileSync(join(d, "ok.js"), "");
  g("add", "."); g("commit", "-qm", "i"); const tip = g("rev-parse", "HEAD");
  const clean = await integrationTestAtCommit({ repo: d, sha: tip, command: process.execPath, args: ["ok.js"] });
  assert.equal(clean.ok, true);
  assert.equal(g("symbolic-ref", "--short", "HEAD"), "main", "an undisturbed check returns the checkout");
  const edited = await integrationTestAtCommit({ repo: d, sha: tip, command: process.execPath, args: ["edit.js"] });
  assert.equal(edited.ok, false);
  assert.match(edited.reason, /checkout changed while the integration check ran[\s\S]*a\.txt[\s\S]*integrationCommand rewrote them[\s\S]*--check[\s\S]*git checkout main/);
  assert.equal(readFileSync(join(d, "a.txt"), "utf8"), "my unsaved work\n", "the edit is still there");
  g("checkout", "-q", "--", "a.txt"); g("checkout", "-q", "main");
  const committed = await integrationTestAtCommit({ repo: d, sha: tip, command: process.execPath, args: ["commit.js"] });
  assert.equal(committed.ok, false);
  assert.match(committed.reason, /a commit [0-9a-f]{8} was made on its detached HEAD/);
  assert.equal(g("show", "HEAD:a.txt"), "committed work", "the commit is still checked out, not orphaned");
});
