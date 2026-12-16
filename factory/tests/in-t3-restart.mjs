// F-207.S1 / F-206: kill the server mid-run (at a gate and after a launch), restart, and confirm no duplicate agent; cancel keeps branches.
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
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ harness: { agentsRepoPath: agents }, verification: { swarmLanes: 2 } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  const sp = join(h.base, "userdata", "settings.json"); const cur = JSON.parse(readFileSync(sp, "utf8"));
  cur.projectSettingsOverrides = { [pid]: { defaultRuntimeMode: "auto-accept-edits" } }; writeFileSync(sp, JSON.stringify(cur));
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const payload = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "r1", goal: "Restart", criteria: ["c"], baseBranch: "main", packages: [{ id: "pkg-1", title: "P1", message: "m" }], provider: "devReplay", model: "showcase" });
  const run = (h.cli("workflow", "start", "factory", "--input", payload, "--key", "r1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  await sleep(3000);
  await h.restart(); await sleep(4000);
  note("run survives a hard kill at the plan gate and still waits", /gate-plan/.test(h.cli("workflow", "list").stdout), h.cli("workflow", "list").stdout);
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run, "--wait", "gate-plan"); await sleep(12000);
  await h.restart(); await sleep(6000);
  const threads = JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).filter((t) => /\[factory:r1:pkg-1:1\]/.test(t.title));
  note("F-207.S1 after the second hard kill there is exactly one author thread for the package", threads.length === 1, JSON.stringify(threads.map((t) => t.title)));
  await sleep(15000);
  const threads2 = JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).filter((t) => /\[factory:r1:pkg-1:1\]/.test(t.title));
  note("still one author thread after the run resumed", threads2.length === 1, threads2.length);
  const c = h.cli("workflow", "cancel", run, "--reason", "stop all"); await sleep(2500);
  note("F-206 cancel: run is cancelled and the single goal branch survives with no extra pkg branches", /cancel|stopped/i.test(h.cli("workflow", "show", run).stdout) && git(proj, "rev-parse", "factory/r1/main").status === 0 && !/factory\/r1\/pkg-/.test(git(proj, "branch", "--list").stdout), h.cli("workflow", "show", run).stdout);
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
