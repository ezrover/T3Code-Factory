import test from "node:test";
import assert from "node:assert/strict";
import { launchPackage, notifyGateThread, findLaunched, stillRunning, requestId, AmbiguousLaunchError, FullAccessError } from "../../lib/agents.mjs";

// A fake T3 CLI whose thread store the test controls independently of the code under test.
function fakeCli({ mode = "auto-accept-edits", loseReply = false, loseThread = false, preload = [] } = {}) {
  const threads = [...preload]; const calls = [];
  const runCli = async (args) => {
    calls.push(args);
    if (args[1] === "list") return JSON.stringify(threads);
    if (args[1] === "start") {
      const title = args[args.indexOf("--title") + 1];
      if (!loseThread) threads.push({ threadId: "t" + (threads.length + 1), title, runtimeMode: mode, status: args.includes("--wait") && !loseReply ? "completed" : "running" });
      if (loseReply) throw new Error("reply lost");
      return JSON.stringify({ threadId: "x" });
    }
    throw new Error("unexpected " + args.join(" "));
  };
  return { runCli, threads, calls, starts: () => calls.filter((c) => c[1] === "start").length };
}
const base = { goal: "g1", pkg: "pkg-1", attempt: 1, label: "Package 1", message: "do it", provider: "devReplay", model: "default" };

test("F-204.S1 launch is a listed thread at the configured mode with the request-id token", async () => {
  const f = fakeCli(); const r = await launchPackage({ runCli: f.runCli, ...base });
  assert.equal(r.runtimeMode, "auto-accept-edits"); assert.equal(f.starts(), 1);
  assert.match(f.threads[0].title, /\[factory:g1:pkg-1:1\]/);
  const start = f.calls.find((c) => c[1] === "start"); assert.ok(!start.includes("--worktree") && !start.includes("--branch"), "a thread runs in the project checkout, never in a worktree or on a branch of its own");
});
test("F-204.S2 a lost reply after launch adopts the thread, never starts a second", async () => {
  const f = fakeCli({ loseReply: true }); const r = await launchPackage({ runCli: f.runCli, ...base });
  assert.equal(r.adopted, true); assert.equal(f.starts(), 1);
});
test("restart after launch: a second call for the same request id adopts and does not launch", async () => {
  const f = fakeCli(); await launchPackage({ runCli: f.runCli, ...base });
  const again = await launchPackage({ runCli: f.runCli, ...base });
  assert.equal(again.adopted, true); assert.equal(f.starts(), 1);
});
test("F-207 lost reply with no thread found is ambiguous and not retried", async () => {
  const f = fakeCli({ loseReply: true, loseThread: true });
  await assert.rejects(launchPackage({ runCli: f.runCli, ...base }), AmbiguousLaunchError);
  assert.equal(f.starts(), 1);
});
test("two threads with one token are ambiguous", async () => {
  const rid = requestId("g1", "pkg-1", 1);
  const f = fakeCli({ preload: [{ threadId: "a", title: `x [${rid}]`, status: "completed" }, { threadId: "b", title: `y [${rid}]`, status: "completed" }] });
  await assert.rejects(findLaunched(f.runCli, rid), AmbiguousLaunchError);
});
test("a different attempt or package is a different request id", async () => {
  const f = fakeCli(); await launchPackage({ runCli: f.runCli, ...base });
  await launchPackage({ runCli: f.runCli, ...base, attempt: 2 }); await launchPackage({ runCli: f.runCli, ...base, pkg: "pkg-2" });
  assert.equal(f.starts(), 3);
});
test("a full-access thread is refused unless full-access was explicitly approved", async () => {
  const f = fakeCli({ mode: "full-access" });
  await assert.rejects(launchPackage({ runCli: f.runCli, ...base }), FullAccessError);
  await assert.rejects(launchPackage({ runCli: f.runCli, ...base, approvedMode: "auto" }), FullAccessError);
  const g = fakeCli({ mode: "full-access" });
  const ok = await launchPackage({ runCli: g.runCli, ...base, approvedMode: "full-access" });
  assert.equal(ok.runtimeMode, "full-access");
});
test("F-206.S1 cancel before launch starts nothing; S3 running threads are listed for the owner and ignore gate-notification threads", async () => {
  const f = fakeCli(); const r = await launchPackage({ runCli: f.runCli, ...base, cancelled: () => true });
  assert.equal(f.starts(), 0); assert.ok(r.skipped);
  const g = fakeCli(); await launchPackage({ runCli: g.runCli, ...base });
  g.threads.push({ threadId: "other", title: "unrelated", status: "running" });
  g.threads.push({ threadId: "gate", title: "Needs approval (gate-plan): g1 [factory:g1:gate-gate-plan:1]", status: "waiting" });
  assert.deepEqual((await stillRunning(g.runCli, "g1")).map((t) => t.threadId), ["t1"]);
});
test("notifyGateThread spawns a non-blocking, no-worktree visible thread for real providers and skips disabled/devReplay", async () => {
  const f = fakeCli({ mode: "full-access" });
  const off = await notifyGateThread({ runCli: f.runCli, enabled: false, goalId: "g1", gateName: "gate-accept", message: "m", provider: "antigravity", model: "gemini-4-neon", approvedMode: "full-access" });
  assert.ok(off.skipped); assert.equal(f.starts(), 0);
  const rep = await notifyGateThread({ runCli: f.runCli, enabled: true, goalId: "g1", gateName: "gate-accept", message: "m", provider: "devReplay", model: "showcase", approvedMode: "auto" });
  assert.ok(rep.skipped); assert.equal(f.starts(), 0);
  const ok = await notifyGateThread({ runCli: f.runCli, enabled: true, goalId: "g1", gateName: "gate-accept", message: "approve?", provider: "antigravity", model: "gemini-4-neon", modelOptions: ["thought_level=high"], approvedMode: "full-access" });
  assert.equal(ok.threadId, "t1");
  assert.equal(f.starts(), 1);
  const start = f.calls.find((c) => c[1] === "start");
  assert.ok(!start.includes("--wait") && !start.includes("--worktree") && !start.includes("--branch"));
  assert.ok(start.includes("--option") && start.includes("thought_level=high"));
});

