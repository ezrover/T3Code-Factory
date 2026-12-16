import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { reconcileStop } from "../../lib/stop.mjs";
import { insideReal, ensureGoalBranch, readGoalRecords } from "../../lib/git.mjs";
import { checkEntry } from "../../lib/evidence.mjs";
import { openDraftPullRequest } from "../../lib/merge.mjs";

test("F-206.S3/S5 Stop all lists still-running Factory threads and marks open packages stopped; branches are not touched", async () => {
  const d = mkdtempSync(join(tmpdir(), "fac-stop-"));
  const put = (n, status) => writeFileSync(join(d, n), JSON.stringify({ type: "WorkPackage", record: { packageId: "pkg-1", status } }));
  put("pkg-1-r1.json", "candidate"); put("pkg-2-r1.json", "done");
  const runCli = async () => JSON.stringify([{ threadId: "t1", title: "x [factory:g1:pkg-1:1]", status: "running" }, { threadId: "t2", title: "y [factory:g1:pkg-2:1]", status: "completed" }, { threadId: "t3", title: "z [factory:other:pkg-1:1]", status: "running" }]);
  const r = await reconcileStop({ runCli, goal: "g1", goalDir: d });
  assert.deepEqual(r.running.map((t) => t.threadId), ["t1"]); assert.deepEqual(r.stopped, ["pkg-1-r1.json"]); assert.match(r.message, /t1/);
  assert.equal(JSON.parse(readFileSync(join(d, "pkg-1-r1.json"), "utf8")).record.status, "stopped"); assert.equal(JSON.parse(readFileSync(join(d, "pkg-2-r1.json"), "utf8")).record.status, "done");
  assert.match((await reconcileStop({ runCli: async () => "[]", goal: "g1", goalDir: d })).message, /No Factory thread/);
});
test("finding 9: a link inside the repository that points outside is refused for records and evidence", () => {
  const repo = mkdtempSync(join(tmpdir(), "fac-sym-")), outside = mkdtempSync(join(tmpdir(), "fac-out-"));
  mkdirSync(join(repo, "factory")); writeFileSync(join(outside, "secret.json"), "{}");
  try { symlinkSync(outside, join(repo, "factory", "g1"), "junction"); } catch { return; }
  assert.equal(insideReal(repo, join(repo, "factory", "g1")), false); assert.equal(insideReal(repo, join(repo, "factory")), true);
  assert.throws(() => readGoalRecords(repo, "factory", "g1", "A"), /escapes/);
  writeFileSync(join(outside, "e.txt"), "x");
  assert.match(checkEntry(join(repo, "factory", "g1"), { path: "e.txt", sha256: "0".repeat(64) }).reason, /link|hash/);
});
test("replay safety: an existing goal branch from the same base is adopted; a foreign branch is refused", () => {
  const d = mkdtempSync(join(tmpdir(), "fac-ens-")); const g = (...x) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...x], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(d, "a"), "1"); g("add", "."); g("commit", "-qm", "1");
  assert.equal(ensureGoalBranch(d, "g1", "main").adopted, false); assert.equal(ensureGoalBranch(d, "g1", "main").adopted, true);
  g("branch", "-D", "factory/g1/main"); g("checkout", "-q", "--orphan", "x"); writeFileSync(join(d, "b"), "2"); g("add", "."); g("commit", "-qm", "orphan"); g("branch", "-f", "factory/g2/main", "x"); g("checkout", "-q", "main");
  assert.throws(() => ensureGoalBranch(d, "g2", "main"), /Another local branch/);
  g("branch", "-D", "x");
  assert.throws(() => ensureGoalBranch(d, "g2", "main"), /does not descend/);
  g("branch", "-D", "factory/g2/main"); ensureGoalBranch(d, "g3", "main");
  assert.throws(() => ensureGoalBranch(d, "g4", "main"), /only one is allowed/, "a second Factory branch is refused");
});
test("replay safety: a draft PR that already exists is reused, never created twice; a non-draft one is not touched", async () => {
  let creates = 0; const forge = { findPullRequest: async () => ({ url: "u1", draft: true }), createPullRequest: async () => { creates++; return { url: "u2", draft: true }; } };
  const pr = await openDraftPullRequest({ forge, pushApproved: true, pushed: { ref: "refs/heads/b" }, base: "main", title: "t", body: "b" });
  assert.equal(pr.url, "u1"); assert.equal(creates, 0);
  await assert.rejects(openDraftPullRequest({ forge: { findPullRequest: async () => ({ url: "u", draft: false }) }, pushApproved: true, pushed: { ref: "refs/heads/b" }, base: "main", title: "t", body: "b" }), /not a draft/);
});
