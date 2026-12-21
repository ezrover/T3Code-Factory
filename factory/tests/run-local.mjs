#!/usr/bin/env node
// Runs the real-server suites on macOS against the installed desktop app's CLI, each on its own throwaway server.
// Usage: node factory/tests/run-local.mjs [suite ...] [--app <T3 Code.app>] [--jobs <n>]   (a suite is phase8, allpass, ...)
// Logs and scratch homes stay in .archive/.tmp/replay. Isolation is by a private HOME and T3 home, not by the mount namespace of run-isolated.sh.
import { spawn } from "node:child_process";
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const tests = fileURLToPath(new URL(".", import.meta.url)), factory = join(tests, "..");
const work = join(factory, "..", ".archive", ".tmp", "replay");
const { values, positionals } = parseArgs({ allowPositionals: true, options: { app: { type: "string", default: "/Applications/T3 Code (Nightly).app" }, jobs: { type: "string", default: "4" } } });
const all = readdirSync(tests).filter((f) => /^in-t3-.*\.mjs$/.test(f)).map((f) => f.slice(6, -4));
const suites = positionals.length ? positionals : all;
const unknown = suites.filter((s) => !all.includes(s));
if (unknown.length || !existsSync(values.app) || !(Number(values.jobs) >= 1)) {
  console.error(unknown.length ? `unknown suite ${unknown.join(", ")}; one of ${all.join(", ")}` : !existsSync(values.app) ? `no T3 Code app at ${values.app}; pass --app` : "--jobs must be at least 1");
  process.exit(2);
}

// The layout run-isolated.sh builds: the suites, the sources they install, and the skills.
function stage(suite) {
  const dir = join(work, suite);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "tmp"), { recursive: true });
  for (const f of readdirSync(tests).filter((x) => x.endsWith(".mjs"))) cpSync(join(tests, f), join(dir, f));
  for (const f of [...readdirSync(factory).filter((x) => /\.(mjs|ts)$/.test(x)), "lib"]) cpSync(join(factory, f), join(dir, "factory-src", f), { recursive: true });
  cpSync(join(factory, "skills"), join(dir, "factory", "skills"), { recursive: true });
  // The app takes PATH from the login shell, which would put the real `gh` before a suite's stand-in. This shell keeps PATH as given.
  writeFileSync(join(dir, "shell"), '#!/bin/sh\nfor last; do :; done\nexec /bin/sh -c "$last"\n', { mode: 0o755 });
  return dir;
}

let failed = 0;
async function run(suite) {
  const dir = stage(suite), log = join(work, `${suite}.log`), out = createWriteStream(log);
  const port = String(41800 + all.indexOf(suite));
  const env = { ...process.env, TMPDIR: join(dir, "tmp"), SHELL: join(dir, "shell"), FACTORY_TEST_ROOT: dir, FACTORY_TEST_APP: values.app };
  const code = await new Promise((done) => {
    const child = spawn(process.execPath, [`in-t3-${suite}.mjs`, "app-cli.mjs", port, join(tests, "vendor", "replay")], { cwd: dir, env });
    for (const s of [child.stdout, child.stderr]) s.pipe(out, { end: false });
    child.on("close", (c) => out.end(() => done(c ?? 1)));
  });
  const text = readFileSync(log, "utf8"), count = (ok) => text.split(`"ok": ${ok}`).length - 1;
  const good = code === 0 && count(true) > 0 && count(false) === 0;
  if (!good) failed++;
  console.log(`in-t3-${suite} exit=${code} pass=${count(true)} fail=${count(false)}${good ? "" : `  see ${log}`}`);
}
const queue = [...suites];
await Promise.all(Array.from({ length: Math.min(Number(values.jobs), queue.length) }, async () => { while (queue.length) await run(queue.shift()); }));
console.log("FINISHED");
process.exitCode = failed ? 1 : 0;
