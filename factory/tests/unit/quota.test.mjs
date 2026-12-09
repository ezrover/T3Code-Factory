import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { admit, admitStart, ownerActivity, quotaDecision, readUsage, usageNote } from "../../lib/quota.mjs";
import { execFileSync } from "node:child_process";
import { checkoutProblem } from "../../lib/git.mjs";
import { parseSettings } from "../../lib/settings.mjs";

// Shapes as T3 Code writes them in <home>/caches/*.json (values made up).
const NOW = Date.parse("2026-12-09T18:00:00.000Z");
const weekly = (usedPercent, resetsAt = "2026-12-12T18:00:00.000Z") => ({ checkedAt: "2026-12-09T17:55:00.000Z", windows: [{ id: "primary", kind: "weekly", label: "Weekly", windowDurationMins: 10080, usedPercent, resetsAt }] });
const unavailable = { checkedAt: "2026-12-09T17:55:00.000Z", windows: [], unavailable: { reason: "unsupported", message: "Sign in to see limits." } };
const settings = (limits = {}) => parseSettings(JSON.stringify({ limits }));
const opts = { provider: "codex", reservePercent: 10, maxAgeMinutes: 60 };

test("F-809: a window short of its reserve holds the start; one with room lets it go", () => {
  assert.equal(quotaDecision(weekly(46), opts, NOW).ok, true);
  const held = quotaDecision(weekly(99), opts, NOW);
  assert.equal(held.ok, false);
  assert.match(held.reason, /Weekly window has 1% left/);
});

test("F-809: the reserve shrinks as the reset nears, so quota about to reset is spent", () => {
  // 3 of 7 days left: reserve 10% x 3/7 = 4.3%. 95% used leaves 5%, which is enough; 97% leaves 3%, which is not.
  assert.equal(quotaDecision(weekly(95), opts, NOW).ok, true);
  assert.equal(quotaDecision(weekly(97), opts, NOW).ok, false);
  // One hour before the reset nearly nothing is held back.
  assert.equal(quotaDecision(weekly(99.5, "2026-12-09T19:00:00.000Z"), opts, NOW).ok, true);
});

test("F-809: an unavailable, missing or stale reading is unknown and does not block", () => {
  for (const u of [unavailable, null, { ...weekly(46), checkedAt: "2026-12-09T15:00:00.000Z" }]) {
    const r = quotaDecision(u, opts, NOW);
    assert.deepEqual([r.ok, r.known], [true, false]);
    assert.match(r.reason, /without a quota check/);
  }
  assert.match(quotaDecision(unavailable, opts, NOW).reason, /Sign in to see limits/);
  assert.equal(quotaDecision(weekly(99), { ...opts, reservePercent: 0 }, NOW).ok, true);
});

test("F-809: an unreadable window neither counts as unused nor hides a short one", () => {
  const two = (first) => ({ checkedAt: "2026-12-09T17:55:00.000Z", windows: [{ id: "session", ...first }, weekly(99).windows[0]] });
  for (const first of [{ usedPercent: undefined }, { usedPercent: null }, { usedPercent: "?" }]) assert.equal(quotaDecision(two(first), opts, NOW).ok, false);
  const nullOnly = quotaDecision({ checkedAt: "2026-12-09T17:55:00.000Z", windows: [{ id: "session", usedPercent: null }] }, opts, NOW);
  assert.deepEqual([nullOnly.ok, nullOnly.known], [true, false]);
});

test("F-809: a stale reading that is already short holds until its window resets", () => {
  const old = (used, resetsAt) => ({ ...weekly(used, resetsAt), checkedAt: "2026-12-09T15:00:00.000Z" });
  const held = quotaDecision(old(99), opts, NOW);
  assert.equal(held.ok, false);
  assert.match(held.reason, /reading 180 minutes old/);
  // Its window reset an hour ago, so the old figure says nothing about now.
  assert.deepEqual([quotaDecision(old(99, "2026-12-09T17:00:00.000Z"), opts, NOW).ok, quotaDecision(old(99, "2026-12-09T17:00:00.000Z"), opts, NOW).known], [true, false]);
});

test("F-809: usage is read from T3 Code's provider cache by instance id", () => {
  const home = mkdtempSync(join(tmpdir(), "fac-q-"));
  mkdirSync(join(home, "caches"));
  writeFileSync(join(home, "caches", "renamed.json"), JSON.stringify({ instanceId: "codex", usageLimits: weekly(80) }));
  writeFileSync(join(home, "caches", "claudeAgent.json"), JSON.stringify({ usageLimits: weekly(10) }));
  writeFileSync(join(home, "caches", "broken.json"), "{");
  assert.equal(readUsage(home, "codex").windows[0].usedPercent, 80);
  assert.equal(readUsage(home, "claudeAgent").windows[0].usedPercent, 10);
  assert.equal(readUsage(home, "antigravity"), null);
  assert.equal(usageNote(["codex", "codex", "antigravity"], { nowMs: NOW, home }), "codex: Weekly 80% used; antigravity unknown");
  assert.match(usageNote(["codex"], { nowMs: NOW + 120 * 60000, home, maxAgeMinutes: 60 }), /\(read 125 minutes ago\)$/);
});

