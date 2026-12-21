// Hourly active-thread self-improvement monitor helpers. Plain Node, no Effect globals.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ACTIVE, lastReply } from "./agents.mjs";
import { goalIdFor, overlaps } from "./schedule.mjs";
import { isFactoryOwnedThread } from "./quota.mjs";

const SLUG = /^[a-z0-9][a-z0-9-]{0,30}$/;
const FINGERPRINT = /^[a-z0-9][a-z0-9_-]{1,64}$/;
const MODES = ["factory", "propose"];
const RUNTIME_MODES = ["", "approval-required", "auto-accept-edits", "auto", "full-access"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const strList = (v, field, { nonEmpty = false } = {}) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string" || (nonEmpty && x.trim() === ""))) {
    throw new Error(`${field} must be a list of ${nonEmpty ? "non-empty " : ""}strings`);
  }
  return v.map((x) => (nonEmpty ? x.trim() : x));
};
const safeRelPath = (p) => typeof p === "string" && p.trim() !== "" && !/^([a-zA-Z]:|[\\/])/.test(p) && !p.split(/[\\/]/).includes("..");

/** Prefix shared by monitor audit threads and queued Factory goals for one monitor name. */
export const monitorGoalPrefix = (name) => `${`mon-${String(name).toLowerCase().replace(/[^a-z0-9-]+/g, "-")}`.slice(0, 27)}-`;

/** Format a monitor interval in minutes as a short human label (e.g. "6h", "1h", "90m"). */
export const formatInterval = (minutes) => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`);

/** True when enough time has elapsed since the previous monitor check (with small jitter tolerance). */
export function isMonitorDue(prevState, { nowMs, intervalMinutes = 60, jitterMs = 60000 } = {}) {
  const last = typeof prevState?.lastCheckedAt === "number" && Number.isFinite(prevState.lastCheckedAt) ? prevState.lastCheckedAt : null;
  if (last === null || intervalMinutes <= 0) return { due: true, nextDueAt: nowMs };
  const intervalMs = intervalMinutes * 60000;
  const nextDueAt = last + intervalMs;
  const tolerance = Math.min(jitterMs, Math.floor(intervalMs / 4));
  return { due: nowMs + tolerance >= nextDueAt, nextDueAt };
}

/**
 * Where the next audit's window starts. A hold keeps its start however long it lasts, so threads finished meanwhile are
 * still audited; otherwise a start older than the lookback plus six hours (the host was off) is not reached back to.
 */
export function auditWindowStart(prevState, { nowMs, lookbackMinutes }) {
  const fallback = nowMs - lookbackMinutes * 60000;
  const last = prevState?.lastCheckedAt;
  if (typeof last !== "number") return fallback;
  return prevState.lastStatus === "held" || last > fallback - 6 * 3600000 ? last : fallback;
}

/** The monitor's working folder, beside its ledger and ignored by git. Collector files of earlier audits are removed; proposals stay. */
export function monitorWorkDir(monitor) {
  const dir = join(dirname(monitor.ledgerFile), `monitor-${monitor.name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".gitignore"), "*\n");
  for (const f of readdirSync(dir)) if (/^(inventory-\d+\.json|events-\d+\.jsonl)$/.test(f)) rmSync(join(dir, f));
  return dir;
}

