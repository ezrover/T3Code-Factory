import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendLedger,
  auditWindowStart,
  buildMonitorGoalPayload,
  buildMonitorPrompt,
  existingFingerprints,
  formatInterval,
  formatProposalsMarkdown,
  isMonitorDue,
  monitorGoalPrefix,
  monitorRuntimeNotice,
  monitorWorkDir,
  parseMonitorConfig,
  parseMonitorFindings,
  tryParseMonitorFindings,
  parseMonitorList,
  readLedger,
  renderCollectorCommand,
  selectActiveThreads,
  selectRunningMonitors,
} from "../../lib/monitor.mjs";
import { goalBranch } from "../../lib/git.mjs";
import { layers } from "../../lib/pipeline.mjs";
import { isId, validateRecord } from "../../lib/records.mjs";

const baseMonitor = {
  name: "demo",
  projectPath: "/path/to/demo-project",
  projectId: "11111111-2222-3333-4444-555555555555",
  provider: "antigravity",
  model: "gemini-4-neon",
  options: ["thought_level=high"],
  runtimeMode: "full-access",
  excludePaths: ["channels/", "marketing/"],
};

test("F-913: monitor config validates required fields, options alias, runtimeMode, defaults, and rejects duplicates", () => {
  const m = parseMonitorConfig(baseMonitor);
  assert.equal(m.mode, "factory");
  assert.equal(m.enabled, true);
  assert.equal(m.intervalMinutes, 60);
  assert.equal(m.lookbackMinutes, 70);
  assert.equal(m.skill, "self-improve");
  assert.deepEqual(m.modelOptions, ["thought_level=high"]);
  assert.equal(m.runtimeMode, "full-access");

  const sixHour = parseMonitorConfig({ ...baseMonitor, intervalHours: 6 });
  assert.equal(sixHour.intervalMinutes, 360);
  assert.equal(sixHour.lookbackMinutes, 370);
  assert.equal(formatInterval(sixHour.intervalMinutes), "6h");
  assert.equal(formatInterval(90), "90m");

  assert.throws(() => parseMonitorConfig({ ...baseMonitor, intervalHours: 6, intervalMinutes: 360 }), /not both/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, intervalHours: 0 }), /intervalHours/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, intervalMinutes: -5 }), /intervalMinutes/);

  const t0 = Date.parse("2026-12-08T12:00:00Z");
  assert.equal(isMonitorDue({}, { nowMs: t0, intervalMinutes: 360 }).due, true);
  assert.equal(isMonitorDue({ lastCheckedAt: t0 }, { nowMs: t0 + 3 * 3600000, intervalMinutes: 360 }).due, false);
  assert.equal(isMonitorDue({ lastCheckedAt: t0 }, { nowMs: t0 + 359 * 60000 + 1000, intervalMinutes: 360 }).due, true);
  assert.equal(isMonitorDue({ lastCheckedAt: t0 }, { nowMs: t0 + 6 * 3600000, intervalMinutes: 360 }).due, true);

  const withModelOptions = parseMonitorConfig({ ...baseMonitor, options: undefined, modelOptions: ["thought_level=high"] });
  assert.deepEqual(withModelOptions.modelOptions, ["thought_level=high"]);

  assert.throws(() => parseMonitorConfig({ ...baseMonitor, modelOptions: ["thought_level=high"] }), /not both/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, options: [""] }), /non-empty/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, name: "Bad Name" }), /monitor name/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, mode: "yolo" }), /mode/);
  assert.throws(() => parseMonitorConfig({ ...baseMonitor, runtimeMode: "root" }), /invalid runtimeMode/);
  assert.throws(() => parseMonitorList([baseMonitor, baseMonitor]), /duplicate/);
});

test("selectActiveThreads ignores Factory threads and bulk-updated settled threads", () => {
  const sinceMs = Date.parse("2026-12-08T17:00:00Z");
  const rows = [
    // Active right now -> include
    { threadId: "t-run", title: "Demo Episode 55", status: "running", settled: false, updatedAt: "2026-12-08T17:40:00Z" },
    // Settled recently -> include
    { threadId: "t-done", title: "Demo Episode 54", status: "completed", settled: true, settledAt: "2026-12-08T17:20:00Z", updatedAt: "2026-12-08T17:20:00Z" },
    // Settled yesterday, but updatedAt bumped by bulk metadata sweep -> EXCLUDE
    { threadId: "t-sweep", title: "Old Episode 48", status: "completed", settled: true, settledAt: "2026-12-07T13:22:00Z", updatedAt: "2026-12-08T17:07:07Z" },
    // Factory's own monitor/review thread -> EXCLUDE
    { threadId: "t-fac", title: "Monitor demo [factory:mon-demo-1:audit:1]", status: "running", settled: false, updatedAt: "2026-12-08T17:45:00Z" },
    // Idle unsettled thread from yesterday -> EXCLUDE
    { threadId: "t-old", title: "Stale draft", status: "idle", settled: false, updatedAt: "2026-12-07T10:00:00Z" },
  ];
  const selected = selectActiveThreads(rows, { sinceMs });
  assert.deepEqual(selected.map((t) => t.threadId), ["t-run", "t-done"]);
});

