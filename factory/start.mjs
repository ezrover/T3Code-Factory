#!/usr/bin/env node
// Start a goal so its agents use the same provider, model and access level as the thread that starts it.
// Usage: node factory/start.mjs <input.json> --thread <thread id> [--t3 <binary>] [--base-dir <T3 home>]
// It sets the project's agent mode in T3 Code's settings.json, which is the only way the CLI chooses a mode.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { t3Home } from "./lib/quota.mjs";
import { checkGoal } from "./lib/pipeline.mjs";
import { uncommittedSettingsWarning } from "./lib/git.mjs";
import { inheritFrom, modelOptionsOf, withProjectMode, storedThread } from "./lib/inherit.mjs";
import { resolveT3, options, reportFailure } from "./lib/cli.mjs";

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
  const cli = (args, cwd) => {
    const all = [...args, ...(base ? ["--base-dir", base] : [])];
    return /\.m?js$/.test(t3) ? execFileSync(process.execPath, [t3, ...all], { encoding: "utf8", cwd }) : execFileSync(t3, all, { encoding: "utf8", cwd });
  };
  const warn = uncommittedSettingsWarning(input.projectPath);
  if (warn) console.warn(`Warning: ${warn}`);
  const rows = JSON.parse(cli(["thread", "list", "--project", ".", "--json"], input.projectPath));
  const home = base ?? t3Home();
  // The starting thread may belong to another project.
  if (!rows.some((r) => r.threadId === thread)) { const other = await storedThread(join(home, "userdata", "statev2.sqlite"), thread); if (other) rows.push(other); }
  const payload = { ...input, parentThread: thread, parentTitle: rows.find((r) => r.threadId === thread)?.title, ...inheritFrom(rows, thread), modelOptions: await modelOptionsOf(join(home, "userdata", "statev2.sqlite"), thread) };
  const settings = join(home, "userdata", "settings.json");
  const temp = `${settings}.factory-${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(withProjectMode(JSON.parse(readFileSync(settings, "utf8")), input.projectId, payload.runtimeMode), null, 2), { flag: "wx", mode: 0o600 });
  renameSync(temp, settings);
  console.log(`Agents will use ${payload.provider}/${payload.model} at ${payload.runtimeMode}, ${payload.modelOptions.join(", ") || "no model options"}.`);
  console.log(`Run log: <records folder>/${payload.goalId}/run-<run id>.log in ${input.projectPath}`);
  console.log(cli(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId], input.projectPath).trim());
} catch (error) { reportFailure(error); }