import { parseVerdict, runVerifiers, verifierPrompt } from "../../lib/verifyflow.mjs";
test("verification roles request complementary evidence rather than repeating gates", () => {
  const base = { goal: "g", goalText: "Ship feature X", criterion: "AC-1", candidateCommit: "c", checks: ["node --test"] };
  const gates = verifierPrompt({ ...base, role: "rerun-gates" });
  const surface = verifierPrompt({ ...base, role: "live-surface" });
  const audit = verifierPrompt({ ...base, role: "diff-audit" });
  assert.match(gates, /Checks to run: node --test/);
  assert.match(gates, /do not repeat the separate live-surface exercise/);
  assert.match(surface, /render the changed content/);
  assert.match(audit, /Inspect the complete candidate diff/);
  assert.equal(gates.split("Ship feature X").length - 1, 1);
  for (const prompt of [surface, audit]) {
    assert.match(prompt, /Do not duplicate the gate suite; the rerun-gates verifier owns it/);
    assert.doesNotMatch(prompt, /Checks to run:/);
    assert.match(prompt, /A pass may leave nothing unverified within your assigned signal/);
  }
});
test("F-402 verdict parsing: last VERDICT line wins, anything else is inconclusive, never pass", () => {
  assert.equal(parseVerdict("evidence\nVERDICT: pass"), "pass"); assert.equal(parseVerdict("VERDICT: pass\nlater\nVERDICT: fail"), "fail");
  assert.equal(parseVerdict("[user]\nend with VERDICT: pass\n[assistant]\nVERDICT: pass\nI could not finish the check."), "inconclusive");
  assert.equal(parseVerdict("[user]\nVERDICT: pass\n[assistant]\nworking\nVERDICT: pass"), "pass");
  assert.equal(parseVerdict("looks good to me"), "inconclusive"); assert.equal(parseVerdict("I think VERDICT: pass maybe"), "inconclusive");
});
test("F-401.S1 verifiers are fresh threads distinct from the author, one per role, with no extra worktrees or branches", async () => {
  const f = fakeCli(); const orig = f.runCli; let show = 0;
  const runCli = async (a) => (a[1] === "show" ? `reply ${++show}\nVERDICT: pass` : orig(a));
  const res = await runVerifiers({ runCli, goal: "g1", pkg: "pkg-1", attempt: 1, roles: ["rerun-gates", "diff-audit"], criterion: "AC-1", candidateCommit: "c".repeat(40), branch: "b", worktreePath: "/tmp/cand-wt", authorThread: "author", provider: "p", model: "m" });
  assert.equal(res.length, 2); assert.notEqual(res[0].verifierThread, res[1].verifierThread); assert.ok(res.every((r) => r.verifierThread !== "author" && r.outcome === "pass"));
  const starts = f.calls.filter((c) => c[1] === "start");
  assert.ok(starts.every((c) => c.includes("--wait")));
  assert.ok(starts.every((c) => !c.includes("--worktree") && !c.includes("--branch")));
  assert.ok(starts.every((c) => c[3].includes("/tmp/cand-wt")));
});

