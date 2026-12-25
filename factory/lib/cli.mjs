// How the Factory calls programs, above all the `t3` CLI, and reads its own command line.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { describeFailure, failure } from "./recovery.mjs";

export function parseList(raw, label) {
  if (!raw?.trim()) throw new Error(`T3 Code returned an empty ${label} response. Check the server and retry.`);
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error(`${label} did not return a list`);
  return rows;
}

/** The T3 Code home the server and CLI use, and its settings file. */
export const t3Home = (env = process.env) => env.T3CODE_HOME || join(homedir(), ".t3");
export const settingsPath = (home = t3Home()) => join(home, "userdata", "settings.json");
export const databasePath = (home = t3Home()) => join(home, "userdata", "statev2.sqlite");

/** Rows from T3's database, which the Factory only ever reads. */
export async function readRows(database, sql, ...params) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(database, { readOnly: true });
  try { return db.prepare(sql).all(...params); } finally { db.close(); }
}

/**
 * Run a program and return its stdout. The error carries its stderr, else its exit code (never its arguments, which can
 * hold a whole prompt), and `timedOut` when its outcome is unknown.
 */
export const execText = (file, args, { cwd, timeout = 60000 } = {}) => new Promise((resolve, reject) => {
  execFile(file, args, { cwd, timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (!err) return resolve(String(stdout));
    const timedOut = err.killed === true && err.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER";
    const why = timedOut ? `timed out after ${timeout / 1000} seconds` : String(stderr).trim() || (typeof err.code === "number" ? `${basename(file)} ended with exit code ${err.code}` : err.syscall ? `${err.syscall}: ${err.code}` : `${basename(file)} ended early (${err.code ?? err.signal})`);
    reject(Object.assign(new Error(why), { timedOut }));
  });
});

export function options(args, strings, flags = []) {
  const spec = Object.fromEntries([...strings.map((k) => [k, { type: "string" }]), ...flags.map((k) => [k, { type: "boolean" }])]);
  const { values, tokens } = parseArgs({ args, options: spec, tokens: true });
  const seen = new Set();
  for (const { name, value } of tokens) {
    if (seen.has(name)) throw new Error(`Pass --${name} only once.`);
    if (value !== undefined && !value.trim()) throw new Error(`--${name} requires a value`);
    seen.add(name);
  }
  return (key, fallback) => values[key.slice(2)] ?? fallback;
}

export function reportFailure(error) {
  const message = error.stderr?.toString().trim() || (error.cmd ? "The external command failed. Check the executable, server and account." : error.message ?? String(error));
  console.error(describeFailure(failure({ step: "Factory CLI", operation: error.operation ?? "command", message })));
  process.exitCode = 1;
}

/** On Windows `t3` is usually a .cmd shim, which execFile cannot start. Resolve it to the executable it wraps. */
export function resolveT3(name = "t3", { platform = process.platform, where = (n) => execFileSync("where", [n], { encoding: "utf8" }), read = (p) => readFileSync(p, "utf8") } = {}) {
  if (platform !== "win32" || (name !== "t3" && !/\.cmd$/i.test(name))) return name;
  const found = /\.cmd$/i.test(name) ? name : where(name).split(/\r?\n/).map((l) => l.trim()).find((l) => /\.(exe|cmd)$/i.test(l));
  if (!found) return name;
  if (/\.exe$/i.test(found)) return found;
  const exe = /"([^"%]+\.exe)"/i.exec(read(found));
  if (!exe) throw new Error(`cannot find the t3 executable inside ${found}; pass --t3 <path to t3.exe>`);
  return exe[1];
}

/** The program and arguments that run one `t3` command: a server script needs Node, and every command takes the T3 home. */
export function t3Command(t3, args, base) {
  const all = [...args, ...(base ? ["--base-dir", base] : [])];
  return /\.m?js$/.test(t3) ? [process.execPath, [t3, ...all]] : [t3, all];
}

/** How a workflow step calls the server's own CLI. In the desktop app the executable is Electron, which needs the server script first. */
export const selfCli = (args, proc = process) => [proc.execPath, proc.versions.electron ? [proc.argv[1], ...args] : args];

/** `t3` as a function of its arguments: the server's own CLI from a workflow step, or the owner's from a command. */
export const selfRunner = (cwd, timeout) => (args) => execText(...selfCli(args), { cwd, timeout });
export const t3Runner = (t3, base, cwd) => (args) => execText(...t3Command(t3, args, base), { cwd });
