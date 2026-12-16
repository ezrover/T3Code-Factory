// Phase 2 in a real T3 server with the Replay provider: gates, records, visible threads, stale refusal, restart-safe launch.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
const waitFor = async (check) => {
  const end = Date.now() + 30000;
  while (!check()) {
    if (Date.now() >= end) throw new Error("Timed out waiting for " + check);
    await sleep(500);
  }
};
const require_sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
import { startHarness, sleep } from "./lib.mjs";
import { install, setupProject } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc });
const out = []; const note = (id, ok, d) => out.push({ id, ok, d: String(d).slice(0, 360) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  git(proj, "init", "-q", "-b", "main"); const agents = join(h.root, "agents"); mkdirSync(agents, { recursive: true }); writeFileSync(join(agents, "AGENTS.md"), "rules");
  const bare = join(h.root, "remote.git"); mkdirSync(bare); git(bare, "init", "-q", "--bare");
  writeFileSync(join(proj, ".factory.json"), JSON.stringify({ agents: { permissionMode: "auto-accept-edits" }, verification: { swarmLanes: 2, maxRounds: 1 } })); writeFileSync(join(proj, "a.txt"), "1");
  setupProject({ project: proj, agentsRepo: agents, dir: join(h.base, "workflows") });
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const originalBase = git(proj, "rev-parse", "main").stdout.trim(); git(proj, "remote", "add", "origin", bare);
  const add = h.cli("project", "add", proj, "--title", "p"); const pid = (add.stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  setupProject({ project: proj, agentsRepo: agents, dir: join(h.base, "workflows"), projectId: pid });
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const payload = (g, extra = {}) => JSON.stringify({ projectPath: proj, projectId: pid, goalId: g, goal: "Add clamp", criteria: ["clamp works"], baseBranch: "main",
    packages: [{ id: "pkg-1", title: "Package 1", message: "add clamp" }], provider: "devReplay", model: "showcase", remote: "origin", ...extra });
  const start = (g, extra) => { const s = h.cli("workflow", "start", "factory", "--input", payload(g, extra), "--key", g); return (s.stdout.match(/^[0-9a-f]{32}/m) || [])[0]; };
  const show = (id) => h.cli("workflow", "show", id).stdout.replace(/\s+/g, " ");
  const qrun = () => (h.cli("workflow", "questions", "--kind", "factory.plan").stdout.match(/^[0-9a-f]{32}/m) || [])[0];

  // S1: approve plan, threads launched, accept gate reached
  const r1 = start("g1"); await sleep(3000);
  note("F-202.S1 plan gate waits and shows summary", /factory\.plan/.test(h.cli("workflow", "questions", "--kind", "factory.plan").stdout), h.cli("workflow", "questions", "--kind", "factory.plan").stdout);
  note("no agent before approval", !/pkg-1/.test(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout), "");
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", r1, "--wait", "gate-plan"); await sleep(25000);
  const lst = h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout;
  note("F-204.S1 visible thread with request-id token, not full-access", /\[factory:g1:pkg-1:1\]/.test(lst) && !/full-access/.test(lst), lst.slice(0, 200));
  for (let i = 0; i < 60 && !/factory\.accept/.test(h.cli("workflow", "questions", "--kind", "factory.accept").stdout); i++) await sleep(2000);
  note("accept gate reached", /factory\.accept/.test(h.cli("workflow", "questions", "--kind", "factory.accept").stdout), show(r1));
  note("records written", ["plan-R1.json", "baseline.json", "decision-plan-R1.json", "pkg-1-r1.json", "pkg-1-r1-candidate.json", "pkg-1-r1-evidence.json", "pkg-1-r1-verification-rerun-gates.json", "pkg-1-r1-verification-live-surface.json"].every((f) => existsSync(join(proj, "factory", "g1", f))), spawnSync("ls", [join(proj, "factory", "g1")], { encoding: "utf8" }).stdout);
  const aq = h.cli("workflow", "questions", "--kind", "factory.accept").stdout;
  note("F-406/F-405 Replay verifiers give no VERDICT line: inconclusive, so nothing merges", /merged 0\/1/.test(aq), aq);
  const vrec = JSON.parse(readFileSync(join(proj, "factory", "g1", "pkg-1-r1-verification-rerun-gates.json"), "utf8")).record;
  note("F-402 verification record: fresh verifier thread, outcome inconclusive, self-review noted", vrec.outcome === "inconclusive" && /self-review/.test(vrec.limitations[0]) && /candidate commit [0-9a-f]{40}/.test(vrec.limitations[1]), JSON.stringify(vrec).slice(0, 200));
  const author = JSON.parse(readFileSync(join(proj, "factory", "g1", "pkg-1-r1-candidate.json"), "utf8")).record.authorThread; const vrec2 = JSON.parse(readFileSync(join(proj, "factory", "g1", "pkg-1-r1-verification-live-surface.json"), "utf8")).record;
  note("F-401 both verifier threads differ from the author and from each other", vrec.verifierThread !== author && vrec2.verifierThread !== author && vrec.verifierThread !== vrec2.verifierThread, JSON.stringify([author, vrec.verifierThread, vrec2.verifierThread]));
  note("F-403 evidence hash matches", (() => { const m = JSON.parse(readFileSync(join(proj, "factory", "g1", "pkg-1-r1-evidence.json"), "utf8")).record.entries[0]; return require_sha(join(proj, "factory", "g1", m.path)) === m.sha256; })(), "");
  h.cli("workflow", "signal", '{"choice":"Accept"}', "--run", r1, "--wait", "gate-accept"); await sleep(3000);
  await waitFor(() => /Accepted but incomplete/.test(show(r1)));
  const report = JSON.parse(readFileSync(join(proj, "factory", "g1", "delivery-report.json"), "utf8")).record;
  const pq = h.cli("workflow", "questions", "--kind", "factory.push").stdout;
  note("F-705 F-708 accepting inconclusive work stops before push", !/factory\.push/.test(pq) && report.completion?.agree === false && originalBase && git(proj, "rev-parse", "main").stdout.trim() === originalBase && /stopped/.test(show(r1)) && git(bare, "for-each-ref").stdout.trim() === "", show(r1));

  // S2: reject plan starts no agent
  const r2 = start("g2"); await sleep(3000);
  const rej = h.cli("workflow", "signal", '{"choice":"Reject","reason":"no"}', "--run", r2, "--wait", "gate-plan"); await sleep(2500);
  const lst2 = h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout;
  note("F-202.S2 plan reject: signal delivered, run stopped, decision recorded, no agent", rej.status === 0 && /stopped/.test(show(r2)) && /Reject/.test(readFileSync(join(proj, "factory", "g2", "decision-plan-R1.json"), "utf8")) && !/factory:g2:/.test(lst2), show(r2));

  // F-203.S2: stale plan refused
  const history = JSON.parse(h.cli("workflow", "show", r2, "--json").stdout);
  note("F-304 stopped run exposes completed steps", history.run?.runId === r2 && history.steps.some(s => s.name === "record-plan-decision" && s.status === "completed"), r2);
  const r3 = start("g3"); await sleep(3000);
  writeFileSync(join(proj, "factory", "g3", "plan-R1.json"), readFileSync(join(proj, "factory", "g3", "plan-R1.json"), "utf8").replace("Add clamp", "Add something else"));
  h.cli("workflow", "signal", '{"choice":"Approve"}', "--run", r3, "--wait", "gate-plan"); await sleep(3500);
  note("F-203.S2 stale approval refused, no agent", /stale/.test(show(r3)) && !/factory:g3:/.test(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout), show(r3));

  // F-201.S1: empty goal refused
  const r4 = start("g4", { goal: "  " }); await sleep(3500);
  note("F-201.S1 empty goal refused, nothing started", /empty/.test(show(r4)) && !existsSync(join(proj, "factory", "g4")), show(r4));
  const uncovered = start("g5", { criteria: ["first", "second"] }); await waitFor(() => /missing criterion.*AC-2/.test(show(uncovered)));
  note("F-708 uncovered criteria stop the plan before a branch or worker exists", /missing criterion.*AC-2/.test(show(uncovered)) && git(proj, "rev-parse", "--verify", "--quiet", "factory/g5/main").status !== 0 && !/factory:g5:/.test(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout), show(uncovered));
  const next = start("g6"); await waitFor(() => qrun() === next);
  note("F-201 invalid inputs release the project for a valid plan", qrun() === next && !!next, show(next));
  h.cli("workflow", "cancel", next, "--reason", "check complete");
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