test("selectRunningMonitors matches active audit threads by monitor goal prefix", () => {
  assert.equal(monitorGoalPrefix("demo"), "mon-demo-");
  const rows = [
    { threadId: "t-mon-run", title: "Monitor demo (2 threads) [factory:mon-demo-1796752800000:audit:1]", status: "running" },
    { threadId: "t-mon-done", title: "Monitor demo (2 threads) [factory:mon-demo-1796749200000:audit:1]", status: "completed" },
    { threadId: "t-other-mon", title: "Monitor other (1 threads) [factory:mon-other-1796752800000:audit:1]", status: "running" },
    { threadId: "t-user", title: "Demo Episode 55", status: "running" },
  ];
  assert.deepEqual(selectRunningMonitors(rows, "demo").map((t) => t.threadId), ["t-mon-run"]);
  assert.deepEqual(selectRunningMonitors(rows, "other").map((t) => t.threadId), ["t-other-mon"]);
  assert.deepEqual(selectRunningMonitors(rows, "idle"), []);
});

test("parseMonitorFindings reads only assistant reply, deduplicates ledger entries, and enforces excludePaths", () => {
  const reply = `[user]\n\`\`\`json\n{"findings":[{"fingerprint":"prompt-fake","title":"x","summary":"s","criterion":"c","fileScope":["a.py"],"message":"m"}]}\n\`\`\`\n[assistant]\nAudit complete.\n\`\`\`json\n${JSON.stringify({
    findings: [
      { fingerprint: "dup-bug", title: "Already tracked", summary: "s", criterion: "c", fileScope: ["scripts/a.py"], message: "m" },
      { fingerprint: "live-ep", title: "Should be blocked", summary: "s", criterion: "c", fileScope: ["channels/demo-channel/ep.json"], message: "m" },
      { fingerprint: "escape-bug", title: "Path traversal", summary: "s", criterion: "c", fileScope: ["../outside.py"], message: "m" },
      { fingerprint: "fix-thumb-cap", title: "Compress thumbnail before 2MB upload check", summary: "3 failures in api_publish.py", criterion: "Oversized thumbnails resize cleanly", fileScope: ["skills/uploader/api_publish.py"], checks: ["python3 -m pytest tests/test_upload.py -q"], message: "Resize thumbnails above 2MB before upload" },
    ],
  })}\n\`\`\``;
  const r = parseMonitorFindings(reply, { knownFingerprints: new Set(["dup-bug"]), excludePaths: ["channels/"] });
  assert.deepEqual(r.findings.map((f) => f.fingerprint), ["fix-thumb-cap"]);
  assert.deepEqual(r.skippedDuplicates, ["dup-bug"]);
  assert.deepEqual(r.skippedExcluded, ["live-ep"]);
});

