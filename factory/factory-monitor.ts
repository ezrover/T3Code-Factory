// Active-thread self-improvement monitor across configured projects.
// Zero-LLM check skips idle projects; active projects run a self-improve audit (propose, queue gated Factory fixes, or apply in place).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execText, selfRunner, settingsPath, t3Home } from "./factory-lib/cli.mjs";
import { listThreads, launchPackage, threadText, titled } from "./factory-lib/agents.mjs";
import { readSettingsFromDefaultBranch } from "./factory-lib/git.mjs";
import { checkedLaunch, activeGoalReason, goalIdFor, modeProblem } from "./factory-lib/schedule.mjs";
import { quotaDecision, readUsage } from "./factory-lib/quota.mjs";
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
import { startGoal } from "./factory-lib/trigger.mjs";

const { workflow, step, skip, every, Tick, store } = T3;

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
        const state = store.entry(`factory/monitor-state/${m.name}`, Schema.String);
        const stateRaw = yield* state.get;
        const prev = Option.isSome(stateRaw) ? JSON.parse(stateRaw.value) : {};
        const sinceMs = auditWindowStart(prev, { nowMs, lookbackMinutes: m.lookbackMinutes });
        const no = (reason: string) => ({ ok: false, reason, sinceMs, threads: "[]" });
        // Nothing can be audited or queued now: keep the window's start, so the next check still covers these threads.
        const hold = (reason: string) => Effect.map(state.set(JSON.stringify({ ...prev, lastCheckedAt: sinceMs, lastStatus: "held" })), () => no(`held: ${reason}`));

        const due = isMonitorDue(prev, { nowMs, intervalMinutes: m.intervalMinutes });
        if (!forced && !due.due) return no(`next check due at ${new Date(due.nextDueAt).toISOString()} (every ${formatInterval(m.intervalMinutes)})`);

        // Avoid overlapping with an existing monitor audit thread or pending monitor Factory run on this project.
        const activeRaw = yield* store.entry("factory/active", Schema.String).get;
        const activeList: any[] = Option.isSome(activeRaw) ? JSON.parse(activeRaw.value) : [];
        const own = activeList.some((f) => f.projectPath === m.projectPath && String(f.goalId).startsWith(monitorGoalPrefix(m.name)));
        // One goal/writer at a time per project: factory and apply modes hold while another goal is active.
        const busy = own ? "a previous monitor Factory run is still open" : (m.mode === "factory" || m.mode === "apply") ? activeGoalReason(activeList, m.projectPath) : "";
        if (busy) return yield* hold(busy);
        const rows = yield* Effect.tryPromise(() => listThreads(selfRunner(m.projectPath)));
        if (selectRunningMonitors(rows, m.name).length > 0) return no("a previous monitor audit thread is still running");

        const active = selectActiveThreads(rows, { sinceMs });
        if (active.length === 0) {
          yield* state.set(JSON.stringify({ ...prev, lastCheckedAt: nowMs, lastStatus: "idle" }));
          return no("no active or recently updated threads");
        }
        // F-809: an audit spends the monitor's provider, so it waits while usage is short.
        let quota: any;
        try {
          const lim = readSettingsFromDefaultBranch(m.projectPath).limits;
          quota = quotaDecision(readUsage(t3Home(), m.provider), { provider: m.provider, reservePercent: lim.quotaReservePercent, maxAgeMinutes: lim.quotaMaxAgeMinutes }, nowMs);
        } catch (e) { quota = { ok: false, reason: `settings could not be read: ${String((e as any)?.message ?? e).slice(0, 200)}` }; }
        if (!quota.ok) return yield* hold(quota.reason);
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
        try { await execText(cmd[0], cmd.slice(1), { cwd: m.projectPath, timeout: 180000 }); return { inventoryPath, eventsPath, error: "", outDir }; }
        catch (e: any) { return { inventoryPath: "", eventsPath: "", error: String(e.message).slice(0, 1200), outDir }; }
      }));

      const audit = yield* step(`audit-${m.name}`, { returns: Schema.Struct({ threadId: Schema.String, text: Schema.String }) }, Effect.tryPromise(async () => {
        const settings = readSettingsFromDefaultBranch(m.projectPath);
        const approvedMode = m.runtimeMode || settings.agents.permissionMode;
        const unsafe = modeProblem(settingsPath(), m.projectId, approvedMode, true);
        if (unsafe) throw new Error(unsafe);
        const known = [...existingFingerprints(readLedger(m.ledgerFile))];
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
        const cli = titled(checkedLaunch(selfRunner(m.projectPath, settleMs), { home: t3Home(), projectPath: m.projectPath, projectId: m.projectId, approved: approvedMode }), m.parentTitle);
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
        const known = existingFingerprints(readLedger(m.ledgerFile));
        const parsed = tryParseMonitorFindings(audit.text, { knownFingerprints: known, excludePaths: m.excludePaths, mode: m.mode });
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
          yield* Effect.tryPromise(() => startGoal(payload));
          goalId = payload.goalId;
          note = `started Factory goal ${goalId} (${parsed.findings.length} package(s), waiting at gate-plan); proposals at ${reportPath}`;
        } else if (m.mode === "apply") {
          const applied = parsed.findings.filter((f) => f.status === "applied").length;
          const proposed = parsed.findings.length - applied;
          note = proposed > 0
            ? `applied ${applied} finding(s), proposed ${proposed} -> ${reportPath}`
            : `applied ${applied} finding(s) -> ${reportPath}`;
        }
        const statusFor = (f: any) => (goalId ? "queued-factory" : m.mode === "apply" && f.status === "applied" ? "applied" : "proposed");
        const lastStatus = goalId ? "queued-factory" : m.mode === "apply" && parsed.findings.some((f) => f.status === "applied") ? "applied" : "proposed";
        appendLedger(m.ledgerFile, parsed.findings.map((f) => ({
          fingerprint: f.fingerprint,
          title: f.title,
          status: statusFor(f),
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          auditThread: audit.threadId,
          goalId,
          reportPath,
          threadIds: activeThreads.map((t) => t.threadId),
        })));
        yield* stateKey.set(JSON.stringify({ lastCheckedAt: nowMs, lastStatus, lastAuditThread: audit.threadId, lastGoalId: goalId, reportPath }));
        return note;
      }));

      summaries.push(`${m.name}: ${outcome}`);
    }

    if (!auditedAny) return yield* skip(summaries.join("; "));
    return summaries.join("\n");
  }),
);
