// Hourly active-thread self-improvement monitor across configured projects.
// Zero-LLM check skips idle projects; active projects run a read-only self-improve audit and queue gated Factory fixes.
import { execFile } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { selfCli, cliOptions } from "./factory-lib/cli.mjs";
import { listThreads, launchPackage, threadText, titled } from "./factory-lib/agents.mjs";
import { readSettingsFromDefaultBranch } from "./factory-lib/git.mjs";
import { checkedLaunch, activeGoalReason, goalIdFor, modeProblem } from "./factory-lib/schedule.mjs";
import { quotaDecision, readUsage, t3Home } from "./factory-lib/quota.mjs";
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
  monitorWorkDir,
  tryParseMonitorFindings,
  parseMonitorList,
  readLedger,
  renderCollectorCommand,
  selectActiveThreads,
  selectRunningMonitors,
} from "./factory-lib/monitor.mjs";

const { workflow, step, skip, every, Tick, store } = T3;

const runCliIn = (cwd: string, timeoutMs = 120000) => (args: string[]) =>
  new Promise<string>((resolve, reject) => {
    execFile(...selfCli(args), cliOptions(cwd, timeoutMs), (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve(String(stdout))));
  });

const runCmd = (cmd: string[], cwd: string, timeoutMs = 180000) =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
    execFile(cmd[0], cmd.slice(1), { cwd, maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, output: String(stderr || err.message).slice(0, 1200) });
      else resolve({ ok: true, output: String(stdout).slice(0, 1200) });
    });
  });

