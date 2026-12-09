#!/usr/bin/env node
// Usage: node factory/runs.mjs [--out <file>] [--limit <n>] [--t3 <t3 binary>]
// Prints one Markdown status page of the Factory's runs (F-304). With --out it writes the page there instead.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { resolveT3 } from "./lib/cli.mjs";
import { formatRunsReport } from "./lib/runs.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => {
  const i = argv.indexOf(k);
  if (i < 0) return d;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith("--")) { console.error(`${k} needs a value`); process.exit(2); }
  return v;
};
const t3 = resolveT3(opt("--t3", "t3"));
const limit = String(Math.min(500, Math.max(1, Number(opt("--limit", "100")) || 100)));
// Only stdout is JSON: `t3 workflow list` writes its paging note to stderr.
const cli = (args) => new Promise((res, rej) => execFile(/\.m?js$/.test(t3) ? process.execPath : t3, /\.m?js$/.test(t3) ? [t3, ...args] : args, { maxBuffer: 32 * 1024 * 1024 }, (e, o, s) => (e ? rej(new Error(String(s || e.message))) : res(String(o)))));
const json = async (args) => JSON.parse((await cli(args)) || "[]");

try {
  const [runs, skipped, questions] = await Promise.all([
    json(["workflow", "list", "--json", "--limit", limit]),
    json(["workflow", "list", "--status", "skipped", "--json", "--limit", "50"]),
    json(["workflow", "questions", "--json"]),
  ]);
  const page = formatRunsReport({ runs, skipped, questions, nowIso: new Date().toISOString() });
  const out = opt("--out", "");
  if (out) { mkdirSync(dirname(resolve(out)), { recursive: true }); writeFileSync(resolve(out), page + "\n"); console.log(resolve(out)); }
  else console.log(page);
} catch (e) { console.error(e.message); process.exit(1); }
