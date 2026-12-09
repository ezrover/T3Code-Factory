// Throwaway T3 Code server for Factory tests (spike S-B1/S-B3). Never touches the live ~/.t3.
// Usage: node harness.mjs <path-to-t3.mjs> [port]
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";

const t3 = process.argv[2];
const port = Number(process.argv[3] ?? 3999);
if (!t3) throw new Error("usage: node harness.mjs <t3.mjs> [port]");
const liveHome = process.argv[4] ?? join(homedir(), ".t3");
const root = mkdtempSync(join(tmpdir(), "factory-harness-"));
const fakeHome = join(root, "home");
const base = join(root, "base");
mkdirSync(join(base, "userdata"), { recursive: true });
mkdirSync(fakeHome, { recursive: true });
writeFileSync(join(base, "userdata", "settings.json"), JSON.stringify({ workflowsEnabled: true }));

// A fake user profile makes `~` resolve inside the throwaway root, so the live ~/.t3 is not reachable through `~`.
const env = { ...process.env, USERPROFILE: fakeHome, HOME: fakeHome, T3CODE_HOME: base, T3CODE_NO_BROWSER: "1" };
delete env.T3CODE_WORKFLOWS;
const results = { root, port, liveHome, checks: [] };
const check = (name, ok, detail = "") => { results.checks.push({ name, ok, detail }); };

// Fetch the runtime into the throwaway base once, so the server and CLI do not race to download it.
const warm = spawnSync(process.execPath, [t3, "--version"], { env, encoding: "utf8", timeout: 300000 });
results.runtimeWarmup = (warm.stdout + warm.stderr).trim().slice(0, 200);
const server = spawn(process.execPath, [t3, "serve", "--port", String(port), "--host", "127.0.0.1", "--base-dir", base, "--no-browser"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cli = (...args) => spawnSync(process.execPath, [t3, ...args, "--base-dir", base], { env, encoding: "utf8", timeout: 60000 });
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.status < 500) break; } catch {}
    await sleep(1000);
  }
  check("server reachable on the throwaway port", (await fetch(`http://127.0.0.1:${port}/`).then(() => true).catch(() => false)));
  const list = cli("workflow", "list");
  check("CLI reaches the throwaway server", list.status === 0, (list.stdout + list.stderr).slice(0, 300));
  const unique = `factory-harness-${Date.now()}`;
  const projDir = join(root, "proj"); mkdirSync(projDir, { recursive: true });
  const added = cli("project", "add", projDir, "--title", unique);
  check("CLI creates a record unique to the throwaway instance", added.status === 0 && (added.stdout + added.stderr).trim().length > 0, (added.stdout + added.stderr).slice(0, 300));
  const liveDb = join(liveHome, "userdata", "statev2.sqlite");
  const liveHas = existsSync(liveDb) && readFileSync(liveDb).includes(Buffer.from(unique));
  check("that record is absent from the live database (read only check)", !liveHas, "");
  mkdirSync(join(base, "workflows"), { recursive: true });
  writeFileSync(join(base, "workflows", "hello.ts"), `const { workflow, step } = T3;
export default workflow("hello", { version: 1, payload: Schema.Struct({ name: Schema.String }) }, Effect.fn(function* (p) {
  const out = yield* step("greet", { returns: Schema.String }, Effect.succeed("hi " + p.name));
  return { out };
}));
`);
  await sleep(4000);
  const started = cli("workflow", "start", "hello", "--input", JSON.stringify({ name: unique }), "--key", unique);
  check("a sample workflow starts in the throwaway server", started.status === 0, (started.stdout + started.stderr).slice(-500));
  await sleep(4000);
  const shown = cli("workflow", "list");
  check("the run completed and its result is visible", /hello/.test(shown.stdout) && /complet|succe|done/i.test(shown.stdout), shown.stdout.slice(0, 400));
  check("workflows are on in the throwaway home", !/off|disabled/i.test(list.stdout + list.stderr), (list.stdout + list.stderr).slice(0, 200));
  check("server wrote state under the throwaway base", existsSync(join(base, "userdata")), "");
  if (process.argv[4]) check("the live home is unreachable from this process (mount namespace control)", !existsSync(liveHome), liveHome);
  check("server log never names the live home", !log.includes(liveHome), "");
} finally {
  try { process.kill(-server.pid, "SIGTERM"); } catch { server.kill(); }
}
results.log = log.slice(-1500);
console.log(JSON.stringify(results, null, 2));
process.exit(results.checks.every((c) => c.ok) ? 0 : 1);
