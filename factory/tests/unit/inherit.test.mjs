import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inheritFrom, setProjectMode, withProjectMode } from "../../lib/inherit.mjs";
import { verifierPrompt } from "../../lib/verifyflow.mjs";

test("agents take the starting thread's provider, model and access level", () => {
  const rows = [{ threadId: "a", providerInstanceId: "codex", model: "m1", runtimeMode: "full-access" }];
  assert.deepEqual(inheritFrom(rows, "a"), { provider: "codex", model: "m1", runtimeMode: "full-access" });
  assert.throws(() => inheritFrom(rows, "b"), /nothing was started/);
});
test("setting a project's mode keeps every other setting", () => {
  const s = { keep: 1, projectSettingsOverrides: { p: { x: 2 }, q: { y: 3 } } };
  assert.deepEqual(withProjectMode(s, "p", "auto"), { keep: 1, projectSettingsOverrides: { p: { x: 2, defaultRuntimeMode: "auto" }, q: { y: 3 } } });
});
test("writing T3 Code's settings keeps the file's permissions and leaves no temporary file", { skip: process.platform === "win32" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-set-")), file = join(dir, "settings.json");
  for (const mode of [0o600, 0o640]) {
    writeFileSync(file, '{"keep":1}'); chmodSync(file, mode);
    setProjectMode(file, "p", "auto");
    assert.equal(statSync(file).mode & 0o777, mode);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { keep: 1, projectSettingsOverrides: { p: { defaultRuntimeMode: "auto" } } });
  }
  assert.deepEqual(readdirSync(dir), ["settings.json"]);
});
test("a verifier is told the goal, every criterion and the task, and may not pass what it did not check", () => {
  const p = verifierPrompt({ goal: "g1", goalText: "Add clamp", criteria: ["clamps low", "clamps high"], task: "write clamp()", criterion: "AC-1", role: "diff-audit", candidateCommit: "abc" });
  for (const part of ["Add clamp", "AC-1: clamps low", "AC-2: clamps high", "write clamp()", "answer inconclusive"]) assert.ok(p.includes(part), part);
});

test("a reply that admits deferred or unfinished work cannot pass", async () => {
  const { declaresUndone } = await import("../../lib/verifyflow.mjs");
  for (const bad of ["**Limits**\n- not run\nVERDICT: pass", "## Deferred\nVERDICT: pass", "Open items: type-check\nVERDICT: pass", "[assistant]\nFollow-ups:\n- x"]) assert.equal(declaresUndone(bad), true, bad);
  for (const good of ["Open items: none\nVERDICT: pass", "The size limit is enforced and tested.\nVERDICT: pass", "[assistant]\nLimits\n[assistant]\nAll checked.\nVERDICT: pass"]) assert.equal(declaresUndone(good), false, good);
});
test("a busy thread is given time to settle before the owner is asked", async () => {
  const { launchPackage } = await import("../../lib/agents.mjs");
  let lists = 0;
  const runCli = async (a) => (a[1] === "list" ? JSON.stringify([{ threadId: "t", title: "x [factory:g:pkg-1:1]", runtimeMode: "auto", status: ++lists < 3 ? "running" : "completed" }]) : "");
  const r = await launchPackage({ runCli, goal: "g", pkg: "pkg-1", attempt: 1, label: "x", message: "m", wait: true, settleMs: 60000, pause: async () => {} });
  assert.equal(r.status, "completed");
});

test("agents run at the starting thread's effort, on authors and verifiers alike", async () => {
  const { modelOptionsOf } = await import("../../lib/inherit.mjs");
  const { runVerifiers } = await import("../../lib/verifyflow.mjs");
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const file = join(mkdtempSync(join(tmpdir(), "fac-db-")), "s.sqlite");
  const db = new DatabaseSync(file);
  db.exec("create table orchestration_v2_projection_threads (thread_id text, payload_json text)");
  db.prepare("insert into orchestration_v2_projection_threads values (?, ?)").run("a", JSON.stringify({ modelSelection: { options: [{ id: "effort", value: "low" }] } }));
  db.close();
  assert.deepEqual(await modelOptionsOf(file, "a"), ["effort=low"]);
  await assert.rejects(modelOptionsOf(file, "b"), /nothing was started/);

  const started = [];
  const runCli = async (args) => {
    if (args[1] === "start") started.push(args);
    if (args[1] === "list") return JSON.stringify(started.map((a, i) => ({ threadId: `t${i}`, title: a[a.indexOf("--title") + 1], runtimeMode: "auto", status: "completed" })));
    return "VERDICT: pass";
  };
  await runVerifiers({ runCli, goal: "g", pkg: "pkg-1", attempt: 1, roles: ["diff-audit"], criterion: "AC-1", candidateCommit: "c", authorThread: "author", provider: "p", model: "m", modelOptions: ["effort=low"] });
  assert.equal(started[0][started[0].indexOf("--option") + 1], "effort=low");
});

test("F-110 a starting thread in another project is read from T3's store", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtempSync } = await import("node:fs"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const { storedThread } = await import("../../lib/inherit.mjs");
  const file = join(mkdtempSync(join(tmpdir(), "fac-db-")), "s.sqlite");
  const db = new DatabaseSync(file);
  db.exec("create table orchestration_v2_projection_threads (thread_id text, payload_json text)");
  db.prepare("insert into orchestration_v2_projection_threads values (?, ?)").run("t", JSON.stringify({ title: "Factory", providerInstanceId: "p", runtimeMode: "auto", modelSelection: { model: "m" } }));
  db.close();
  assert.deepEqual(await storedThread(file, "t"), { threadId: "t", title: "Factory", providerInstanceId: "p", model: "m", runtimeMode: "auto" });
  assert.equal(await storedThread(file, "missing"), null);
});