/** Validate and normalize one project monitor configuration. */
export function parseMonitorConfig(raw) {
  if (!isObj(raw)) throw new Error("monitor entry must be a JSON object");
  const name = String(raw.name ?? "").trim();
  if (!SLUG.test(name)) throw new Error(`monitor name ${JSON.stringify(name)} must match ${SLUG}`);
  for (const k of ["projectPath", "projectId", "provider", "model"]) {
    if (typeof raw[k] !== "string" || raw[k].trim() === "") throw new Error(`monitor ${name}: ${k} is required`);
  }
  const mode = raw.mode ?? "factory";
  if (!MODES.includes(mode)) throw new Error(`monitor ${name}: mode must be one of ${MODES.join(", ")}`);
  const runtimeMode = raw.runtimeMode ?? "";
  if (!RUNTIME_MODES.includes(runtimeMode)) throw new Error(`monitor ${name}: invalid runtimeMode ${JSON.stringify(runtimeMode)}`);
  if (raw.intervalMinutes !== undefined && raw.intervalHours !== undefined) {
    throw new Error(`monitor ${name}: set either intervalMinutes or intervalHours, not both`);
  }
  let intervalMinutes = 60;
  if (raw.intervalHours !== undefined) {
    if (typeof raw.intervalHours !== "number" || !Number.isFinite(raw.intervalHours) || raw.intervalHours <= 0) {
      throw new Error(`monitor ${name}: intervalHours must be > 0`);
    }
    intervalMinutes = Math.round(raw.intervalHours * 60);
  } else if (raw.intervalMinutes !== undefined) {
    if (typeof raw.intervalMinutes !== "number" || !Number.isFinite(raw.intervalMinutes) || raw.intervalMinutes <= 0) {
      throw new Error(`monitor ${name}: intervalMinutes must be > 0`);
    }
    intervalMinutes = raw.intervalMinutes;
  }
  const lookbackMinutes = raw.lookbackMinutes ?? Math.max(intervalMinutes + 10, 70);
  if (typeof lookbackMinutes !== "number" || !Number.isFinite(lookbackMinutes) || lookbackMinutes <= 0) throw new Error(`monitor ${name}: lookbackMinutes must be > 0`);
  const auditTimeoutMinutes = raw.auditTimeoutMinutes ?? 25;
  if (typeof auditTimeoutMinutes !== "number" || !Number.isFinite(auditTimeoutMinutes) || auditTimeoutMinutes <= 0) throw new Error(`monitor ${name}: auditTimeoutMinutes must be > 0`);
  const enabled = raw.enabled ?? true;
  if (typeof enabled !== "boolean") throw new Error(`monitor ${name}: enabled must be true or false`);
  if (raw.modelOptions !== undefined && raw.options !== undefined) {
    throw new Error(`monitor ${name}: set either options or modelOptions, not both`);
  }
  const rawOptions = raw.modelOptions !== undefined ? raw.modelOptions : raw.options;
  const optionsField = raw.modelOptions !== undefined ? `${name}.modelOptions` : `${name}.options`;
  return {
    name,
    projectPath: raw.projectPath.trim(),
    projectId: raw.projectId.trim(),
    baseBranch: typeof raw.baseBranch === "string" && raw.baseBranch.trim() ? raw.baseBranch.trim() : "main",
    provider: raw.provider.trim(),
    model: raw.model.trim(),
    modelOptions: strList(rawOptions, optionsField, { nonEmpty: true }),
    runtimeMode,
    skill: typeof raw.skill === "string" && raw.skill.trim() ? raw.skill.trim() : "self-improve",
    skillPath: typeof raw.skillPath === "string" ? raw.skillPath.trim() : "",
    collectorCommand: strList(raw.collectorCommand, `${name}.collectorCommand`),
    excludePaths: strList(raw.excludePaths, `${name}.excludePaths`),
    mode,
    enabled,
    intervalMinutes,
    lookbackMinutes,
    auditTimeoutMinutes,
    ledgerFile: typeof raw.ledgerFile === "string" && raw.ledgerFile.trim() ? raw.ledgerFile.trim() : join(raw.projectPath.trim(), ".agents", "factory-monitor", "ledger.jsonl"),
    parentTitle: typeof raw.parentTitle === "string" ? raw.parentTitle.trim() : "",
    parentThread: typeof raw.parentThread === "string" ? raw.parentThread.trim() : "",
  };
}

/** Validate a full list of project monitor entries (rejecting duplicate names). */
export function parseMonitorList(raw) {
  if (!Array.isArray(raw)) throw new Error("factory/monitors must be a JSON array");
  const seen = new Set();
  return raw.map((entry) => {
    const m = parseMonitorConfig(entry);
    if (seen.has(m.name)) throw new Error(`duplicate monitor name ${JSON.stringify(m.name)}`);
    seen.add(m.name);
    return m;
  });
}

/** True for any thread started by Factory or the monitor itself (prevents self-feedback loops). */
export { isFactoryOwnedThread };

/** Active monitor audit threads for one configured monitor name. */
export function selectRunningMonitors(threads, name) {
  const tokenPrefix = `[factory:${monitorGoalPrefix(name)}`;
  return (Array.isArray(threads) ? threads : []).filter((t) =>
    t && typeof t.title === "string" && t.title.includes(tokenPrefix) && ACTIVE.includes(t.status)
  ).map((t) => ({ threadId: String(t.threadId), title: t.title, status: t.status }));
}

