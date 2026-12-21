import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const start = fileURLToPath(new URL("../../start.mjs", import.meta.url));

test("start.mjs uses the T3 home in T3CODE_HOME", () => {
  const root = mkdtempSync(join(tmpdir(), "factory-start-"));
  try {
    const home = join(root, "t3home"), user = join(root, "user");
    mkdirSync(join(home, "userdata"), { recursive: true });
    mkdirSync(user);
    const settings = join(home, "userdata", "settings.json");
    writeFileSync(settings, JSON.stringify({ workflowsEnabled: false }));
    const db = new DatabaseSync(join(home, "userdata", "statev2.sqlite"));
    db.exec("create table orchestration_v2_projection_threads (thread_id text, payload_json text)");
    db.prepare("insert into orchestration_v2_projection_threads values (?, ?)").run("T1", JSON.stringify({ modelSelection: { model: "m", options: [] } }));
    db.close();
    const t3 = join(root, "t3.mjs");
    writeFileSync(t3, 'console.log(process.argv[2] === "thread" ? JSON.stringify([{ threadId: "T1", title: "t", providerInstanceId: "p", model: "m", runtimeMode: "auto" }]) : "started");');
    const goal = join(root, "goal.json");
    writeFileSync(goal, JSON.stringify({ projectPath: root, projectId: "P1", goalId: "g1", baseBranch: "main", goal: "Check", criteria: ["Pass"] }));
    const run = () => execFileSync(process.execPath, [start, goal, "--thread", "T1", "--t3", t3], { env: { ...process.env, T3CODE_HOME: home, HOME: user, USERPROFILE: user }, stdio: "pipe" });
    assert.throws(run, /Workflows are off/);
    assert.deepEqual(JSON.parse(readFileSync(settings, "utf8")), { workflowsEnabled: false }, "a refused start changes no setting");
    writeFileSync(settings, JSON.stringify({ workflowsEnabled: true }));
    run();
    assert.equal(JSON.parse(readFileSync(settings, "utf8")).projectSettingsOverrides.P1.defaultRuntimeMode, "auto");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("F-304, F-206 runs.mjs and stop.mjs pass --base-dir to every T3 command (ticket 24)", () => {
  const root = mkdtempSync(join(tmpdir(), "factory-home-"));
  try {
    const calls = join(root, "calls"), t3 = join(root, "t3.mjs");
    writeFileSync(t3, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(calls)}, JSON.stringify(process.argv.slice(2)) + "\\n"); console.log("[]");`);
    const run = (name, ...args) => execFileSync(process.execPath, [fileURLToPath(new URL(`../../${name}`, import.meta.url)), ...args, "--t3", t3, "--base-dir", join(root, "home")], { stdio: "pipe" });
    run("runs.mjs");
    run("stop.mjs", "g1", "--project", root, "--folder", "factory");
    const seen = readFileSync(calls, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(seen.length, 4);
    for (const args of seen) assert.deepEqual(args.slice(-2), ["--base-dir", join(root, "home")]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
