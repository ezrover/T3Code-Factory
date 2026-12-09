import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { git } from "../../lib/git.mjs";
import { changedSettings, pushGoalBranch, openDraftPullRequest, recordRelease, acceptSummary, formatRefused } from "../../lib/merge.mjs";

const sh = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" }).trim();
function fixture() {
  const d = mkdtempSync(join(tmpdir(), "fac-m-")); sh(d, "init", "-q", "-b", "main");
  mkdirSync(join(d, "factory")); writeFileSync(join(d, ".factory.json"), "{}"); writeFileSync(join(d, "a.txt"), "base\n"); writeFileSync(join(d, "b.txt"), "base\n");
  sh(d, "add", "."); sh(d, "commit", "-qm", "init"); sh(d, "branch", "factory/g/main");
  return { d };
}

test("F-703.S2 no push before approval; after approval only the goal ref reaches the bare remote", () => {
  const { d } = fixture(); const bare = mkdtempSync(join(tmpdir(), "fac-bare-")); sh(bare, "init", "-q", "--bare"); sh(d, "remote", "add", "origin", bare);
  assert.throws(() => pushGoalBranch({ repo: d, remote: "origin", branch: "factory/g/main", pushApproved: false }), /not been approved/);
  assert.equal(sh(bare, "branch", "--list").trim(), "", "nothing pushed");
  assert.throws(() => pushGoalBranch({ repo: d, remote: "origin", branch: "factory/g/main", pushApproved: true }), /needs the reviewed commit/);
  const reviewed = git(d, "rev-parse", "factory/g/main");
  sh(d, "checkout", "-q", "factory/g/main"); writeFileSync(join(d, "late.txt"), "late"); sh(d, "add", "."); sh(d, "commit", "-qm", "late"); sh(d, "checkout", "-q", "main");
  assert.throws(() => pushGoalBranch({ repo: d, remote: "origin", branch: "factory/g/main", pushApproved: true, expectedTip: reviewed }), /moved after review/);
  assert.equal(sh(bare, "branch", "--list").trim(), "", "a moved branch pushed nothing");
  const r = pushGoalBranch({ repo: d, remote: "origin", branch: "factory/g/main", pushApproved: true, expectedTip: git(d, "rev-parse", "factory/g/main") });
  assert.equal(r.ref, "refs/heads/factory/g/main"); assert.equal(sh(bare, "for-each-ref", "--format=%(refname)").trim(), "refs/heads/factory/g/main");
});
test("F-704.S1 draft PR only after push approval and push; a forge that ignores draft is rejected; release authorizes nothing", async () => {
  const calls = []; const forge = { createPullRequest: async (a) => { calls.push(a); return { url: "u", draft: a.draft }; } };
  await assert.rejects(openDraftPullRequest({ forge, pushApproved: false, pushed: null, base: "main", title: "t", body: "b" }), /only after factory.push/);
  assert.equal(calls.length, 0);
  const pr = await openDraftPullRequest({ forge, pushApproved: true, pushed: { ref: "refs/heads/factory/g/main" }, base: "main", title: "t", body: "b" });
  assert.equal(pr.draft, true); assert.equal(calls[0].draft, true); assert.equal(calls[0].head, "factory/g/main");
  await assert.rejects(openDraftPullRequest({ forge: { createPullRequest: async () => ({ draft: false }) }, pushApproved: true, pushed: { ref: "refs/heads/x" }, base: "main", title: "t", body: "b" }), /draft/);
  const rel = recordRelease({ choice: "Ship", answeredBy: "cli" }); assert.deepEqual(rel.actionsTaken, []); assert.equal(calls.length, 1);
});
test("F-703.S1 the accept summary names the diff, evidence, verdicts, and refused reasons", () => {
  const { d } = fixture(); sh(d, "checkout", "-q", "factory/g/main"); writeFileSync(join(d, "a.txt"), "one\n"); sh(d, "commit", "-qam", "p1"); sh(d, "checkout", "-q", "main");
  const s = acceptSummary({ repo: d, baseBranch: "main", goalBranch: "factory/g/main", evidenceCount: 3, verdicts: [{ criterion: "AC-1", verdict: "pass" }], refused: [{ id: "pkg-2", reason: "out of scope: extra.md" }] });
  assert.match(s, /a\.txt/); assert.match(s, /Evidence entries: 3/); assert.match(s, /AC-1=pass/);
  assert.match(s, /Refused: pkg-2 \(out of scope: extra\.md\)/);
  assert.equal(formatRefused([]), "");
});

