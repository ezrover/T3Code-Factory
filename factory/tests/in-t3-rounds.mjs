// F-208.S4 / F-208.S5: bounded correction rounds and diminishing-returns stop in a real T3 server.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc });
const out = []; const note = (id, ok, d) => out.push({ id, ok, d: String(d).slice(0, 300) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  const agents = join(h.root, "agents"); mkdirSync(agents); writeFileSync(join(agents, "CLAUDE.md"), "r");
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ harness: { agentsRepoPath: agents }, verification: { swarmLanes: 2, maxRounds: 3 } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  const sp = join(h.base, "userdata", "settings.json"); const cur = JSON.parse(readFileSync(sp, "utf8"));
  cur.projectSettingsOverrides = { [pid]: { defaultRuntimeMode: "auto-accept-edits" } }; writeFileSync(sp, JSON.stringify(cur));
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const payload = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "r1", goal: "Restart", criteria: ["c"], baseBranch: "main", packages: [{ id: "pkg-1", title: "P1", message: "m" }], provider: "devReplay", model: "showcase" });
  const run = (h.cli("workflow", "start", "factory", "--input", payload, "--key", "r1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  await sleep(3000);
  note("plan gate waits", /gate-plan/.test(h.cli("workflow", "list").stdout), "");
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run, "--wait", "gate-plan");
  const accept = () => h.cli("workflow", "questions", "--kind", "factory.accept").stdout;
  for (const end = Date.now() + 240000; Date.now() < end && !/merged/.test(accept());) await sleep(2000);
  const th = JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).map((t) => t.title);
  note("F-208.S4 a correction round ran: author threads for attempt 1 and attempt 2", th.some((t) => /\[factory:r1:pkg-1:1\]/.test(t)) && th.some((t) => /\[factory:r1:pkg-1:2\]/.test(t)), JSON.stringify(th));
  const q = accept();
  note("F-208.S5 diminishing-returns stop reaches the accept gate with nothing merged", /merged 0\/1/.test(q) && /diminishing returns/.test(q), q);
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
