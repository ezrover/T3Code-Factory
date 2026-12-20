// Verification rules (F-401..F-406, F-209). Verifier launches go through lib/agents.mjs launchPackage.
import { checkEntry } from "./evidence.mjs";

export const SIGNALS = ["rerun-gates", "live-surface", "diff-audit"];

/** F-401: a verifier must be a fresh thread: never the author's thread, and never one reused across candidates. */
export function assertFreshVerifier({ authorThread, verifierThread, usedVerifierThreads = [] }) {
  if (!verifierThread) throw new Error("no verifier thread");
  if (verifierThread === authorThread) throw new Error("the verifier is the author's thread; verification must be independent");
  if (usedVerifierThreads.includes(verifierThread)) throw new Error("the verifier thread was already used for another candidate");
}

/**
 * F-406 / F-405: combine verifier results for one criterion on one candidate commit.
 * results: [{ role, outcome: pass|fail|inconclusive, candidateCommit, evidence: [entry] }]
 * Any fail -> fail. A pass needs >= 2 distinct signals, all on the same commit, with intact evidence; one signal -> partial.
 */
export function judge({ candidateCommit, results, goalDir }) {
  if (results.some((r) => r.outcome === "fail")) return { verdict: "fail", blocksMerge: true, reason: "a verifier failed it" };
  const stale = results.filter((r) => r.candidateCommit !== candidateCommit);
  if (stale.length) return { verdict: "inconclusive", blocksMerge: true, reason: `${stale.length} result(s) are for a different commit` };
  for (const r of results) for (const e of r.evidence ?? []) {
    const c = checkEntry(goalDir, e); if (!c.ok) return { verdict: "inconclusive", blocksMerge: true, reason: `evidence ${e.path}: ${c.reason}` };
  }
  const signals = new Set(results.filter((r) => r.outcome === "pass" && (r.evidence ?? []).length > 0).map((r) => r.role).filter((r) => SIGNALS.includes(r)));
  if (signals.size >= 2) return { verdict: "pass", blocksMerge: false, signals: [...signals], reason: "independent signals agree" };
  if (signals.size === 1) return { verdict: "partial", blocksMerge: true, reason: `only one signal (${[...signals][0]}); a pass needs two` };
  return { verdict: "inconclusive", blocksMerge: true, reason: "no passing signal" };
}

/** F-209: files changed outside the plan's file scope. scope entries are path prefixes; settings file is always excluded. */
export function outOfScope(changedFiles, scope, settingsPath = ".factory.json") {
  const norm = (p) => p.replaceAll("\\", "/").replace(/^\.\//, "");
  return changedFiles.map(norm).filter((f) => f === settingsPath || !scope.map(norm).some((s) => f === s || f.startsWith(s.endsWith("/") ? s : s + "/")));
}
