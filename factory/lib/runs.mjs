import { describeFailure, runFailure } from "./recovery.mjs";
import { redact } from "./evidence.mjs";
// Factory status report (F-304): one Markdown page of the Factory's workflow runs, read from `t3 workflow`.
// Read-only and on demand; it is not a live page (PRD row 18 stands for that).

const FACTORY = /^factory(-|$)/;
const line = (r) => `- \`${r.runId.slice(0, 8)}\` ${r.workflow}: ${String(r.title ?? "").replace(/\s+/g, " ").slice(0, 120)}`;
const when = (r) => String(r.endedAt ?? r.updatedAt ?? r.startedAt ?? "").slice(0, 16).replace("T", " ");

/**
 * runs: `t3 workflow list --json`; skipped: the same with `--status skipped`; questions: `t3 workflow questions --json`.
 * Groups the Factory's runs into what needs the owner, what is running or paused, what was skipped and why, and what ended.
 */
export function formatRunsReport({ runs = [], skipped = [], questions = [], nowIso }) {
  const mine = runs.filter((r) => FACTORY.test(String(r.workflow)));
  const ids = new Set(mine.map((r) => r.runId));
  const asks = questions.filter((q) => ids.has(q.runId) || /^factory\./.test(String(q.kind ?? q.request?.kind ?? "")));
  const by = (s) => mine.filter((r) => r.status === s);
  const ended = mine.filter((r) => ["completed", "cancelled"].includes(r.status)).slice(0, 15);
  const known = ["running", "waiting", "paused", "completed", "stopped", "cancelled", "skipped"];
  const other = mine.filter((r) => !known.includes(r.status));
  const skips = skipped.filter((r) => FACTORY.test(String(r.workflow))).slice(0, 15);
  const section = (title, rows, fmt, empty = "None.") => [`## ${title} (${rows.length})`, "", ...(rows.length ? rows.map(fmt) : [empty]), ""];
  const recovery = (r) => {
    const q = asks.find((a) => a.runId === r.runId);
    const worker = r.steps?.findLast((s) => s.threadId)?.threadId;
    const target = q ? `[Open question](#question-${r.runId})` : worker ? `Worker: \`t3 thread show ${worker}\`` : `Run: \`t3 workflow show ${r.runId}\``;
    return `${line(r)}\n  - ${describeFailure(runFailure(r))} ${target}${r.historyUnavailable ? " Step history unavailable." : ""}`;
  };
  return redact([
    "# Factory status", "", `Read at ${nowIso}. Answer questions in T3 Code (Cmd+K or Ctrl+K, then Open workflows, Needs you) or with \`t3 workflow signal\`.`, "",
    // A question as `t3 workflow questions --json` gives it: { runId, name, kind, request: { title, choices }, askedAt }.
    ...section("Needs you", asks, (q) => `- \`${String(q.runId).slice(0, 8)}\` ${q.name ?? ""} (${q.kind ?? q.request?.kind ?? "question"}): ${String(q.request?.title ?? "").replace(/\s+/g, " ").slice(0, 200)}${q.request?.choices?.length ? ` [${q.request.choices.join(" / ")}]` : ""} <a id="question-${q.runId}"></a>`),
    ...section("Running or waiting", [...by("running"), ...by("waiting")], (r) => `${line(r)} (since ${String(r.startedAt ?? "").slice(0, 16).replace("T", " ")})`),
    ...section("Paused, needs a resume", by("paused"), recovery),
    ...section("Stopped", by("stopped"), recovery),
    ...section("Skipped, and why", skips, (r) => `- ${when(r)} ${r.workflow}: ${String(r.detail ?? "no reason given").replace(/\s+/g, " ").slice(0, 200)}`),
    ...(other.length ? section("Other states", other, (r) => `${line(r)}: ${r.status}${r.detail ? ` (${String(r.detail).replace(/\s+/g, " ").slice(0, 200)})` : ""}`) : []),
    ...section("Ended", ended, (r) => `${line(r)}: ${r.status} ${when(r)}${r.result ? `\n  - ${String(typeof r.result === "string" ? r.result : JSON.stringify(r.result)).replace(/\s+/g, " ").slice(0, 200)}` : ""}`),
  ].join("\n")).text;
}