test("ledger round-trip, collector template substitution, prompt, proposals, and Factory goal payload", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-mon-"));
  const ledger = join(dir, "ledger.jsonl");
  assert.deepEqual(readLedger(ledger), []);
  appendLedger(ledger, [{ fingerprint: "Fix-One", status: "proposed" }]);
  assert.deepEqual([...existingFingerprints(readLedger(ledger))], ["fix-one"]);

  const cmd = renderCollectorCommand(["python3", "collect.py", "--project", "{projectPath}", "--output", "{inventoryFile}"], { projectPath: "/repo", inventoryFile: "/tmp/inv.json" });
  assert.deepEqual(cmd, ["python3", "collect.py", "--project", "/repo", "--output", "/tmp/inv.json"]);

  const m = parseMonitorConfig(baseMonitor);
  const threads = [{ threadId: "t1", title: "Episode 55", status: "running", providerInstanceId: "claudeAgent", model: "claude-sonnet-5-6", updatedAt: "2026-12-08T17:40:00Z", settled: false, itemCount: 12 }];
  const prompt = buildMonitorPrompt({ monitor: m, activeThreads: threads, inventoryPath: "/tmp/inv.json", eventsPath: "/tmp/ev.jsonl", ledgerPath: ledger, knownFingerprints: ["fix-one"], windowStart: "2026-12-08T16:30:00Z", windowEnd: "2026-12-08T17:40:00Z", workDir: "/repo/.agents/work" });
  assert.match(prompt, /only in \/repo\/\.agents\/work and/);
  assert.match(prompt, /self-improve/);
  assert.match(prompt, /channels\//);
  assert.match(prompt, /fix-one/);

  const findings = [
    { fingerprint: "fix-thumb-cap", title: "Fix thumbnail cap", summary: "Evidence here", criterion: "Passes upload test", fileScope: ["skills/uploader/api_publish.py"], checks: ["pytest tests/test_upload.py"], message: "Resize oversized thumbnails" },
    { fingerprint: "fix-retry-jitter", title: "Add retry jitter", summary: "Evidence two", criterion: "Retries back off with jitter", fileScope: ["skills/uploader/retry.py"], checks: ["pytest tests/test_retry.py"], message: "Add bounded jitter to upload retries" },
  ];
  const goal = buildMonitorGoalPayload({ monitor: m, findings, nowMs: 1796752800000 });
  assert.match(goal.goalId, /^mon-demo-/);
  assert.equal(goalBranch(goal.goalId), `factory/${goal.goalId}/main`);
  assert.equal(goal.packages.length, 2);
  assert.deepEqual(goal.packages.map((p) => p.id), ["pkg-fix-1", "pkg-fix-2"]);
  assert.deepEqual(layers(goal.packages), [["pkg-fix-1", "pkg-fix-2"]]);
  for (const pk of goal.packages) {
    assert.equal(isId("packageId", pk.id), true, `invalid package id ${pk.id}`);
    validateRecord("WorkPackage", {
      packageId: pk.id,
      planRevision: "R1",
      criterionIds: [pk.criterion],
      dependencies: [],
      fileScope: pk.fileScope,
      status: "pending",
    });
  }
  validateRecord("FactoryPlan", {
    planId: `plan-${goal.goalId}`,
    revision: "R1",
    projectId: goal.projectId,
    goal: goal.goal,
    requirements: goal.criteria.map((c, i) => ({ id: `FR-${i + 1}`, kind: "functional", text: c, criteria: [`AC-${i + 1}`] })),
    state: "draft",
    approvedMode: goal.runtimeMode,
  });
  assert.equal(goal.packages[0].criterion, "AC-1");
  assert.equal(goal.provider, "antigravity");
  assert.equal(goal.model, "gemini-4-neon");
  assert.deepEqual(goal.modelOptions, ["thought_level=high"]);
  assert.equal(goal.runtimeMode, "full-access");
  assert.deepEqual(goal.fileScope, ["skills/uploader/api_publish.py", "skills/uploader/retry.py"]);

  const md = formatProposalsMarkdown({ monitor: m, activeThreads: threads, findings, nowIso: "2026-12-08T17:40:00Z" });
  assert.match(md, /Fix thumbnail cap/);
  assert.match(md, /fix-thumb-cap/);
});

test("monitorRuntimeNotice flags project mode mismatches and accepts aligned full-access", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-mon-mode-"));
  const sf = join(dir, "settings.json");
  const fullMon = parseMonitorConfig(baseMonitor);
  const defaultMon = parseMonitorConfig({ ...baseMonitor, runtimeMode: "" });

  writeFileSync(sf, JSON.stringify({ projectSettingsOverrides: { [baseMonitor.projectId]: { defaultRuntimeMode: "auto" } } }));
  assert.match(monitorRuntimeNotice(sf, fullMon), /--apply-mode/);
  assert.equal(monitorRuntimeNotice(sf, defaultMon), null);

  writeFileSync(sf, JSON.stringify({ projectSettingsOverrides: { [baseMonitor.projectId]: { defaultRuntimeMode: "full-access" } } }));
  assert.equal(monitorRuntimeNotice(sf, fullMon), null);
  assert.match(monitorRuntimeNotice(sf, defaultMon), /refuse unless runtimeMode is set to "full-access"/);
});

