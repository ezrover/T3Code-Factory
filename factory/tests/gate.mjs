// The check a Factory self-improvement must pass before it is merged: unit tests, then the real-server suites
// where they can run (Windows with WSL). Run from the checkout under test.
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const tests = dirname(fileURLToPath(import.meta.url));
const run = (command, args) => { const r = spawnSync(command, args, { cwd: resolve(tests, "..", ".."), stdio: "inherit" }); if (r.status !== 0) process.exit(r.status ?? 1); };

run(process.execPath, ["--test", "factory/tests/unit/*.test.mjs"]);
if (process.platform !== "win32") console.log("server suites need Windows with WSL; only the unit tests ran");
else {
  // Git's own sh: the server's PATH need not carry it.
  const sh = join(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "..", "..", "..", "bin", "sh.exe");
  run(sh, ["-l", "factory/tests/run-all.sh"]);
}
