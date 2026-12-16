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
    writeFileSync(settings, "{}");
    const db = new DatabaseSync(join(home, "userdata", "statev2.sqlite"));
    db.exec("create table orchestration_v2_projection_threads (thread_id text, payload_json text)");
    db.prepare("insert into orchestration_v2_projection_threads values (?, ?)").run("T1", JSON.stringify({ modelSelection: { model: "m", options: [] } }));
    db.close();
    const t3 = join(root, "t3.mjs");
    writeFileSync(t3, 'console.log(process.argv[2] === "thread" ? JSON.stringify([{ threadId: "T1", title: "t", providerInstanceId: "p", model: "m", runtimeMode: "auto" }]) : "started");');
    const goal = join(root, "goal.json");
    writeFileSync(goal, JSON.stringify({ projectPath: root, projectId: "P1", goalId: "g1", baseBranch: "main", goal: "Check", criteria: ["Pass"] }));
    execFileSync(process.execPath, [start, goal, "--thread", "T1", "--t3", t3], { env: { ...process.env, T3CODE_HOME: home, HOME: user, USERPROFILE: user }, stdio: "pipe" });
    assert.equal(JSON.parse(readFileSync(settings, "utf8")).projectSettingsOverrides.P1.defaultRuntimeMode, "auto");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
