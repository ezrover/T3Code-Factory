#!/usr/bin/env node
// Usage: node factory/runs.mjs [--out <file>] [--limit <n>] [--t3 <t3 binary>] [--base-dir <T3 home>]
// Prints one Markdown status page of the Factory's runs (F-304). With --out it writes the page there instead.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { formatRunsReport } from "./lib/runs.mjs";
import { cliOptions, parseList, resolveT3, t3Command, options, reportFailure } from "./lib/cli.mjs";

let operation = "command";
try {
  const argv = process.argv.slice(2);
  const opt = options(argv, ["t3", "limit", "out", "base-dir"]);
  const out = opt("--out", "");
  operation = "server";
  const t3 = resolveT3(opt("--t3", "t3"));
  const limit = String(Math.min(500, Math.max(1, Number(opt("--limit", "100")) || 100)));
  // Only stdout is JSON: `t3 workflow list` writes its paging note to stderr.
  const cli = (args) => new Promise((res, rej) => execFile(...t3Command(t3, args, opt("--base-dir")), cliOptions(), (e, o, s) => (e ? rej(new Error(String(s || e.message))) : res(String(o)))));
  const json = async (args) => parseList(await cli(args), args[1]);

  const [runs, skipped, questions] = await Promise.all([
    json(["workflow", "list", "--json", "--limit", limit]),
    json(["workflow", "list", "--status", "skipped", "--json", "--limit", "50"]),
    json(["workflow", "questions", "--json"]),
  ]);
  const pending = runs.filter((r) => /^factory(-|$)/.test(r.workflow) && ["paused", "stopped"].includes(r.status));
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (pending.length) {
      const r = pending.shift();
      try {
        const shown = JSON.parse(await cli(["workflow", "show", r.runId, "--json"]));
        if (shown.run?.runId !== r.runId || !Array.isArray(shown.steps)) throw new Error("Unexpected workflow details");
        r.steps = shown.steps;
      } catch { r.historyUnavailable = true; }
    }
  }));
  const page = formatRunsReport({ runs, skipped, questions, nowIso: new Date().toISOString() });
  operation = "output";
  if (out) { mkdirSync(dirname(resolve(out)), { recursive: true }); writeFileSync(resolve(out), page + "\n"); console.log(resolve(out)); }
  else console.log(page);
} catch (error) { reportFailure(Object.assign(error, { operation })); }