export default workflow(
  "factory-monitor",
  { version: 1, payload: Tick, triggers: [every("1 hour")] },
  Effect.fn(function* (tick) {
    const monitorsJson = yield* step("load-monitors", { returns: Schema.String }, Effect.gen(function* () {
      const raw = yield* store.entry("factory/monitors", Schema.String).get;
      if (Option.isNone(raw)) return "[]";
      const parsed = JSON.parse(raw.value);
      return JSON.stringify(parseMonitorList(typeof parsed === "string" ? JSON.parse(parsed) : parsed).filter((m) => m.enabled));
    }));
    const monitors: any[] = JSON.parse(monitorsJson);
    if (monitors.length === 0) return yield* skip("no enabled monitors configured (store key factory/monitors)");

    const nowMs = yield* step("clock", { returns: Schema.Number }, Effect.sync(() => {
      const parsed = Date.parse(String((tick as any)?.scheduledAt ?? ""));
      return Number.isFinite(parsed) ? parsed : Date.now();
    }));
    const nowIso = new Date(nowMs).toISOString();
    const forced = yield* step("check-force", { returns: Schema.Boolean }, Effect.gen(function* () {
      const key = store.entry("factory/monitor-force", Schema.String);
      const raw = yield* key.get;
      if (Option.isNone(raw) || !raw.value || raw.value === "{}") return false;
      yield* key.set("{}");
      try {
        const first = JSON.parse(raw.value);
        const obj = typeof first === "string" ? JSON.parse(first) : first;
        const at = Number(obj?.at ?? 0);
        return Number.isFinite(at) && Math.abs(nowMs - at) <= 10 * 60000;
      } catch { return false; }
    }));
    const summaries: string[] = [];
    let auditedAny = false;

    for (const m of monitors) {
      const check = yield* step(`check-${m.name}`, { returns: Schema.Struct({ ok: Schema.Boolean, reason: Schema.String, sinceMs: Schema.Number, threads: Schema.String }) }, Effect.gen(function* () {
        const stateRaw = yield* store.entry(`factory/monitor-state/${m.name}`, Schema.String).get;
        const prev = Option.isSome(stateRaw) ? JSON.parse(stateRaw.value) : {};
        const sinceMs = auditWindowStart(prev, { nowMs, lookbackMinutes: m.lookbackMinutes });

        if (!forced) {
          const due = isMonitorDue(prev, { nowMs, intervalMinutes: m.intervalMinutes });
          if (!due.due) {
            return { ok: false, reason: `next check due at ${new Date(due.nextDueAt).toISOString()} (every ${formatInterval(m.intervalMinutes)})`, sinceMs, threads: "[]" };
          }
        }

        // Avoid overlapping with an existing monitor audit thread or pending monitor Factory run on this project.
        const goalPrefix = monitorGoalPrefix(m.name);
        const activeRaw = yield* store.entry("factory/active", Schema.String).get;
        const activeList: any[] = Option.isSome(activeRaw) ? JSON.parse(activeRaw.value) : [];
        const own = activeList.some((f) => f.projectPath === m.projectPath && String(f.goalId).startsWith(goalPrefix));
        // One goal at a time per project: findings could not be queued now, so hold the audit and its window instead of spending it.
        const busy = own ? "a previous monitor Factory run is still open" : m.mode === "factory" ? activeGoalReason(activeList, m.projectPath) : "";
        if (busy) {
          yield* store.entry(`factory/monitor-state/${m.name}`, Schema.String).set(JSON.stringify({ ...prev, lastCheckedAt: sinceMs, lastStatus: "held" }));
          return { ok: false, reason: `held: ${busy}`, sinceMs, threads: "[]" };
        }
        const cli = runCliIn(m.projectPath, 60000);
        const rows = yield* Effect.tryPromise(() => listThreads(cli));
        const runningMon = selectRunningMonitors(rows, m.name);
        if (runningMon.length > 0) return { ok: false, reason: "a previous monitor audit thread is still running", sinceMs, threads: "[]" };

        const active = selectActiveThreads(rows, { sinceMs });
        if (active.length === 0) {
          yield* store.entry(`factory/monitor-state/${m.name}`, Schema.String).set(JSON.stringify({ ...prev, lastCheckedAt: nowMs, lastStatus: "idle" }));
          return { ok: false, reason: "no active or recently updated threads", sinceMs, threads: "[]" };
        }
        // F-809: an audit spends the monitor's provider; hold it (and check again next tick) while usage is short.
        let quota: any;
        try {
          const lim = readSettingsFromDefaultBranch(m.projectPath).limits;
          quota = quotaDecision(readUsage(t3Home(), m.provider), { provider: m.provider, reservePercent: lim.quotaReservePercent, maxAgeMinutes: lim.quotaMaxAgeMinutes }, nowMs);
        } catch (e) { quota = { ok: false, reason: `settings could not be read: ${String((e as any)?.message ?? e).slice(0, 200)}` }; }
        if (!quota.ok) return { ok: false, reason: `held: ${quota.reason}`, sinceMs, threads: "[]" };
        return { ok: true, reason: "", sinceMs, threads: JSON.stringify(active) };
      }));

      if (!check.ok) { summaries.push(`${m.name}: skipped (${check.reason})`); continue; }
      auditedAny = true;
      const activeThreads: any[] = JSON.parse(check.threads);

      const collected = yield* step(`collect-${m.name}`, { returns: Schema.Struct({ inventoryPath: Schema.String, eventsPath: Schema.String, error: Schema.String, outDir: Schema.String }) }, Effect.tryPromise(async () => {
        const outDir = monitorWorkDir(m);
        if (!m.collectorCommand.length) return { inventoryPath: "", eventsPath: "", error: "", outDir };
        const inventoryPath = join(outDir, `inventory-${nowMs}.json`);
        const eventsPath = join(outDir, `events-${nowMs}.jsonl`);
        const cmd = renderCollectorCommand(m.collectorCommand, { projectPath: m.projectPath, inventoryFile: inventoryPath, eventsFile: eventsPath, outDir });
        const r = await runCmd(cmd, m.projectPath, 180000);
        return r.ok ? { inventoryPath, eventsPath, error: "", outDir } : { inventoryPath: "", eventsPath: "", error: r.output, outDir };
      }));

      const audit = yield* step(`audit-${m.name}`, { returns: Schema.Struct({ threadId: Schema.String, text: Schema.String }) }, Effect.tryPromise(async () => {
        const settings = readSettingsFromDefaultBranch(m.projectPath);
        const approvedMode = m.runtimeMode || settings.agents.permissionMode;
        const settingsFile = join(process.env.T3CODE_HOME ?? join(homedir(), ".t3"), "userdata", "settings.json");
        const unsafe = modeProblem(settingsFile, m.projectId, approvedMode, true);
        if (unsafe) throw new Error(unsafe);
        const ledgerEntries = readLedger(m.ledgerFile);
        const known = [...existingFingerprints(ledgerEntries)];
        const prompt = buildMonitorPrompt({
          monitor: m,
          activeThreads,
          inventoryPath: collected.inventoryPath,
          eventsPath: collected.eventsPath,
          collectorError: collected.error,
          ledgerPath: m.ledgerFile,
          knownFingerprints: known,
          windowStart: new Date(check.sinceMs).toISOString(),
          windowEnd: nowIso,
          workDir: collected.outDir,
        });
        const settleMs = m.auditTimeoutMinutes * 60000;
        const cli = titled(checkedLaunch(runCliIn(m.projectPath, settleMs), { home: t3Home(), projectPath: m.projectPath, projectId: m.projectId, approved: approvedMode }), m.parentTitle);
        const launched = await launchPackage({
          runCli: cli,
          goal: goalIdFor(`mon-${m.name}`, nowMs),
          pkg: "audit",
          attempt: 1,
          label: `Monitor ${m.name} (${activeThreads.length} threads)`,
          message: prompt,
          provider: m.provider,
          model: m.model,
          modelOptions: m.modelOptions,
          wait: true,
          approvedMode,
          report: m.parentThread,
          settleMs,
        });
        const text = await threadText(cli, String(launched.threadId));
        return { threadId: String(launched.threadId), text };
      }));

      const outcome = yield* step(`dispatch-${m.name}`, { returns: Schema.String }, Effect.gen(function* () {
        const ledgerEntries = readLedger(m.ledgerFile);
        const known = existingFingerprints(ledgerEntries);
        const parsed = tryParseMonitorFindings(audit.text, { knownFingerprints: known, excludePaths: m.excludePaths });
        const stateKey = store.entry(`factory/monitor-state/${m.name}`, Schema.String);
        // An unreadable reply is reported and the same threads are audited again next time: lastCheckedAt stays.
        if (!parsed.ok) return `audit reply unreadable (${parsed.reason}); thread ${audit.threadId}; nothing dispatched`;
        if (parsed.findings.length === 0) {
          yield* stateKey.set(JSON.stringify({ lastCheckedAt: nowMs, lastStatus: "clean", lastAuditThread: audit.threadId, skippedDuplicates: parsed.skippedDuplicates.length, skippedExcluded: parsed.skippedExcluded.length }));
          return `clean (${activeThreads.length} threads, 0 new findings, ${parsed.skippedDuplicates.length} duplicate(s), ${parsed.skippedExcluded.length} excluded)`;
        }
        const reportPath = join(collected.outDir, `proposals-${nowMs}.md`);
        writeFileSync(reportPath, formatProposalsMarkdown({ monitor: m, activeThreads, findings: parsed.findings, nowIso }), "utf8");

        let goalId = "";
        let note = `proposed ${parsed.findings.length} finding(s) -> ${reportPath}`;
        if (m.mode === "factory") {
          const payload = buildMonitorGoalPayload({ monitor: m, findings: parsed.findings, nowMs });
          const activeRaw = yield* store.entry("factory/active", Schema.String).get;
          const busy = activeGoalReason(Option.isSome(activeRaw) ? JSON.parse(activeRaw.value) : [], m.projectPath);
          // A goal started during the audit. The findings stay out of the ledger and the window stays, so they are found again once it ends.
          if (busy) {
            yield* stateKey.set(JSON.stringify({ lastCheckedAt: check.sinceMs, lastStatus: "held", lastAuditThread: audit.threadId, reportPath }));
            return `held (${busy}); proposals saved at ${reportPath}`;
          }
          yield* Effect.tryPromise(() => runCliIn(m.projectPath, 60000)(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId]));
          goalId = payload.goalId;
          note = `started Factory goal ${goalId} (${parsed.findings.length} package(s), waiting at gate-plan); proposals at ${reportPath}`;
        }
        appendLedger(m.ledgerFile, parsed.findings.map((f) => ({
          fingerprint: f.fingerprint,
          title: f.title,
          status: goalId ? "queued-factory" : "proposed",
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          auditThread: audit.threadId,
          goalId,
          reportPath,
          threadIds: activeThreads.map((t) => t.threadId),
        })));
        yield* stateKey.set(JSON.stringify({ lastCheckedAt: nowMs, lastStatus: goalId ? "queued-factory" : "proposed", lastAuditThread: audit.threadId, lastGoalId: goalId, reportPath }));
        return note;
      }));

      summaries.push(`${m.name}: ${outcome}`);
    }

    if (!auditedAny) return yield* skip(summaries.join("; "));
    return summaries.join("\n");
  }),
);