test("F-810: a thread you touched within the idle window holds the start; Factory threads do not count", () => {
  const recent = { threadId: "t1", title: "my work", status: "idle", updatedAt: "2026-12-09T17:45:00.000Z" };
  const old = { threadId: "t2", title: "yesterday", status: "idle", updatedAt: "2026-12-08T10:00:00.000Z" };
  const running = { threadId: "t3", title: "long job", status: "running", updatedAt: "2026-12-08T10:00:00.000Z" };
  const factory = { threadId: "t4", title: "Build pkg-1 [factory:g-1:pkg-1:1]", status: "running", updatedAt: "2026-12-09T17:59:00.000Z" };
  const gate = { threadId: "t5", title: "Needs approval (gate-plan): g-1 [factory:g-1:gate-gate-plan:1]", status: "running", updatedAt: "2026-12-09T17:59:00.000Z" };
  assert.equal(ownerActivity([recent], { idleMinutes: 30, nowMs: NOW }).active, true);
  assert.equal(ownerActivity([running], { idleMinutes: 30, nowMs: NOW }).active, true);
  assert.equal(ownerActivity([old, factory, gate], { idleMinutes: 30, nowMs: NOW }).active, false);
  assert.equal(ownerActivity([recent], { idleMinutes: 10, nowMs: NOW }).active, false);
  assert.equal(ownerActivity([recent], { idleMinutes: 0, nowMs: NOW }).active, false);
  // A metadata sweep moves a settled thread's updatedAt; only its settledAt says when you last finished with it.
  const swept = { threadId: "t6", title: "done earlier", status: "idle", settled: true, settledAt: "2026-12-08T10:00:00.000Z", updatedAt: "2026-12-09T17:58:00.000Z" };
  const settledNow = { ...swept, settledAt: "2026-12-09T17:50:00.000Z" };
  const asking = { threadId: "t7", title: "needs my answer", status: "waiting", updatedAt: "2026-12-09T09:00:00.000Z" };
  assert.equal(ownerActivity([swept, asking], { idleMinutes: 30, nowMs: NOW }).active, false);
  assert.equal(ownerActivity([settledNow], { idleMinutes: 30, nowMs: NOW }).active, true);
});

test("F-809, F-810: admission checks the owner first, then each provider once", () => {
  const read = (p) => (p === "codex" ? weekly(99) : weekly(20));
  const busy = [{ threadId: "t", title: "mine", status: "running" }];
  // codex is short too, so only checking the owner first gives the owner's reason.
  assert.match(admit({ settings: settings(), providers: ["codex"], readUsageFor: read, threads: busy, nowMs: NOW }).reason, /you were active/);
  const r = admit({ settings: settings(), providers: ["claudeAgent", "codex"], readUsageFor: read, threads: [], nowMs: NOW });
  assert.equal(r.ok, false);
  assert.match(r.reason, /^codex Weekly/);
  assert.equal(admit({ settings: settings({ quotaReservePercent: 0, ownerIdleMinutes: 0 }), providers: ["codex"], readUsageFor: read, threads: busy, nowMs: NOW }).ok, true);
});

test("F-809: a trigger's admission reads the project's threads and refuses, never throws, when it cannot", async () => {
  const payload = { projectPath: "/p", provider: "claudeAgent", model: "m" };
  const seen = [];
  const ok = await admitStart({ payload, settings: settings(), runCli: async (a) => { seen.push(a); return "[]"; }, nowMs: NOW, checkout: () => "", home: mkdtempSync(join(tmpdir(), "fac-q-")) });
  assert.equal(ok.ok, true);
  assert.deepEqual(seen[0], ["thread", "list", "--project", "/p", "--json"]);
  const bad = await admitStart({ payload, settings: () => { throw new Error("no default branch"); }, runCli: async () => "[]", nowMs: NOW, checkout: () => "" });
  assert.deepEqual([bad.ok, /no default branch/.test(bad.reason)], [false, true]);
  for (const out of ['{"error":"project not found"}', "null"]) {
    const r = await admitStart({ payload, settings: settings(), runCli: async () => out, nowMs: NOW, checkout: () => "" });
    assert.deepEqual([r.ok, /did not return a list/.test(r.reason)], [false, true], out);
  }
  const down = await admitStart({ payload, settings: settings(), runCli: async () => { throw new Error("server not running"); }, nowMs: NOW, checkout: () => "" });
  assert.deepEqual([down.ok, /server not running/.test(down.reason)], [false, true]);
});

