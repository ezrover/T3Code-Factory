import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliveryReport, runLog, saveRecords } from "../../lib/delivery.mjs";
import { titled } from "../../lib/agents.mjs";
import { validateRecord } from "../../lib/records.mjs";
import { chooseVerifier, parseSettings } from "../../lib/settings.mjs";

test("F-111 records are committed to their own branch without touching the checkout", () => {
  const repo = mkdtempSync(join(tmpdir(), "fac-rec-t-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(repo, "a"), "1"); g("add", "."); g("commit", "-qm", "i");
  mkdirSync(join(repo, "factory", "g"), { recursive: true }); writeFileSync(join(repo, "factory", "g", "plan.json"), "{}");
  writeFileSync(join(repo, "unrelated"), "mine");
  const args = { repo, folder: "factory", goal: "g", baseBranch: "main", message: "m" };
  assert.equal(saveRecords(args).saved, true);
  assert.equal(g("show", "factory/g/records:factory/g/plan.json"), "{}");
  assert.equal(g("ls-tree", "--name-only", "factory/g/records"), "a\nfactory");
  assert.equal(g("diff", "--cached", "--name-only"), "");
  assert.equal(g("rev-parse", "--abbrev-ref", "HEAD"), "main");
  assert.equal(saveRecords(args).saved, false);

  mkdirSync(join(repo, "factory", "g2"), { recursive: true }); writeFileSync(join(repo, "factory", "g2", "plan.json"), '{"single":true}');
  assert.equal(saveRecords({ repo, folder: "factory", goal: "g2", baseBranch: "main", message: "m", hidden: true }).saved, true);
  assert.equal(g("show", "refs/factory/g2/records:factory/g2/plan.json"), '{"single":true}');
  assert.equal(g("branch", "--list", "factory/g2/*"), "");
});

test("F-706 the delivery report is a valid record and says how to undo the merge", () => {
  const base = { goal: "g".repeat(41), criteria: ["it works"], verdicts: [{ criterion: "AC-1", verdict: "pass" }], candidates: [{ id: "pkg-1", verified: true, candidateCommit: "c" }], integration: "none", limitations: [], baseBranch: "main", goalBranch: "factory/g/main", release: "Ship" };
  const merged = validateRecord("DeliveryReport", deliveryReport({ ...base, mergeCommit: "abc" }));
  assert.equal(merged.rollbackPlan, "git revert -m 1 abc on main");
  assert.deepEqual(merged.requirementTrace[0].verdicts, ["pass"]);
  assert.match(deliveryReport({ ...base, mergeCommit: "" }).rollbackPlan, /not changed/);
});

test("F-408 crossFamily picks another provider, and require refuses the authors' own", () => {
  const author = { provider: "claudeAgent", model: "m", modelOptions: [] };
  const of = (v) => parseSettings(JSON.stringify(v));
  assert.equal(chooseVerifier(of({}), author).provider, "claudeAgent");
  assert.equal(chooseVerifier(of({ verification: { crossFamily: "prefer" } }), author).provider, "codex");
  const own = of({ verification: { crossFamily: "require" }, verifiers: { provider: "claudeAgent" } });
  assert.throws(() => chooseVerifier(own, author), /require/);
  const bare = of({ verification: { crossFamily: "prefer" }, improvement: { reviewers: { [author.provider]: { provider: "codex", model: "m" } } } });
  assert.deepEqual(chooseVerifier(bare, { ...author, modelOptions: ["effort=high"] }).modelOptions, [], "the author's options never reach another provider");
  assert.equal(chooseVerifier(of({ verification: { crossFamily: "prefer" } }), { ...author, provider: "x" }).provider, "x");
});

test("F-909 each run keeps its own log, and a replayed step adds no line", () => {
  const repo = mkdtempSync(join(tmpdir(), "fac-log-t-"));
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", "commit", "-qm", "i", "--allow-empty"], { cwd: repo });
  const add = (runId, key, text) => runLog({ repo, goal: "g", runId, key, text });
  const first = add("run1", "start", "goal"); add("run1", "start", "goal"); add("run1", "end", "done\nsk-ant-api03-" + "a".repeat(30));
  const second = add("run2", "start", "again");
  assert.notEqual(first, second);
  const lines = readFileSync(first, "utf8").trim().split("\n");
  assert.equal(lines.length, 2);
  assert.doesNotMatch(lines[1], /sk-ant/);
});

test("F-912 a started thread carries the starting thread's title, and other commands are unchanged", async () => {
  const seen = [];
  const cli = titled(async (a) => seen.push(a), "Factory");
  await cli(["thread", "start", ".", "msg", "--title", "Plan 1 [factory:g:plan-1:1]", "--json"]);
  await cli(["thread", "list", "--json"]);
  assert.equal(seen[0][5], "Factory - Plan 1 [factory:g:plan-1:1]");
  assert.deepEqual(seen[1], ["thread", "list", "--json"]);
});

test("F-708: done means authors finished, verifiers passed and the commit is really on the base branch", async () => {
  const { completionSignals } = await import("../../lib/delivery.mjs");
  const d = mkdtempSync(join(tmpdir(), "fac-done-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a"), "1"); g("add", "."); g("commit", "-qm", "i");
  g("checkout", "-q", "-b", "goal"); writeFileSync(join(d, "b"), "2"); g("add", "."); g("commit", "-qm", "goal");
  const tip = g("rev-parse", "HEAD"); g("checkout", "-q", "main");
  const ok = { candidates: [{ id: "pkg-1", verified: true }], verdicts: [{ criterion: "AC-1", verdict: "pass" }], packageCount: 1, criteriaCount: 1, mergedIds: ["pkg-1"], refused: 0, integration: "merges cleanly with the current main; no integration test configured" };
  const before = completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: true, ...ok });
  assert.deepEqual([before.onBase, before.agree], [false, false]);
  assert.match(before.disagreements[0], /is not on main/);
  g("merge", "-q", "--no-ff", "-m", "m", "goal");
  assert.equal(completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: true, ...ok }).agree, true);
  // Verified, but refused when merged into the goal branch (multi-branch conflict, scope or evidence).
  assert.match(completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: false, ...ok, mergedIds: [], refused: 1 }).disagreements[0], /0 of 1 package\(s\) merged into the goal branch, 1 refused/);
  // Two criteria but only AC-1 was ever verified.
  assert.match(completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: false, ...ok, criteriaCount: 2 }).disagreements[0], /no verdict for AC-2/);
  assert.match(completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: false, ...ok, integration: "" }).disagreements[0], /no integration result/);
  const clash = completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: false, ...ok, integration: "integration test failed at 1234abcd (conflicts with the current main)" });
  assert.deepEqual([clash.integrationClean, clash.agree], [false, false]);
  assert.match(clash.disagreements.at(-1), /conflicts with the current main/);
  const partial = completionSignals({ repo: d, baseBranch: "main", tip, mergedIntoBase: false, candidates: [{ id: "pkg-1", verified: true }], verdicts: [{ criterion: "AC-1", verdict: "pass" }, { criterion: "AC-2", verdict: "fail (2 rounds used)" }], packageCount: 2 });
  assert.deepEqual([partial.authorsDone, partial.verifiersPass, partial.onBase, partial.agree], [false, false, null, false]);
  const rec = deliveryReport({ goal: "g", criteria: ["c"], verdicts: ok.verdicts, candidates: ok.candidates, integration: "merges cleanly with the current main", limitations: [], mergeCommit: "", baseBranch: "main", goalBranch: "goal", release: "x", completion: before });
  assert.equal(rec.completion.agree, false);
  validateRecord("DeliveryReport", rec);
});
