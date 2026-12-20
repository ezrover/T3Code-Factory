// F-202.S3: rejecting at gate-accept sends the run back to building with the owner's reason and keeps earlier branches.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
const waitFor = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(2000); } return false; };
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc });
const out = []; const note = (id, ok, d) => out.push({ id, ok, d: String(d).slice(0, 300) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  const agents = join(h.root, "agents"); mkdirSync(agents); writeFileSync(join(agents, "CLAUDE.md"), "r");
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ harness: { agentsRepoPath: agents }, verification: { swarmLanes: 2, maxRounds: 1 } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const originalBase = git(proj, "rev-parse", "main").stdout.trim();
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  const sp = join(h.base, "userdata", "settings.json"); const cur = JSON.parse(readFileSync(sp, "utf8"));
  cur.projectSettingsOverrides = { [pid]: { defaultRuntimeMode: "auto-accept-edits" } }; writeFileSync(sp, JSON.stringify(cur));
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const payload = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "r1", goal: "Restart", criteria: ["c"], baseBranch: "main", packages: [{ id: "pkg-1", title: "P1", message: "m" }], provider: "devReplay", model: "showcase" });
  const run = (h.cli("workflow", "start", "factory", "--input", payload, "--key", "r1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  await sleep(3000);
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run, "--wait", "gate-plan");
  await waitFor(() => /factory\.accept/.test(h.cli("workflow", "questions", "--kind", "factory.accept").stdout), 90000);
  const rej = h.cli("workflow", "signal", '{"choice":"Reject","reason":"add a null check"}', "--run", run, "--wait", "gate-accept");
  note("F-202.S3 accept reject is delivered", rej.status === 0, rej.stdout + rej.stderr);
  await waitFor(() => /gate-accept-c2/.test(h.cli("workflow", "questions", "--kind", "factory.accept").stdout), 90000);
  const th = JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).map((t) => t.title);
  note("F-202.S3 the run returned to building: a second-cycle author thread exists, the first one and the goal branch were kept", th.some((t) => /\[factory:r1:pkg-1:c2r1\]/.test(t)) && th.some((t) => /\[factory:r1:pkg-1:1\]/.test(t)) && git(proj, "rev-parse", "factory/r1/main").status === 0 && !/factory\/r1\/pkg-/.test(git(proj, "branch", "--list").stdout), JSON.stringify(th));
  note("the owner's reason reached the second-cycle author", /add a null check/.test(h.cliIn(proj, "thread", "show", JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).find((t) => /\[factory:r1:pkg-1:c2r1\]/.test(t.title)).threadId).stdout), "");
  const acc = h.cli("workflow", "signal", '{"choice":"Accept"}', "--run", run, "--wait", "gate-accept-c2");
  const stopped = await waitFor(() => /^[0-9a-f]{32}\s+stopped/.test(h.cli("workflow", "show", run).stdout), 30000);
  const result = h.cli("workflow", "show", run).stdout;
  note("F-708 accepting inconclusive work in cycle 2 reports an incomplete result", acc.status === 0 && stopped && originalBase && git(proj, "rev-parse", "main").stdout.trim() === originalBase && /Accepted but incomplete/.test(result) && /AC-1=inconclusive/.test(result), result);
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