/** Check whether T3 Code's per-project defaultRuntimeMode aligns with a monitor's configured runtimeMode. */
export function monitorRuntimeNotice(settingsFile, monitor) {
  let set;
  try { set = JSON.parse(readFileSync(settingsFile, "utf8")).projectSettingsOverrides?.[monitor.projectId]?.defaultRuntimeMode; } catch { return "Cannot read T3 Code settings. Check settings.json before launching a monitor."; }
  if (monitor.runtimeMode) {
    if (!set) {
      return `T3 Code has no defaultRuntimeMode override for project ${monitor.projectId}; threads launched by CLI may not use ${monitor.runtimeMode}. Re-run with --apply-mode or set it in T3 Code.`;
    }
    if (set !== monitor.runtimeMode) {
      return `T3 Code starts project ${monitor.projectId} threads at ${set}, but monitor "${monitor.name}" configures runtimeMode=${monitor.runtimeMode}. Re-run with --apply-mode or update the project mode in T3 Code.`;
    }
    return null;
  }
  if (set === "full-access") {
    return `T3 Code starts project ${monitor.projectId} threads at full-access, which monitor "${monitor.name}" will refuse unless runtimeMode is set to "full-access" (or the project mode is lowered).`;
  }
  return null;
}

/**
 * Pick non-Factory threads that are currently active or actually progressed since `sinceMs`.
 * Ignores settled threads whose `updatedAt` moved without a recent `settledAt` (e.g. DB metadata sweeps).
 */
export function selectActiveThreads(threads, { sinceMs, max = 25 } = {}) {
  const ts = (v) => { const n = Date.parse(v); return Number.isFinite(n) ? n : NaN; };
  const picked = (Array.isArray(threads) ? threads : []).filter((t) => {
    if (!t || isFactoryOwnedThread(t)) return false;
    if (ACTIVE.includes(t.status)) return true;
    const settledAt = ts(t.settledAt);
    if (t.settled) return Number.isFinite(settledAt) && settledAt >= sinceMs;
    const updatedAt = ts(t.updatedAt);
    return Number.isFinite(updatedAt) && updatedAt >= sinceMs;
  });
  const rank = (t) => Math.max(ts(t.settledAt) || 0, ts(t.updatedAt) || 0, ts(t.createdAt) || 0);
  return picked.sort((a, b) => rank(b) - rank(a)).slice(0, max).map((t) => ({
    threadId: String(t.threadId),
    title: String(t.title ?? ""),
    status: String(t.status ?? ""),
    providerInstanceId: String(t.providerInstanceId ?? ""),
    model: String(t.model ?? ""),
    updatedAt: String(t.updatedAt ?? ""),
    settled: Boolean(t.settled),
    settledAt: t.settledAt ? String(t.settledAt) : "",
    itemCount: Number(t.itemCount ?? 0),
  }));
}

/** Read deduplication ledger (JSONL). Missing file returns []. */
export function readLedger(file) {
  if (!file || !existsSync(file)) return [];
  const rows = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    try { const obj = JSON.parse(s); if (isObj(obj)) rows.push(obj); } catch { /* skip corrupt line */ }
  }
  return rows;
}

export const existingFingerprints = (entries) => new Set(entries.map((e) => String(e?.fingerprint ?? "").trim().toLowerCase()).filter(Boolean));

export function appendLedger(file, entries) {
  if (!entries.length) return;
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, entries.map((e) => JSON.stringify(e)).join("\n") + "\n", "utf8");
}

/** Substitute safe template placeholders into a collector command array (no shell). */
export function renderCollectorCommand(cmd, vars) {
  return cmd.map((arg) => arg.replace(/\{(projectPath|inventoryFile|eventsFile|outDir)\}/g, (_, k) => String(vars[k] ?? "")));
}