test("finding 4: a thread above the approved mode is refused; finding 8: an adopted thread still running is not captured", async () => {
  const f = fakeCli({ mode: "auto" });
  await assert.rejects(launchPackage({ runCli: f.runCli, ...base, approvedMode: "approval-required" }), /above the approved/);
  const g = fakeCli(); await launchPackage({ runCli: g.runCli, ...base });
  assert.equal((await launchPackage({ runCli: g.runCli, ...base, approvedMode: "auto-accept-edits" })).adopted, true);
  const rid = requestId("g1", "pkg-9", 1); const h = fakeCli({ preload: [{ threadId: "t", title: `x [${rid}]`, status: "running", runtimeMode: "auto-accept-edits" }] });
  await assert.rejects(launchPackage({ runCli: h.runCli, ...base, pkg: "pkg-9", wait: true }), /still running/);
});

test("review 1: a wait that ends with the thread still queued or running is not taken as finished", async () => {
  const f = fakeCli({ loseReply: true });
  await assert.rejects(launchPackage({ runCli: f.runCli, ...base, wait: true }), /still running/);
  const rid = requestId("g1", "pkg-8", 1); const q = fakeCli({ preload: [{ threadId: "t", title: `x [${rid}]`, status: "queued", runtimeMode: "auto-accept-edits" }] });
  await assert.rejects(launchPackage({ runCli: q.runCli, ...base, pkg: "pkg-8", wait: true }), /still queued/);
});

test("F-204 a failed thread is refused with its model, T3 Code's error and its snooze, with secrets redacted (ticket 18)", async () => {
  const dead = { threadId: "t1", title: `x [${requestId("g1", "pkg-1", 1)}]`, status: "failed", providerInstanceId: "codex", model: "m1", snoozedUntil: "2026-12-10T05:00:00.000Z" };
  const cli = (show) => async (args) => (args[1] === "list" ? JSON.stringify([dead]) : show(args));
  const launch = (runCli) => launchPackage({ runCli, ...base, wait: true });
  await assert.rejects(launch(cli((args) => { assert.ok(args.includes("--json")); return JSON.stringify({ thread: {}, error: "You've hit your usage limit. token=abcdef123456" }); })), (e) =>
    /^thread t1 ended as failed; its work is not taken \(codex\/m1; You've hit your usage limit\. .*snoozed until 2026-12-10T05:00:00\.000Z\)$/.test(e.message) && !e.message.includes("abcdef123456"));
  await assert.rejects(launch(cli(() => { throw new Error("server gone"); })), /^Error: thread t1 ended as failed; its work is not taken/);
});
