import { test } from "node:test";
import assert from "node:assert/strict";
import { launchPackage } from "../../lib/agents.mjs";

function fake({ sendFails = false } = {}) {
  const sent = [], started = [];
  const runCli = async (args) => {
    if (args[1] === "start") started.push(args);
    if (args[1] === "list") return JSON.stringify(started.map((a) => ({ threadId: "t1", title: a[a.indexOf("--title") + 1], runtimeMode: "auto", status: "completed" })));
    if (args[1] === "show") return "[user]\nthe task\n[assistant]\nDid the work.\nOpen items: none";
    if (args[1] === "send") { if (sendFails) throw new Error("gone"); sent.push(args); }
    return "";
  };
  return { runCli, sent, started };
}
const base = { goal: "g", pkg: "pkg-1", attempt: 1, label: "A", message: "do it", wait: true, approvedMode: "auto" };

test("F-904 a finished agent is reported to the starting thread and is told to settle", async () => {
  const f = fake();
  await launchPackage({ runCli: f.runCli, ...base, report: "parent" });
  assert.match(f.started[0][3], /t3_thread_organize/);
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0][2], "parent");
  assert.match(f.sent[0][3], /Did the work/);
  assert.doesNotMatch(f.sent[0][3], /the task/);
  await launchPackage({ runCli: f.runCli, ...base, report: "other-parent" });
  assert.equal(f.started.length, 1);
  assert.equal(f.sent[1][2], "other-parent");
});

test("F-904 no starting thread sends nothing, and a failed report does not fail the launch", async () => {
  const quiet = fake();
  await launchPackage({ runCli: quiet.runCli, ...base });
  assert.equal(quiet.sent.length, 0);
  const broken = fake({ sendFails: true });
  assert.equal((await launchPackage({ runCli: broken.runCli, ...base, report: "parent" })).threadId, "t1");
});
