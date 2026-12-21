#!/usr/bin/env node
// Manage projects watched by the hourly active-thread monitor (factory-monitor.ts).
// Usage:
//   node factory/monitor.mjs add <config.json> [--apply-mode] [--t3 <bin>] [--base-dir <dir>]
//   node factory/monitor.mjs list [--t3 <bin>] [--base-dir <dir>]
//   node factory/monitor.mjs remove <name> [--t3 <bin>] [--base-dir <dir>]
//   node factory/monitor.mjs enable|disable <name> [--t3 <bin>] [--base-dir <dir>]
//   node factory/monitor.mjs run-now [--t3 <bin>] [--base-dir <dir>]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { withProjectMode } from "./lib/inherit.mjs";
import { formatInterval, monitorRuntimeNotice, parseMonitorConfig, parseMonitorList } from "./lib/monitor.mjs";
import { resolveT3, t3Command, options, reportFailure } from "./lib/cli.mjs";

try {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  const tail = cmd === "list" || cmd === "run-now" ? [arg, ...rest].filter(Boolean) : rest;
  const opt = options(tail, ["t3", "base-dir"], ["apply-mode"]);
  const applyMode = tail.includes("--apply-mode");
  const t3 = resolveT3(opt("--t3", "t3"));
  const base = opt("--base-dir");
  const t3Home = base ?? process.env.T3CODE_HOME ?? join(homedir(), ".t3");
  const settingsFile = join(t3Home, "userdata", "settings.json");
  const cli = (...args) => execFileSync(...t3Command(t3, args, base), { encoding: "utf8" });

  function loadMonitors() {
    const entries = JSON.parse(cli("workflow", "store", "list", "factory/monitors", "--json"));
    const hit = entries.find((e) => e.key === "factory/monitors");
    if (!hit || hit.value === undefined) return [];
    const parsed = typeof hit.value === "string" ? JSON.parse(hit.value) : hit.value;
    return parseMonitorList(typeof parsed === "string" ? JSON.parse(parsed) : parsed);
  }

  function saveMonitors(list) {
    const valid = parseMonitorList(list);
    cli("workflow", "store", "set", "factory/monitors", JSON.stringify(JSON.stringify(valid)));
    return valid;
  }

  if (cmd === "add") {
    if (!arg) throw new Error("usage: node factory/monitor.mjs add <config.json> [--apply-mode]");
    const entry = parseMonitorConfig(JSON.parse(readFileSync(arg, "utf8")));
    if (entry.intervalMinutes < 60) throw new Error(`monitor ${entry.name}: the monitor ticks once an hour, so the interval must be at least 60 minutes`);
    const cur = loadMonitors().filter((m) => m.name !== entry.name);
    if (applyMode) {
      if (!entry.runtimeMode) throw new Error("--apply-mode requires runtimeMode in the monitor config");
      if (!existsSync(settingsFile)) throw new Error(`T3 settings file not found at ${settingsFile}`);
      const t3Settings = JSON.parse(readFileSync(settingsFile, "utf8"));
      const temp = `${settingsFile}.factory-${process.pid}.tmp`;
      writeFileSync(temp, JSON.stringify(withProjectMode(t3Settings, entry.projectId, entry.runtimeMode), null, 2) + "\n", { flag: "wx" });
      renameSync(temp, settingsFile);
    }

    cur.push(entry);
    try { saveMonitors(cur); }
    catch (error) {
      if (!applyMode) throw error;
      throw new Error("The project permission mode changed, but monitor registration is unconfirmed. Check T3 settings and run monitor.mjs list before retrying.");
    }
    const opts = entry.modelOptions.length ? ` [${entry.modelOptions.join(", ")}]` : "";
    const modeLabel = entry.runtimeMode || "project-default";
    console.log(`Configured monitor "${entry.name}" (every ${formatInterval(entry.intervalMinutes)}, ${entry.mode}, ${entry.enabled ? "enabled" : "disabled"}, ${entry.provider}/${entry.model}${opts}, mode=${modeLabel}) for ${entry.projectPath}`);
    if (applyMode) {
      console.log(`Updated T3 defaultRuntimeMode for project ${entry.projectId} to ${entry.runtimeMode} in ${settingsFile}`);
    } else {
      const notice = monitorRuntimeNotice(settingsFile, entry);
      if (notice) console.warn(`Warning: ${notice}`);
    }
  } else if (cmd === "list") {
    const list = loadMonitors();
    if (list.length === 0) { console.log("No monitors configured."); process.exit(0); }
    const states = JSON.parse(cli("workflow", "store", "list", "factory/monitor-state/", "--json"));
    const byName = new Map(states.map((s) => [s.key.replace("factory/monitor-state/", ""), typeof s.value === "string" ? JSON.parse(s.value) : s.value]));
    for (const m of list) {
      const st = byName.get(m.name);
      const last = st?.lastCheckedAt ? `${st.lastStatus ?? "ok"} @ ${new Date(st.lastCheckedAt).toISOString()}` : "never";
      const opts = m.modelOptions.length ? ` [${m.modelOptions.join(",")}]` : "";
      console.log(`${m.name}\t${m.enabled ? "enabled" : "disabled"}\t${m.mode}\t${m.runtimeMode || "default"}\t${m.provider}/${m.model}${opts}\tevery ${formatInterval(m.intervalMinutes)}\t${m.projectPath}\tlast: ${last}`);
    }
  } else if (cmd === "remove") {
    if (!arg) throw new Error("usage: node factory/monitor.mjs remove <name>");
    const cur = loadMonitors();
    const next = cur.filter((m) => m.name !== arg);
    if (next.length === cur.length) throw new Error(`no monitor named ${JSON.stringify(arg)}`);
    saveMonitors(next);
    console.log(`Removed monitor "${arg}".`);
  } else if (cmd === "enable" || cmd === "disable") {
    if (!arg) throw new Error(`usage: node factory/monitor.mjs ${cmd} <name>`);
    const cur = loadMonitors();
    const hit = cur.find((m) => m.name === arg);
    if (!hit) throw new Error(`no monitor named ${JSON.stringify(arg)}`);
    hit.enabled = cmd === "enable";
    saveMonitors(cur);
    console.log(`${cmd === "enable" ? "Enabled" : "Disabled"} monitor "${arg}".`);
  } else if (cmd === "run-now") {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    cli("workflow", "store", "set", "factory/monitor-force", JSON.stringify(JSON.stringify({ at: nowMs })));
    const out = cli("workflow", "start", "factory-monitor", "--input", JSON.stringify({ scheduledAt: now }), "--key", `monitor-${nowMs}`).trim();
    console.log(out);
  } else {
    console.error("usage: node factory/monitor.mjs add <config.json> [--apply-mode] | list | remove <name> | enable <name> | disable <name> | run-now [--t3 <bin>] [--base-dir <dir>]");
    process.exit(2);
  }
} catch (error) { reportFailure(error); }