/** Build the focused, read-only hourly audit prompt for one monitored project. */
export function buildMonitorPrompt({ monitor, activeThreads, inventoryPath = "", eventsPath = "", collectorError = "", ledgerPath = "", knownFingerprints = [], windowStart, windowEnd, workDir }) {
  const threadLines = activeThreads.map((t) =>
    `- \`${t.threadId}\` | ${t.status}${t.settled ? " (settled)" : ""} | ${t.providerInstanceId}/${t.model} | items=${t.itemCount} | updated=${t.updatedAt} | ${t.title}`
  ).join("\n");
  const skipList = knownFingerprints.slice(-40).join(", ") || "none";
  const excluded = monitor.excludePaths.length ? monitor.excludePaths.join(", ") : "none";
  const cadence = (monitor.intervalMinutes ?? 60) === 60 ? "hourly" : `scheduled (every ${formatInterval(monitor.intervalMinutes)})`;
  return `You are running an automated ${cadence} active-thread self-improvement audit for project "${monitor.name}" (${monitor.projectPath}).

WINDOW: ${windowStart} to ${windowEnd}

RULES (STRICT):
1. Load and follow the \`${monitor.skill}\` skill${monitor.skillPath ? ` at ${monitor.skillPath}` : ""}.
2. READ-ONLY AUDIT: Do NOT edit, create, delete, stage, commit, or push any repository or harness file. Do NOT spawn subagents, message other threads, or interfere with running production work. If you need temporary files, write them only in ${workDir} and delete them when you finish.
3. Focus specifically on the active and recently completed T3 Code threads below, looking for concrete, evidence-backed bugs, redundancies, failed tools, broken scripts, and skill improvements.
4. Respect the project's AGENTS.md and QUALITY.md (targeted checks only; default posture is remove or simplify rather than adding new machinery).
5. Never propose changes inside excluded live paths: ${excluded}.
6. Skip any issue already tracked in ${ledgerPath} (known fingerprints: ${skipList}).

ACTIVE / RECENT T3 CODE THREADS (${activeThreads.length}):
${threadLines}

PRE-COLLECTED ACTIVITY DATA:
${inventoryPath ? `- Inventory JSON: ${inventoryPath}\n- Events JSONL: ${eventsPath}` : "- No collector configured; inspect the threads directly via t3_thread_read and local logs."}
${collectorError ? `- Collector failed (treat this as a candidate defect to inspect): ${collectorError}` : ""}

OUTPUT CONTRACT:
Return at most 5 ranked, high-value, verified findings (or an empty list if nothing new and actionable turned up).
End your final reply with ONE fenced \`\`\`json block matching this exact shape:
\`\`\`json
{
  "findings": [
    {
      "fingerprint": "short-stable-slug",
      "title": "Plain-English title of the fix",
      "summary": "What failed, exact evidence (thread/file/line/counts), measured cost, and the no-new-machinery alternative",
      "criterion": "Observable acceptance check that proves the fix worked",
      "fileScope": ["relative/path/to/file"],
      "checks": ["targeted verification command"],
      "message": "Bounded implementation instructions for a Factory package author"
    }
  ]
}
\`\`\`
If there are no new verified findings, end with \`\`\`json\n{"findings":[]}\n\`\`\`.`;
}

/** Extract, validate, deduplicate, and scope-check findings from the audit agent's final reply. */
/**
 * parseMonitorFindings without the throw: an audit reply with no findings block, or one that is not valid JSON, is
 * { ok: false, reason }, so one unreadable reply does not pause the whole monitor tick.
 */
export function tryParseMonitorFindings(threadShowOutput, opts) {
  try { return { ok: true, reason: "", ...parseMonitorFindings(threadShowOutput, opts) }; }
  catch (e) { return { ok: false, reason: String(e?.message ?? e).slice(0, 200), findings: [], skippedDuplicates: [], skippedExcluded: [] }; }
}

