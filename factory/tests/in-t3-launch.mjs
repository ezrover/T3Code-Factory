// F-204: a launch that leaves no thread pauses at a question and is never retried by itself.
import { mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const bin = mkdtempSync(join(tmpdir(), "fac-bin-")); const ghLog = join(bin, "gh.log");
writeFileSync(join(bin, "gh"), `#!/bin/sh\necho "$@" >> ${ghLog}\ncase "$2" in list) echo '[]';; create) echo 'https://forge.invalid/pr/1';; esac\n`); chmodSync(join(bin, "gh"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc, scripted: true });
const out = []; const note = (id, ok, d) => out.push({ id, ok: !!ok, d: String(d).slice(0, 500) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
const waitFor = async (fn, ms = 90000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(2000); } return false; };
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  git(proj, "init", "-q", "-b", "main"); const agents = join(h.root, "agents"); mkdirSync(agents); writeFileSync(join(agents, "CLAUDE.md"), "rules");
  const bare = join(h.root, "remote.git"); mkdirSync(bare); git(bare, "init", "-q", "--bare");
  writeFileSync(join(proj, ".factory.json"), JSON.stringify({ harness: { agentsRepoPath: agents }, verification: { swarmLanes: 2, maxRounds: 1 } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i"); git(proj, "remote", "add", "origin", bare);
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  const sp = join(h.base, "userdata", "settings.json"); const cur = JSON.parse(readFileSync(sp, "utf8"));
  cur.projectSettingsOverrides = { [pid]: { defaultRuntimeMode: "auto-accept-edits" } }; writeFileSync(sp, JSON.stringify(cur));
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const input = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "lg1", goal: "Bad provider", criteria: ["c"], baseBranch: "main",
    packages: [{ id: "pkg-1", title: "One", message: "write-file:one.txt" }], provider: "no-such-provider", model: "showcase" });
  const run = (h.cli("workflow", "start", "factory", "--input", input, "--key", "lg1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  const q = (kind) => h.cli("workflow", "questions", "--kind", kind).stdout;
  const show = () => h.cli("workflow", "show", run).stdout;
  const threads = () => h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout;
  await waitFor(() => /factory\.plan/.test(q("factory.plan")));
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run, "--wait", "gate-plan");
  note("an unclear launch raises a question", await waitFor(() => /factory\.launch/.test(q("factory.launch"))), q("factory.launch") + show());
  await sleep(15000);
  note("nothing is retried while the question is open", !/try2/.test(show()) && !/factory:lg1:/.test(threads()), show());
  let wait = "gate-launch-launch-pkg-1-r1";
  for (let n = 2; n <= 4; n++) {
    h.cli("workflow", "signal", '{"choice":"Retry"}', "--run", run, "--wait", wait);
    wait = `gate-launch-launch-pkg-1-r1-try${n}`;
    await waitFor(() => show().includes(wait));
  }
  note("every Retry is carried out, past the third", show().includes("launch-pkg-1-r1-try4") && !/factory:lg1:/.test(threads()), show());
  h.cli("workflow", "signal", '{"choice":"Stop","reason":"wrong provider"}', "--run", run, "--wait", wait);
  note("Stop ends the run with no thread started", await waitFor(() => /launch left unresolved/.test(show())) && !/factory:lg1:/.test(threads()), show());
  // S-A13: cancel while a launch is in flight. Record what survives and whether the title token finds it.
  const input2 = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "rc1", goal: "Race", criteria: ["c"], baseBranch: "main",
    packages: [{ id: "pkg-1", title: "One", message: "write-file:one.txt" }], provider: "devReplay", model: "showcase" });
  const run2 = (h.cli("workflow", "start", "factory", "--input", input2, "--key", "rc1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  await waitFor(() => /factory\.plan/.test(q("factory.plan")));
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run2, "--wait", "gate-plan");
  h.cli("workflow", "cancel", run2, "--reason", "race");
  const at = h.cli("workflow", "show", run2).stdout;
  await sleep(30000);
  const rows = JSON.parse(threads() || "[]").filter((t) => String(t.title).includes("[factory:rc1:"));
  note("S-A13 after cancel at launch: at most one author thread, found by its title token, and no verifier starts", rows.length <= 1 && !rows.some((t) => /-ver-/.test(t.title)), JSON.stringify(rows.map((t) => [t.title, t.status])) + " | " + at);
  const active = h.cli("workflow", "store", "list", "factory/active").stdout;
  note("a stopped and a cancelled goal both release their file scope", !/lg1|rc1/.test(active) && !/onEnd/.test(h.cli("workflow", "show", run2).stdout.split(String.fromCharCode(10)).filter((l) => /failed/.test(l)).join()), active + h.cli("workflow", "show", run2).stdout);
  const scoped = (id) => JSON.stringify({ projectPath: proj, projectId: pid, goalId: id, goal: "Scoped", criteria: ["c"], baseBranch: "main", fileScope: ["src/"],
    packages: [{ id: "pkg-1", title: "One", message: "m" }], provider: "devReplay", model: "showcase" });
  const first = (h.cli("workflow", "start", "factory", "--input", scoped("ov1"), "--key", "ov1").stdout.match(/^[0-9a-f]{32}/m) || [])[0]; await sleep(6000);
  const second = (h.cli("workflow", "start", "factory", "--input", scoped("ov2"), "--key", "ov2").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  note("a second goal in a project with an active goal is refused (one branch, one checkout)", await waitFor(() => /another goal is active in this project/.test(h.cli("workflow", "show", second).stdout), 30000), h.cli("workflow", "show", second).stdout);
  note("the refusal leaves the first goal registered", /ov1/.test(h.cli("workflow", "store", "list", "factory/active").stdout), h.cli("workflow", "store", "list", "factory/active").stdout);
  h.cli("workflow", "cancel", first, "--reason", "next case");
  await waitFor(() => !/ov1/.test(h.cli("workflow", "store", "list", "factory/active").stdout), 30000);
  // Earlier cancelled goals keep their unmerged branches, which blocks any new Factory branch until the owner removes them.
  git(proj, "checkout", "-q", "-f", "main");
  for (const b of git(proj, "branch", "--list", "factory/*", "--format=%(refname:short)").stdout.split(/\r?\n/).filter(Boolean)) git(proj, "branch", "-D", b);
  const bf = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "bf1", goal: "Blocked", criteria: ["must-fail", "second"], baseBranch: "main",
    packages: [{ id: "pkg-1", title: "One", message: "write-file:b1.txt", criterion: "AC-1", fileScope: ["b1.txt"] }, { id: "pkg-2", title: "Two", message: "write-file:b2.txt", criterion: "AC-2", dependencies: ["pkg-1"], fileScope: ["b2.txt"] }], provider: "devReplay", model: "showcase" });
  const br = (h.cli("workflow", "start", "factory", "--input", bf, "--key", "bf1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  const shows = (id) => h.cli("workflow", "show", id).stdout;
  await waitFor(() => shows(br).includes("gate-plan"));
  const dup = (h.cli("workflow", "start", "factory", "--input", bf, "--key", "bf1-again").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  note("a second run with an active goal id is refused", await waitFor(() => /already active/.test(shows(dup)), 30000), shows(dup));
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", br, "--wait", "gate-plan");
  note("a failed dependency blocks its dependent and the accept question still opens", await waitFor(() => /merged 0\/2/.test(q("factory.accept")), 150000) && !/factory:bf1:pkg-2/.test(threads()), q("factory.accept") + shows(br));
  const wd = h.cli("workflow", "withdraw", "--run", br, "--wait", "gate-accept");
  const decision = join(proj, "factory", "bf1", "decision-accept-R1.json");
  note("a withdrawn acceptance question is recorded as Withdrawn, never as a rejection", await waitFor(() => existsSync(decision), 30000) && /Withdrawn/.test(readFileSync(decision, "utf8")) && !/Reject/.test(readFileSync(decision, "utf8")), wd.stdout + wd.stderr + shows(br));
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
