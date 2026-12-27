// F-913: the project monitor holds its audit while a goal is active, loses no finding, and queues one gated goal when the project is free.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc, scripted: true });
const out = []; const note = (id, ok, d) => out.push({ id, ok: !!ok, d: String(d).slice(0, 500) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
const waitFor = async (fn, ms = 90000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(1500); } return false; };
try {
  const proj = join(h.root, "proj"); mkdirSync(proj);
  const agents = join(h.root, "agents"); mkdirSync(agents); writeFileSync(join(agents, "CLAUDE.md"), "rules");
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ harness: { agentsRepoPath: agents } }));
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const config = join(h.root, "monitor.json");
  writeFileSync(config, JSON.stringify({ name: "demo", projectPath: proj, projectId: pid, provider: "devReplay", model: "showcase", runtimeMode: "auto-accept-edits" }));
  const monitor = (...a) => { const r = spawnSync(process.execPath, [join(process.cwd(), "factory-src", "monitor.mjs"), ...a, "--t3", h.t3, "--base-dir", h.base], { env: h.env, encoding: "utf8", timeout: 120000 }); return r.stdout + r.stderr; };
  const added = monitor("add", config, "--apply-mode");
  note("the monitor is registered", /Configured monitor "demo"/.test(added), added);
  h.cliIn(proj, "thread", "start", ".", "ordinary work", "--title", "Ordinary", "--provider", "devReplay", "--model", "showcase", "--wait");

  const setActive = (list) => h.cli("workflow", "store", "set", "factory/active", JSON.stringify(JSON.stringify(list)));
  const busy = [{ goalId: "other", projectPath: proj, runId: "r-other", fileScope: ["elsewhere/"] }];
  const audits = () => (h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout.match(/factory:mon-demo-\d+:audit:1/g) ?? []).length;
  const state = () => h.cli("workflow", "store", "list", "factory/monitor-state/", "--json").stdout;
  const ledger = join(proj, ".agents", "factory-monitor", "ledger.jsonl"), work = join(proj, ".agents", "factory-monitor", "monitor-demo");
  const skipped = () => h.cli("workflow", "list", "--status", "skipped").stdout;

  // F-809: usage below the reserve holds the audit too, and the window keeps its start.
  const usage = join(h.base, "caches", "factory-test-usage.json"); mkdirSync(join(h.base, "caches"), { recursive: true });
  writeFileSync(usage, JSON.stringify({ instanceId: "devReplay", usageLimits: { checkedAt: new Date().toISOString(), windows: [{ id: "w", label: "Weekly", usedPercent: 99 }] } }));
  monitor("run-now");
  const keptSince = () => { try { const v = JSON.parse(JSON.parse(state())[0].value); return v.lastStatus === "held" && v.lastCheckedAt < Date.now() - 60 * 60000; } catch { return false; } };
  note("short usage holds the audit and keeps its window", await waitFor(() => /held: devReplay Weekly window has 1% left/.test(skipped())) && keptSince() && audits() === 0, skipped() + state());
  rmSync(usage);

  setActive(busy); monitor("run-now");
  note("an active goal holds the audit at no model cost", await waitFor(() => /held: another goal is active/.test(skipped())) && audits() === 0, skipped() + state());

  // A goal that starts while the audit is running: the findings are reported but not recorded as known.
  setActive([]); writeFileSync(join(proj, "slow-audit"), ""); monitor("run-now");
  note("the audit runs once the project is free", await waitFor(() => audits() === 1), state());
  setActive(busy);
  const held = await waitFor(() => existsSync(work) && readdirSync(work).some((f) => f.startsWith("proposals-")));
  await sleep(2000);
  note("ticket 22: a finding held by a goal that started meanwhile stays out of the ledger", held && !existsSync(ledger) && /held/.test(state()), state());

  setActive([]); rmSync(join(proj, "slow-audit")); monitor("run-now");
  const plan = () => h.cli("workflow", "questions", "--kind", "factory.plan").stdout;
  note("the held finding is found again and queued as one gated goal", await waitFor(() => /self-improvement \(demo\): Fix one/.test(plan())), plan() + state());
  const rows = existsSync(ledger) ? readFileSync(ledger, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  note("the ledger records it as queued", rows.length === 1 && rows[0].fingerprint === "fix-one" && rows[0].status === "queued-factory", JSON.stringify(rows));
  monitor("run-now");
  note("its own open goal holds the next audit", await waitFor(() => /held: a previous monitor Factory run is still open/.test(skipped())) && audits() === 2 && /held/.test(state()), skipped() + state());
  note("the monitor's working folder is invisible to git", !/monitor-demo/.test(git(proj, "status", "--porcelain", "-uall").stdout), git(proj, "status", "--porcelain", "-uall").stdout);

  // apply mode: holds while another goal is active, then runs in place without queuing a Factory goal and records applied/proposed in the ledger.
  monitor("remove", "demo");
  const applyLedger = join(proj, ".agents", "factory-monitor", "apply-ledger.jsonl");
  const applyConfig = join(h.root, "monitor-apply.json");
  writeFileSync(applyConfig, JSON.stringify({ name: "demo-apply", projectPath: proj, projectId: pid, provider: "devReplay", model: "showcase", runtimeMode: "auto-accept-edits", mode: "apply", intervalHours: 24, ledgerFile: applyLedger }));
  monitor("add", applyConfig);
  setActive(busy); monitor("run-now");
  const applyState = () => {
    try { const entries = JSON.parse(state()); const hit = entries.find((e) => e.key === "factory/monitor-state/demo-apply"); return hit ? JSON.parse(hit.value) : null; } catch { return null; }
  };
  note("apply mode holds while another goal is active", await waitFor(() => applyState()?.lastStatus === "held"), state());
  setActive([]); monitor("run-now");
  note("apply mode runs without queuing a goal and records applied/proposed", await waitFor(() => applyState()?.lastStatus === "applied"), state());
  const applyRows = existsSync(applyLedger) ? readFileSync(applyLedger, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  note("apply ledger records both dispositions", applyRows.length === 2 && applyRows[0].status === "applied" && applyRows[1].status === "proposed" && applyRows.every((r) => !r.goalId), JSON.stringify(applyRows));
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