test("F-103: the admission limits are validated and named in errors", () => {
  assert.deepEqual([settings().limits.quotaReservePercent, settings().limits.ownerIdleMinutes, settings().limits.quotaMaxAgeMinutes], [10, 30, 60]);
  assert.throws(() => settings({ quotaReservePercent: 95 }), /limits\.quotaReservePercent/);
  assert.throws(() => settings({ ownerIdleMinutes: -1 }), /limits\.ownerIdleMinutes/);
  assert.throws(() => settings({ quotaMaxAgeMinutes: 0 }), /limits\.quotaMaxAgeMinutes/);
});

test("F-809: a fresh reading of a window that has since reset holds nothing back, and null windows are ignored", () => {
  // Read 5 minutes ago at 99%, but the window reset 1 minute ago: that usage is gone.
  const reset = { checkedAt: "2026-12-09T17:55:00.000Z", windows: [null, { id: "session", label: "5h", windowDurationMins: 300, usedPercent: 99, resetsAt: "2026-12-09T17:59:00.000Z" }] };
  assert.equal(quotaDecision(reset, opts, NOW).ok, true);
  assert.deepEqual([quotaDecision({ checkedAt: "2026-12-09T17:55:00.000Z", windows: [null] }, opts, NOW).ok, quotaDecision({ checkedAt: "2026-12-09T17:55:00.000Z", windows: [null] }, opts, NOW).known], [true, false]);
  const undated = quotaDecision({ ...weekly(99), checkedAt: "not a date" }, opts, NOW);
  assert.equal(undated.ok, false);
  assert.doesNotMatch(undated.reason, /NaN/);
});

test("F-809: an instance file with no reading does not hide another file that has one", () => {
  const home = mkdtempSync(join(tmpdir(), "fac-q-"));
  mkdirSync(join(home, "caches"));
  writeFileSync(join(home, "caches", "a-empty.json"), JSON.stringify({ instanceId: "codex" }));
  writeFileSync(join(home, "caches", "b-full.json"), JSON.stringify({ instanceId: "codex", usageLimits: weekly(70) }));
  assert.equal(readUsage(home, "codex").windows[0].usedPercent, 70);
});

test("F-809, F-810: admission counts the closing reviewer's provider and not the thread the goal reports to", async () => {
  const home = mkdtempSync(join(tmpdir(), "fac-q-"));
  mkdirSync(join(home, "caches"));
  writeFileSync(join(home, "caches", "codex.json"), JSON.stringify({ instanceId: "codex", usageLimits: weekly(99) }));
  // By default a claudeAgent goal's closing review runs on codex; its authors and verifiers stay on claudeAgent.
  const s = settings();
  const recent = [{ threadId: "parent-1", title: "where I asked for it", status: "idle", updatedAt: "2026-12-09T17:58:00.000Z" }];
  const payload = { projectPath: "/p", provider: "claudeAgent", model: "m", parentThread: "parent-1" };
  const r = await admitStart({ payload, settings: s, runCli: async () => JSON.stringify(recent), nowMs: NOW, home, checkout: () => "" });
  assert.equal(r.ok, false, "the reviewer's short codex window holds the start");
  assert.match(r.reason, /^codex Weekly/, "the parent thread's recent message is not counted as the owner working");
  const off = parseSettings(JSON.stringify({ improvement: { enabled: false } }));
  assert.equal((await admitStart({ payload, settings: off, runCli: async () => JSON.stringify(recent), nowMs: NOW, home, checkout: () => "" })).ok, true);
});

test("F-810: an automatic start is refused before anything is claimed when the checkout cannot take a goal", async () => {
  const repo = mkdtempSync(join(tmpdir(), "fac-co-")); const g = (...a) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...a], { cwd: repo, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); writeFileSync(join(repo, "a.txt"), "one\n"); g("add", "."); g("commit", "-qm", "i");
  const calls = [];
  const start = () => admitStart({ payload: { projectPath: repo, provider: "claudeAgent", model: "m" }, settings: settings(), runCli: async (a) => { calls.push(a); return "[]"; }, nowMs: NOW, home: mkdtempSync(join(tmpdir(), "fac-q-")) });
  assert.equal(checkoutProblem(repo), "");
  assert.equal((await start()).ok, true);
  writeFileSync(join(repo, "notes.txt"), "untracked\n");
  assert.equal((await start()).ok, true, "an untracked file is not in the way");
  writeFileSync(join(repo, "a.txt"), "my work\n");
  const dirty = await start();
  assert.deepEqual([dirty.ok, /uncommitted changes \(1 file/.test(dirty.reason)], [false, true]);
  g("checkout", "-q", "--", "a.txt"); g("branch", "factory/g-1/main");
  const n = calls.length;
  const taken = await start();
  assert.deepEqual([taken.ok, /Factory branch already exists \(factory\/g-1\/main\)/.test(taken.reason)], [false, true]);
  assert.equal(calls.length, n, "the refusal comes before any other check");
});