test("monitor CLI add --apply-mode updates only the target project's defaultRuntimeMode and preserves others", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-mon-cli-"));
  const home = join(dir, "t3home");
  mkdirSync(join(home, "userdata"), { recursive: true });
  const sf = join(home, "userdata", "settings.json");
  writeFileSync(sf, JSON.stringify({
    workflowsEnabled: true,
    projectSettingsOverrides: {
      [baseMonitor.projectId]: { defaultRuntimeMode: "auto" },
      "other-project": { defaultRuntimeMode: "auto" },
    },
  }));
  const storeFile = join(dir, "store.json");
  writeFileSync(storeFile, "{}");
  const fakeT3 = join(dir, "fake-t3.mjs");
  writeFileSync(fakeT3, `
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
const store = JSON.parse(readFileSync(${JSON.stringify(storeFile)}, "utf8"));
if (args[0] === "workflow" && args[1] === "store" && args[2] === "list") {
  const prefix = args[3];
  const entries = Object.entries(store).filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value }));
  console.log(JSON.stringify(entries));
} else if (args[0] === "workflow" && args[1] === "store" && args[2] === "set") {
  store[args[3]] = JSON.parse(args[4]);
  writeFileSync(${JSON.stringify(storeFile)}, JSON.stringify(store));
} else if (args[0] === "workflow" && args[1] === "start") {
  console.log("run-manual-1");
} else {
  process.exit(1);
}
`);
  const cfgPath = join(dir, "mon.json");
  writeFileSync(cfgPath, JSON.stringify({ ...baseMonitor, intervalHours: 6 }));
  const monitorCli = fileURLToPath(new URL("../../monitor.mjs", import.meta.url));
  const run = (...a) => execFileSync(process.execPath, [monitorCli, ...a, "--t3", fakeT3, "--base-dir", home], { encoding: "utf8" });

  const tooOften = join(dir, "often.json");
  writeFileSync(tooOften, JSON.stringify({ ...baseMonitor, intervalMinutes: 30 }));
  assert.throws(() => run("add", tooOften, "--apply-mode"), /at least 60 minutes/);
  assert.equal(JSON.parse(readFileSync(sf, "utf8")).projectSettingsOverrides[baseMonitor.projectId].defaultRuntimeMode, "auto", "a refused monitor changes no setting");
  assert.equal(parseMonitorConfig({ ...baseMonitor, intervalMinutes: 30 }).intervalMinutes, 30, "one stored before the rule still loads");

  const added = run("add", cfgPath, "--apply-mode");
  assert.match(added, /every 6h/);
  assert.match(added, /antigravity\/gemini-4-neon \[thought_level=high\]/);
  assert.match(added, /mode=full-access/);

  const settingsAfter = JSON.parse(readFileSync(sf, "utf8"));
  assert.equal(settingsAfter.projectSettingsOverrides[baseMonitor.projectId].defaultRuntimeMode, "full-access");
  assert.equal(settingsAfter.projectSettingsOverrides["other-project"].defaultRuntimeMode, "auto");

  const listed = run("list");
  assert.match(listed, /demo\tenabled\tfactory\tfull-access\tantigravity\/gemini-4-neon \[thought_level=high\]\tevery 6h/);

  const manual = run("run-now");
  assert.equal(manual.trim(), "run-manual-1");
  const storeAfterRunNow = JSON.parse(readFileSync(storeFile, "utf8"));
  assert.ok(JSON.parse(storeAfterRunNow["factory/monitor-force"]).at > 0);

  run("disable", "demo");
  assert.match(run("list"), /demo\tdisabled/);
  run("enable", "demo");
  assert.match(run("list"), /demo\tenabled/);
  run("remove", "demo");
  assert.match(run("list"), /No monitors configured/);
});

test("an audit reply whose findings block is not valid JSON is reported, not thrown (ticket 17)", () => {
  const bad = tryParseMonitorFindings('[assistant]\n```json\n{"findings": [{"fingerprint": "a-b" "title": "x"}]}\n```');
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /JSON/);
  assert.deepEqual(bad.findings, []);
  assert.equal(tryParseMonitorFindings("[assistant]\nno block").ok, false);
  assert.equal(tryParseMonitorFindings('[assistant]\n```json\n{"findings": []}\n```').ok, true);
});

test("F-913 a held monitor keeps its audit window however long the goal runs; a stale one falls back (ticket 22)", () => {
  const hour = 3600000, nowMs = 100 * hour, at = (prev) => auditWindowStart(prev, { nowMs, lookbackMinutes: 60 });
  assert.equal(at({}), 99 * hour);
  assert.equal(at({ lastCheckedAt: 97 * hour, lastStatus: "clean" }), 97 * hour);
  assert.equal(at({ lastCheckedAt: 50 * hour, lastStatus: "clean" }), 99 * hour);
  assert.equal(at({ lastCheckedAt: 50 * hour, lastStatus: "held" }), 50 * hour);
});