export function parseMonitorFindings(threadShowOutput, { knownFingerprints = new Set(), excludePaths = [] } = {}) {
  const reply = /\[(user|assistant)\]/.test(threadShowOutput) ? lastReply(threadShowOutput) : String(threadShowOutput ?? "");
  const blocks = [...reply.matchAll(/```json\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  if (blocks.length === 0) throw new Error("monitor audit reply contained no JSON findings block");
  const parsed = JSON.parse(blocks.at(-1));
  if (!isObj(parsed) || !Array.isArray(parsed.findings)) throw new Error("monitor audit JSON must contain a findings array");
  const seen = new Set([...knownFingerprints].map((f) => String(f).toLowerCase()));
  const findings = [], skippedDuplicates = [], skippedExcluded = [];
  for (const item of parsed.findings) {
    if (!isObj(item)) continue;
    const fp = String(item.fingerprint ?? "").trim().toLowerCase();
    if (!FINGERPRINT.test(fp)) continue;
    if (seen.has(fp)) { skippedDuplicates.push(fp); continue; }
    const title = String(item.title ?? "").trim();
    const summary = String(item.summary ?? "").trim();
    const criterion = String(item.criterion ?? "").trim();
    const message = String(item.message ?? "").trim();
    const scope = Array.isArray(item.fileScope) ? item.fileScope.map((s) => String(s).trim()).filter(Boolean) : [];
    const checks = Array.isArray(item.checks) ? item.checks.map((s) => String(s).trim()).filter(Boolean) : [];
    if (!title || !summary || !criterion || !message || scope.length === 0 || scope.some((p) => !safeRelPath(p))) continue;
    if (excludePaths.length > 0 && overlaps(scope, excludePaths)) { skippedExcluded.push(fp); continue; }
    seen.add(fp);
    findings.push({ fingerprint: fp, title, summary, criterion, fileScope: scope, checks, message });
  }
  if (!findings.length && parsed.findings.length > skippedDuplicates.length + skippedExcluded.length) throw new Error("The audit returned only invalid findings. Check the audit reply and retry.");
  return { findings, skippedDuplicates, skippedExcluded };
}

/** Turn verified monitor findings into a Factory start payload (pauses at gate-plan for owner approval). */
export function buildMonitorGoalPayload({ monitor, findings, nowMs = Date.now() }) {
  if (!findings.length) throw new Error("cannot build a Factory goal with zero findings");
  const goalId = goalIdFor(`mon-${monitor.name}`, nowMs);
  const allScope = [...new Set(findings.flatMap((f) => f.fileScope))];
  const cadenceTitle = (monitor.intervalMinutes ?? 60) === 60 ? "Hourly" : `Scheduled (${formatInterval(monitor.intervalMinutes)})`;
  const payload = {
    projectPath: monitor.projectPath,
    projectId: monitor.projectId,
    goalId,
    goal: `${cadenceTitle} self-improvement (${monitor.name}): ${findings.map((f) => f.title).join("; ").slice(0, 220)}`,
    criteria: findings.map((f) => f.criterion),
    baseBranch: monitor.baseBranch,
    fileScope: allScope,
    packages: findings.map((f, i) => ({
      id: `pkg-fix-${i + 1}`,
      title: f.title,
      message: `${f.message}\n\nEvidence from hourly active-thread monitor (${f.fingerprint}):\n${f.summary}`,
      criterion: `AC-${i + 1}`,
      fileScope: f.fileScope,
      checks: f.checks,
    })),
    provider: monitor.provider,
    model: monitor.model,
    modelOptions: [...monitor.modelOptions],
  };
  if (monitor.parentTitle) payload.parentTitle = monitor.parentTitle;
  if (monitor.parentThread) payload.parentThread = monitor.parentThread;
  if (monitor.runtimeMode) payload.runtimeMode = monitor.runtimeMode;
  return payload;
}

/** Format a human-readable Markdown proposal file for audit records and propose-only mode. */
export function formatProposalsMarkdown({ monitor, activeThreads, findings, nowIso }) {
  const lines = [
    `# Hourly Self-Improvement Proposals (${monitor.name})`,
    ``,
    `- Checked at: ${nowIso}`,
    `- Project: ${monitor.projectPath}`,
    `- Active/recent threads inspected: ${activeThreads.length}`,
    `- New verified findings: ${findings.length}`,
    ``,
  ];
  findings.forEach((f, i) => {
    lines.push(`## ${i + 1}. ${f.title} (\`${f.fingerprint}\`)`);
    lines.push(``);
    lines.push(`- **File scope:** ${f.fileScope.map((p) => `\`${p}\``).join(", ")}`);
    lines.push(`- **Acceptance criterion:** ${f.criterion}`);
    if (f.checks.length) lines.push(`- **Checks:** ${f.checks.map((c) => `\`${c}\``).join("; ")}`);
    lines.push(``);
    lines.push(f.summary);
    lines.push(``);
    lines.push(`**Proposed task:** ${f.message}`);
    lines.push(``);
  });
  return lines.join("\n");
}
