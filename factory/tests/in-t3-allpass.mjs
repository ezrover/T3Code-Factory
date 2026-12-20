// The all-pass path in a real T3 server: scripted author and verifiers, dependency base, merge, accept, push, draft PR (fake gh).
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, chmodSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const bin = mkdtempSync(join(tmpdir(), "fac-bin-")); const ghLog = join(bin, "gh.log");
writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs"), args = process.argv.slice(2);
const log = ${JSON.stringify(ghLog)}, state = log + ".json";
fs.appendFileSync(log, args.join(" ") + "\\n");
if (args[1] === "list") console.log(fs.existsSync(state) ? fs.readFileSync(state, "utf8") : "[]");
if (args[1] === "create") {
  const get = (key) => args[args.indexOf(key) + 1];
  const headRefName = get("--head");
  const headRefOid = require("node:child_process").execFileSync("git", ["rev-parse", headRefName], {encoding:"utf8"}).trim();
  fs.writeFileSync(state, JSON.stringify([{url:"https://forge.invalid/pr/1", isDraft:true, body:get("--body"), headRefName, headRefOid, isCrossRepository:false, baseRefName:get("--base")}]));
  process.exit(1); // The service wrote the draft but its reply was lost.
}`); chmodSync(join(bin, "gh"), 0o755);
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
  const input = JSON.stringify({ projectPath: proj, projectId: pid, goalId: "ap1", goal: "Two files", criteria: ["one exists", "two exists", "three exists"], baseBranch: "main",
    packages: [{ id: "pkg-2", title: "Two", message: "write-file:two.txt", dependencies: ["pkg-1"], criterion: "AC-2", fileScope: ["two.txt"] }, { id: "pkg-1", title: "One", message: "write-file:one.txt", criterion: "AC-1", fileScope: ["one.txt"] }, { id: "pkg-3", title: "Three", message: "write-file:three.txt", checks: ["git status"], criterion: "AC-3", fileScope: ["three.txt"] }],
    provider: "devReplay", model: "showcase", remote: "origin", forge: "gh", reminderMinutes: 0.25 });
  const run = (h.cli("workflow", "start", "factory", "--input", input, "--key", "ap1").stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  const q = (kind) => h.cli("workflow", "questions", "--kind", kind).stdout;
  const show = () => h.cli("workflow", "show", run).stdout;
  await waitFor(() => /factory\.plan/.test(q("factory.plan")));
  note("F-805b, F-806 the plan gate carries the long-run warnings", /awake/.test(q("factory.plan")), q("factory.plan"));
  note("F-804 an unanswered gate is asked once more as a reminder", await waitFor(() => /Reminder: Approve plan/.test(q("factory.plan")), 60000), q("factory.plan"));
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", run, "--wait", "gate-plan-reminder");
  note("accept gate reports all three packages merged", (await waitFor(() => /merged 3\/3/.test(q("factory.accept")), 180000)), q("factory.accept") + show());
  const at = (re) => { const t = JSON.parse(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout).find((x) => re.test(x.title)); return t ? Date.parse(t.createdAt) : NaN; };
  const branchList = () => git(proj, "branch", "--list", "--format=%(refname:short)").stdout.split(/\r?\n/).filter(Boolean).sort();
  note("single-branch mode creates only factory/ap1/main (no pkg or records branches)", JSON.stringify(branchList()) === JSON.stringify(["factory/ap1/main", "main"]) && at(/ap1:pkg-1:1\]/) < at(/ap1:pkg-2:1\]/), JSON.stringify(branchList()));
  const cand2 = existsSync(join(proj, "factory", "ap1", "pkg-2-r1-candidate.json")) ? JSON.parse(readFileSync(join(proj, "factory", "ap1", "pkg-2-r1-candidate.json"), "utf8")).record : {};
  note("dependent package started from its dependency's work", Boolean(cand2.baseCommit) && git(proj, "cat-file", "-e", `${cand2.baseCommit}:one.txt`).status === 0, JSON.stringify(cand2));
  note("goal branch holds all three files; main untouched before acceptance", git(proj, "cat-file", "-e", "factory/ap1/main:two.txt").status === 0 && git(proj, "cat-file", "-e", "factory/ap1/main:three.txt").status === 0 && git(proj, "cat-file", "-e", "main:one.txt").status !== 0, "");
  const rec = existsSync(join(proj, "factory", "ap1", "pkg-2-r1.json")) ? JSON.parse(readFileSync(join(proj, "factory", "ap1", "pkg-2-r1.json"), "utf8")).record : {};
  note("package record keeps its file scope and dependency", rec.fileScope?.[0] === "two.txt" && rec.dependencies?.[0] === "pkg-1", JSON.stringify(rec));
  h.cli("workflow", "signal", '{"choice":"Reject","reason":"add a heading"}', "--run", run, "--wait", /Reminder:/.test(q("factory.accept")) ? "gate-accept-reminder" : "gate-accept");
  const again = await waitFor(() => /gate-accept-c2/.test(show()) && /factory\.accept/.test(q("factory.accept")), 180000);
  const second = h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout;
  note("rejecting merged work sends every author back with the owner's reason", again && /ap1:pkg-1:c2r1/.test(second) && /ap1:pkg-3:c2r1/.test(second), show());
  h.cli("workflow", "signal", '{"choice":"Accept"}', "--run", run, "--wait", /Reminder:/.test(q("factory.accept")) ? "gate-accept-c2-reminder" : "gate-accept-c2");
  await waitFor(() => /factory\.push/.test(q("factory.push")));
  note("accepting merged the goal into main", await waitFor(() => git(proj, "cat-file", "-e", "main:two.txt").status === 0), git(proj, "log", "--oneline", "main").stdout);
  note("no worktree was ever made and only the single goal branch exists", git(proj, "worktree", "list").stdout.trim().split(/\r?\n/).length === 1 && JSON.stringify(branchList()) === JSON.stringify(["factory/ap1/main", "main"]), git(proj, "worktree", "list").stdout + " | " + JSON.stringify(branchList()));
  note("the merge happened in place: the project checkout is on main", git(proj, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim() === "main", git(proj, "status", "--short", "--branch").stdout);
  note("verifiers created no extra branches", !/-ver-/.test(git(proj, "branch", "--list").stdout), git(proj, "branch", "--list").stdout);
  note("nothing on the remote before push approval", git(bare, "for-each-ref").stdout.trim() === "" && !(existsSync(ghLog) && readFileSync(ghLog, "utf8").includes("pr ")), "");
  h.cli("workflow", "signal", '{"choice":"Push"}', "--run", run, "--wait", /Reminder:/.test(q("factory.push")) ? "gate-push-reminder" : "gate-push");
  note("release gate shows the draft PR url", await waitFor(() => /forge\.invalid/.test(q("factory.release"))), q("factory.release") + show());
  const refs = git(bare, "for-each-ref", "--format=%(refname)").stdout.trim();
  note("only the goal branch was pushed", refs === "refs/heads/factory/ap1/main", refs);
  const calls = existsSync(ghLog) ? readFileSync(ghLog, "utf8") : "";
  note("F-704 the draft is recovered after a lost reply without creating twice", (calls.match(/pr create/g) ?? []).length === 1 && /## Review guide[\s\S]*AC-1 one exists[\s\S]*AC-3 three exists/.test(calls) && /pr create.*--draft/s.test(calls) && !/pr (merge|ready)/.test(calls), calls);
  note("F-111 records are committed on the hidden records ref during the run", git(proj, "cat-file", "-e", "refs/factory/ap1/records:factory/ap1/pkg-3-r1-baseline.md").status === 0, show());
  h.cli("workflow", "signal", '{"choice":"Ship"}', "--run", run, "--wait", /Reminder:/.test(q("factory.release")) ? "gate-release-reminder" : "gate-release");
  const goalDir = join(proj, "factory", "ap1");
  note("F-706 the delivery report is written on disk", await waitFor(() => existsSync(join(goalDir, "delivery-report.json"))), show());
  const runLogged = () => (existsSync(goalDir) ? readdirSync(goalDir).find((f) => /^run-[^/]+\.log$/.test(f)) : null);
  const ended = await waitFor(() => { const f = runLogged(); return Boolean(f && /\[end\]/.test(readFileSync(join(goalDir, f), "utf8"))); });
  const logText = runLogged() ? readFileSync(join(goalDir, runLogged()), "utf8") : "";
  note("F-909 the run log tells the whole run", ended && ["[start]", "[gate-plan-answer]", "launch-pkg-1-r1-done", "[gate-release-answer]"].every((k) => logText.includes(k)), logText);
  note("F-407 the author's baseline is recorded", existsSync(join(goalDir, "pkg-3-r1-baseline.md")), show());
  note("F-111 cleanup keeps only the records ref and leaves no worktree", await waitFor(() => !/factory\/ap1\//.test(git(proj, "branch", "--list").stdout) && git(proj, "worktree", "list").stdout.trim().split(/\r?\n/).length === 1 && git(proj, "for-each-ref", "--format=%(refname)", "refs/factory/ap1/").stdout.trim() === "refs/factory/ap1/records"), git(proj, "branch", "--list").stdout);
  note("F-111 delivery report survives cleanup", git(proj, "cat-file", "-e", "refs/factory/ap1/records:factory/ap1/delivery-report.json").status === 0, show());
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
