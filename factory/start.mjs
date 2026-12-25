#!/usr/bin/env node
// Start a goal so its agents use the same provider, model and access level as the thread that starts it.
// Usage: node factory/start.mjs <input.json> --thread <thread id> [--t3 <binary>] [--base-dir <T3 home>]
// It sets the project's agent mode in T3 Code's settings.json, which is the only way the CLI chooses a mode.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { workflowsOffMessage } from "./install.mjs";
import { checkGoal } from "./lib/pipeline.mjs";
import { uncommittedSettingsWarning } from "./lib/git.mjs";
import { inheritFrom, modelOptionsOf, setProjectMode, storedThread } from "./lib/inherit.mjs";
import { databasePath, options, reportFailure, resolveT3, settingsPath, t3Command, t3Home } from "./lib/cli.mjs";

try {
  const [file, ...rest] = process.argv.slice(2);
  const opt = options(rest, ["t3", "base-dir", "thread"], ["check"]);
  const thread = opt("--thread");
  if (!file || (!thread && !opt("--check"))) { console.error("usage: node factory/start.mjs <input.json> --check | --thread <thread id> [--t3 <binary>] [--base-dir <dir>]"); process.exit(2); }
  const input = JSON.parse(readFileSync(file, "utf8"));
  const coverage = checkGoal(input);
  if (opt("--check")) {
    console.log(`Checked ${input.goalId} offline. No settings changed and no workflow started.`);
    if (!coverage.size) console.log("Planners will assign packages when the goal starts.");
    for (const [id, criterion] of coverage) console.log(`${id} -> ${criterion}`);
    process.exit(0);
  }
  const t3 = resolveT3(opt("--t3", "t3"));
  const base = opt("--base-dir");
  const home = base ?? t3Home();
  const off = workflowsOffMessage(join(home, "workflows"));
  if (off) throw new Error(off);
  const cli = (args, cwd) => execFileSync(...t3Command(t3, args, base), { encoding: "utf8", cwd });
  const warn = uncommittedSettingsWarning(input.projectPath);
  if (warn) console.warn(`Warning: ${warn}`);
  const rows = JSON.parse(cli(["thread", "list", "--project", ".", "--json"], input.projectPath));
  // The starting thread may belong to another project.
  if (!rows.some((r) => r.threadId === thread)) { const other = await storedThread(databasePath(home), thread); if (other) rows.push(other); }
  const payload = { ...input, parentThread: thread, parentTitle: rows.find((r) => r.threadId === thread)?.title, ...inheritFrom(rows, thread), modelOptions: await modelOptionsOf(databasePath(home), thread) };
  setProjectMode(settingsPath(home), input.projectId, payload.runtimeMode);
  console.log(`Agents will use ${payload.provider}/${payload.model} at ${payload.runtimeMode}, ${payload.modelOptions.join(", ") || "no model options"}.`);
  console.log(`Run log: <records folder>/${payload.goalId}/run-<run id>.log in ${input.projectPath}`);
  console.log(cli(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId], input.projectPath).trim());
} catch (error) { reportFailure(error); }
