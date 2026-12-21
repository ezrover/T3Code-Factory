// The macOS desktop app's own T3 Code CLI, started the way the suites start t3.mjs. run-local.mjs sets both variables.
// It refuses any T3 home outside the test run, so the live ~/.t3 is never served or written.
import { spawn } from "node:child_process";
import { join, resolve, sep } from "node:path";

const { FACTORY_TEST_APP: app, FACTORY_TEST_ROOT: root, T3CODE_HOME: home } = process.env;
if (!app || !root || !home || !resolve(home).startsWith(resolve(root) + sep)) {
  console.error("app-cli.mjs runs only for a throwaway T3 home inside the test run; start it with run-local.mjs");
  process.exit(9);
}
const contents = join(app, "Contents");
const program = app.split(sep).at(-1).replace(/\.app$/, "");
const child = spawn(join(contents, "MacOS", program), [join(contents, "Resources", "app.asar", "apps", "server", "dist", "bin.mjs"), ...process.argv.slice(2)],
  { stdio: "inherit", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));
child.on("error", (error) => { console.error(error.message); process.exit(1); });
child.on("exit", (code) => process.exit(code ?? 1));