test("F-913 the monitor's working folder is ignored by git, keeps proposals and drops old collector files", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-mon-work-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const m = parseMonitorConfig({ ...baseMonitor, projectPath: dir, ledgerFile: join(dir, "notes", "ledger.jsonl") });
  const work = monitorWorkDir(m);
  for (const f of ["inventory-1.json", "events-1.jsonl", "proposals-1.md", "inventory-mine.json"]) writeFileSync(join(work, f), "x");
  assert.equal(monitorWorkDir(m), work);
  assert.deepEqual(readdirSync(work).sort(), [".gitignore", "inventory-mine.json", "proposals-1.md"]);
  assert.equal(execFileSync("git", ["status", "--porcelain", "-uall"], { cwd: dir, encoding: "utf8" }), "");
});

test("F-913: apply mode validates config, builds apply-in-place prompt, parses applied/proposed findings, and formats run report", () => {
  const m = parseMonitorConfig({ ...baseMonitor, mode: "apply", intervalHours: 24 });
  assert.equal(m.mode, "apply");
  assert.equal(m.intervalMinutes, 1440);
  assert.equal(formatInterval(m.intervalMinutes), "24h");
  assert.equal(m.auditTimeoutMinutes, 45);
  assert.equal(parseMonitorConfig({ ...baseMonitor, mode: "apply", auditTimeoutMinutes: 60 }).auditTimeoutMinutes, 60);

  const threads = [{ threadId: "t1", title: "Run 1", status: "completed", providerInstanceId: "claudeAgent", model: "claude-sonnet-5-5", updatedAt: "2026-12-08T17:40:00Z", settled: true, itemCount: 8 }];
  const prompt = buildMonitorPrompt({ monitor: m, activeThreads: threads, ledgerPath: "/repo/.agents/ledger.jsonl", knownFingerprints: ["old-one"], windowStart: "2026-12-07T17:40:00Z", windowEnd: "2026-12-08T17:40:00Z", workDir: "/repo/.agents/work" });
  assert.match(prompt, /APPLY IN PLACE/);
  assert.match(prompt, /no worktrees, no new branch/);
  assert.match(prompt, /"status": "applied"/);
  assert.doesNotMatch(prompt, /READ-ONLY AUDIT/);

  const reply = `[assistant]\nDone.\n\`\`\`json\n${JSON.stringify({
    findings: [
      { fingerprint: "fix-bug", status: "applied", title: "Fix parser bug", summary: "Evidence", criterion: "Test passes", fileScope: ["src/a.js"], checks: ["npm test"], message: "Applied fix and ran npm test" },
      { fingerprint: "add-gate", status: "proposed", title: "Add release gate", summary: "Evidence", criterion: "Gate runs", fileScope: ["src/b.js"], checks: [], message: "Needs owner approval" },
      { fingerprint: "default-applied", title: "Simplify helper", summary: "Evidence", criterion: "Helper simplified", fileScope: ["src/c.js"], checks: [], message: "Removed unused branch" },
      { fingerprint: "live-blocked", status: "applied", title: "Excluded path", summary: "Evidence", criterion: "Blocked", fileScope: ["channels/live.json"], checks: [], message: "Should be dropped" },
    ],
  })}\n\`\`\``;
  const parsed = parseMonitorFindings(reply, { excludePaths: ["channels/"], mode: "apply" });
  assert.deepEqual(parsed.findings.map((f) => [f.fingerprint, f.status]), [
    ["fix-bug", "applied"],
    ["add-gate", "proposed"],
    ["default-applied", "applied"],
  ]);
  assert.deepEqual(parsed.skippedExcluded, ["live-blocked"]);

  const report = formatProposalsMarkdown({ monitor: m, activeThreads: threads, findings: parsed.findings, nowIso: "2026-12-08T17:40:00Z" });
  assert.match(report, /# Self-Improvement Run Report \(demo, every 24h\)/);
  assert.match(report, /2 applied, 1 proposed/);
  assert.match(report, /\*\*Disposition:\*\* `applied`/);
  assert.match(report, /\*\*Disposition:\*\* `proposed`/);
  assert.match(report, /\*\*Changes \/ verification:\*\* Applied fix and ran npm test/);
  assert.match(report, /\*\*Proposed task:\*\* Needs owner approval/);
});