test("an accepted goal is merged into the base branch, keeping uncommitted work, and a blocked merge changes nothing", async () => {
  const { mergeIntoBase } = await import("../../lib/merge.mjs");
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, readFileSync, existsSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const repo = mkdtempSync(join(tmpdir(), "fac-b-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" }).trim();
  const put = (f, t) => writeFileSync(join(repo, f), t);
  g("init", "-q", "-b", "main"); put("a.txt", "1"); put("mine.txt", "1"); g("add", "."); g("commit", "-qm", "i");
  g("checkout", "-qb", "factory/g/main"); put("a.txt", "2"); g("commit", "-qam", "goal"); const tip = g("rev-parse", "HEAD"); g("checkout", "-q", "main");
  const run = () => mergeIntoBase({ repo, baseBranch: "main", goalBranch: "factory/g/main", expectedTip: tip });

  put("a.txt", "local"); const before = g("rev-parse", "main");
  assert.equal(run().merged, false);
  assert.equal(g("rev-parse", "main"), before);
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "local");

  g("checkout", "-q", "a.txt"); put("mine.txt", "wip");
  assert.equal(run().merged, true);
  assert.equal(g("show", "main:a.txt"), "2");
  assert.equal(readFileSync(join(repo, "mine.txt"), "utf8"), "wip");
  const after = g("rev-parse", "main");
  assert.equal(run().merged, true);
  assert.equal(g("rev-parse", "main"), after);

  g("checkout", "-q", "mine.txt"); g("checkout", "-qb", "other"); g("branch", "-f", "main", before);
  assert.equal(run().merged, true);
  assert.equal(g("show", "main:a.txt"), "2");
  assert.equal(g("rev-parse", "--abbrev-ref", "HEAD"), "main", "merged in place: the checkout is on the base branch afterwards");
  assert.equal(g("worktree", "list").split("\n").length, 1, "no worktree was made");
});

test("F-705 mergeIntoBase preserves full git merge diagnostics without 300-char truncation", async () => {
  const { mergeIntoBase } = await import("../../lib/merge.mjs");
  const repo = mkdtempSync(join(tmpdir(), "fac-mfull-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" }).trim();
  const names = Array.from({ length: 12 }, (_, i) => `very-long-conflicting-file-name-${String(i).padStart(2, "0")}-diagnostics.txt`);
  g("init", "-q", "-b", "main");
  for (const f of names) writeFileSync(join(repo, f), "base\n");
  g("add", "."); g("commit", "-qm", "init");
  g("checkout", "-qb", "factory/g/main");
  for (const f of names) writeFileSync(join(repo, f), "goal\n");
  g("commit", "-qam", "goal");
  const tip = g("rev-parse", "HEAD");
  g("checkout", "-q", "main");
  for (const f of names) writeFileSync(join(repo, f), "local\n");
  const r = mergeIntoBase({ repo, baseBranch: "main", goalBranch: "factory/g/main", expectedTip: tip });
  assert.equal(r.merged, false);
  assert.ok(r.reason.length > 300);
  assert.ok(r.reason.includes(names.at(-1)));
});

test("F-205 a commit that edits, adds, removes or renames the settings file is flagged; other changes are not", () => {
  const { d } = fixture(); const base = sh(d, "rev-parse", "main");
  const commit = (fn) => { sh(d, "checkout", "-q", "-B", "t", base); fn(); sh(d, "add", "-A"); sh(d, "commit", "-qm", "c"); return sh(d, "rev-parse", "HEAD"); };
  assert.equal(changedSettings(d, base, commit(() => writeFileSync(join(d, "a.txt"), "other\n"))), false);
  assert.equal(changedSettings(d, base, commit(() => writeFileSync(join(d, ".factory.json"), '{"verification":{"maxRounds":10}}'))), true);
  assert.equal(changedSettings(d, base, commit(() => sh(d, "mv", ".factory.json", "moved.json"))), true);
  sh(d, "checkout", "-q", "main");
});
