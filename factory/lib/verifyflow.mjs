// Verifier threads (F-401, F-402): fresh visible threads, one per signal, verdict read from the reply's final VERDICT line.
import { lastReply, launchPackage, threadText } from "./agents.mjs";
import { redact } from "./evidence.mjs";
import { assertFreshVerifier } from "./verify.mjs";

/** The verdict must be a line `VERDICT: pass|fail|inconclusive` in the reply. Anything else is inconclusive, never a pass. */
export function parseVerdict(text) {
  const all = String(text); const at = all.lastIndexOf("[assistant]");
  const reply = at >= 0 ? all.slice(at + "[assistant]".length) : all;
  const lines = reply.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const m = /^VERDICT:\s*(pass|fail|inconclusive)$/i.exec(lines[lines.length - 1] ?? "");
  return m ? m[1].toLowerCase() : "inconclusive";
}

/** True when a reply admits deferred or unfinished work: a limits or leftovers heading, or open items other than none. */
export function declaresUndone(text) {
  const all = String(text); const at = all.lastIndexOf("[assistant]");
  const reply = at >= 0 ? all.slice(at + "[assistant]".length) : all;
  return reply.split(/\r?\n/).map((l) => l.replace(/[*#>_]/g, "").trim()).some((l) =>
    /^(limits|limitations|not verified|not done|not checked|deferred|remaining (work|tasks)|follow[- ]ups?|todo)\b\s*(:|$)/i.test(l) || (/^open items\s*:/i.test(l) && !/:\s*none\.?$/i.test(l)));
}

/**
 * F-213: the author's (or cleaner's) own report decides before any verifier is spent. Returns the report to pass to
 * the correction round when the reply lists open items or deferred work, else "" (verification goes ahead).
 */
export function stopBeforeVerify(authorText, cleanerText = "") {
  const t = declaresUndone(authorText) ? authorText : declaresUndone(cleanerText) ? cleanerText : "";
  return t ? `## ${t === authorText ? "author" : "cleaner"}\n${redact(lastReply(t) || String(t)).text.slice(-3000)}` : "";
}

/**
 * What an author sees when a round is not verified: the reports that did not pass (all of them when every report passed
 * but the round still failed), each cut to whole lines from the end, where the evidence and the verdict are.
 */
export function correctionReports(results, limit = 3000) {
  const failing = results.filter((r) => r.outcome !== "pass");
  return (failing.length ? failing : results).map((r) => {
    const lines = String(r.text).split(/\r?\n/);
    let kept = lines.length, size = 0;
    while (kept > 0 && size + lines[kept - 1].length + 1 <= limit) size += lines[--kept].length + 1;
    const body = kept === lines.length ? String(r.text).slice(-limit) : lines.slice(kept).join("\n");
    return `## ${r.role}: ${r.outcome}\n${kept ? "[earlier lines omitted]\n" : ""}${body}`;
  }).join("\n\n");
}

const ROLE_CHECKS = {
  "adversary": "Try to break the change: prove each finding with a run. Report only proven findings, and fail only on one.",
  "rerun-gates": "Run the applicable declared checks and report their commands and results. Inspect changed tests for meaningful assertions; do not repeat the separate live-surface exercise unless the declared checks cannot establish your signal. For documentation-only changes, check the statements against the authoritative source and validate the changed text; do not run unrelated application suites.",
  "live-surface": "Exercise the actual changed surface as its intended consumer would. For documentation, render the changed content and inspect the relevant section. Do not duplicate the gate suite; the rerun-gates verifier owns it. Run a focused check only if needed to establish your distinct signal.",
  "diff-audit": "Inspect the complete candidate diff against the task, tracing affected consumers and looking for omissions or regressions. Do not duplicate the gate suite; the rerun-gates verifier owns it. Run a focused check only if needed to establish your distinct signal.",
};

export const verifierPrompt = ({ goal, goalText = goal, criteria = [], task = "", criterion, criterionText = "", checks = [], role, candidateCommit, branch, worktreePath = "" }) =>
  `The goal: ${goalText}\n${criteria.map((c, i) => `AC-${i + 1}: ${c}`).join("\n")}\n${task ? `The author's task: ${task}\n` : ""}\n` +
  `You are an independent verifier (${role}). Verify criterion ${criterion}${criterionText ? ` ("${criterionText}")` : ""} of goal ${goal} on commit ${candidateCommit}${worktreePath ? ` (read-only candidate checkout at ${worktreePath}; run your checks there without modifying or creating files)` : " (inspect this exact commit read-only via git without modifying files)"}.${checks.length ? ` ${role === "rerun-gates" ? "Checks to run" : "Declared checks (use only if needed for your signal)"}: ${checks.join("; ")}.` : ""} ` +
  `${ROLE_CHECKS[role] ?? "Establish an independent verification signal."} ` +
  `Do not edit files. Account for every changed file within your assigned signal; for live-surface, load or type-check workflow and build files, not only the functions their tests import. ` +
  `Never accept deferred or unfinished work: if the author skipped, postponed or stubbed any part of the task, answer fail. Do not write a limits or follow-up section on a pass. A pass may leave nothing unverified within your assigned signal: if any part of the criterion or any changed file could not be checked for that signal, answer inconclusive and name it. Report evidence, then end with exactly one line: VERDICT: pass, VERDICT: fail or VERDICT: inconclusive.`;

/**
 * Launch one fresh verifier thread per role for a candidate and collect results.
 * Verifiers are read-only and inspect the existing candidate checkout (no extra worktrees or branches).
 * Never reuses the author's thread or a thread already used. Returns [{ role, outcome, verifierThread, text, candidateCommit }].
 */
export async function runVerifiers({ runCli, goal, goalText, criteria, task, pkg, attempt, roles, criterion, criterionText, checks, candidateCommit, branch, worktreePath = "", authorThread, provider, model, modelOptions, approvedMode, report, settleMs = 0, usedVerifierThreads = [], intro = () => "" }) {
  // The verifiers of one candidate run together. All launches settle before an error is raised, so none is left unrecorded.
  const settled = await Promise.allSettled(roles.map(async (role) => {
    const r = await launchPackage({ runCli, goal, pkg: `${pkg}-ver-${role}`, attempt, label: `Verify ${pkg} (${role})`, wait: true, approvedMode, report, settleMs,
      message: intro(role) + verifierPrompt({ goal, goalText, criteria, task, criterion, criterionText, checks, role, candidateCommit, branch, worktreePath }), provider, model, modelOptions });
    return { role, threadId: r.threadId, text: await threadText(runCli, r.threadId) };
  }));
  const failed = settled.find((x) => x.status === "rejected");
  if (failed) throw failed.reason;
  const used = [...usedVerifierThreads];
  return settled.map(({ value }) => {
    assertFreshVerifier({ authorThread, verifierThread: value.threadId, usedVerifierThreads: used }); used.push(value.threadId);
    return { role: value.role, outcome: parseVerdict(value.text) === "pass" && declaresUndone(value.text) ? "inconclusive" : parseVerdict(value.text), verifierThread: value.threadId, text: value.text, candidateCommit };
  });
}
