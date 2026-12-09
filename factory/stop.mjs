#!/usr/bin/env node
// Usage: node factory/stop.mjs <goalId> --project <path> [--t3 <t3 binary>] [--folder <records folder>]
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { resolveT3 } from "./lib/cli.mjs";
import { reconcileStop } from "./lib/stop.mjs";
import { readSettingsFromDefaultBranch } from "./lib/git.mjs";

const [goal, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : d; };
const project = resolve(opt("--project", "."));
const t3 = resolveT3(opt("--t3", "t3"));
if (!goal) { console.error("usage: node factory/stop.mjs <goalId> --project <path> [--t3 <binary>] [--folder <records folder; default: factoryFolder from .factory.json>]"); process.exit(2); }
const runCli = (args) => new Promise((res, rej) => execFile(/\.m?js$/.test(t3) ? process.execPath : t3, /\.m?js$/.test(t3) ? [t3, ...args] : args, { cwd: project, maxBuffer: 16 * 1024 * 1024 }, (e, o, s) => (e ? rej(new Error(String(s || e.message))) : res(String(o)))));
try { const r = await reconcileStop({ runCli, goal, goalDir: join(project, opt("--folder", readSettingsFromDefaultBranch(project).factoryFolder), goal) }); console.log(r.message); if (r.stopped.length) console.log(`Marked stopped: ${r.stopped.join(", ")}`); }
catch (e) { console.error(e.message); process.exit(1); }
