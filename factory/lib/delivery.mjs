// The run's records on their own branch, and the delivery report that closes an accepted run.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { redact } from "./evidence.mjs";
import { outputPath } from "./files.mjs";
import { git, insideReal, isAncestor, readSettingsFromDefaultBranch } from "./git.mjs";

/** Where one run's readable log is kept: <records folder>/<goal>/run-<run id>.log. */
const runLogPath = (repo, folder, goal, runId) => join(repo, folder, goal, `run-${String(runId).replace(/[^a-z0-9-]/gi, "").slice(0, 16)}.log`);

/** Append one timestamped line. A replayed step passes the same key and adds nothing. Without `folder` the project's settings name it. */
export function runLog({ repo, folder, goal, runId, key, text }) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(goal)) return "";
  const file = runLogPath(repo, folder ?? readSettingsFromDefaultBranch(repo).factoryFolder, goal, runId);
  if (!insideReal(repo, file)) throw new Error("run log escapes the repository");
  outputPath(repo, file);
  mkdirSync(join(file, ".."), { recursive: true });
  if (!existsSync(file) || !readFileSync(file, "utf8").includes(` [${key}] `))
    appendFileSync(file, `${new Date().toISOString()} [${key}] ${redact(String(text)).text.replace(/\s+/g, " ").slice(0, 600)}\n`);
  return file;
}

/**
 * Commit the goal's records to the hidden ref refs/factory/<goal>/records: never a branch, never merged, so the owner's
 * working copy of the same files cannot block a merge. Uses its own index: no checkout and nothing staged.
 */
export function saveRecords({ repo, folder, goal, baseBranch, message }) {
  const path = `${folder}/${goal}`;
  if (!existsSync(join(repo, path))) return { saved: false };
  const ref = `refs/factory/${goal}/records`;
  let parent;
  try { parent = git(repo, "rev-parse", "--verify", "--quiet", ref); } catch { parent = ""; }
  const from = parent || git(repo, "rev-parse", baseBranch);
  const dir = mkdtempSync(join(tmpdir(), "fac-rec-"));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, "index"), GIT_AUTHOR_NAME: "Factory", GIT_AUTHOR_EMAIL: "factory@local", GIT_COMMITTER_NAME: "Factory", GIT_COMMITTER_EMAIL: "factory@local" };
    const run = (...args) => execFileSync("git", args, { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
    run("read-tree", from);
    run("add", "-f", "-A", "--", path);
    const tree = run("write-tree");
    if (tree === git(repo, "rev-parse", `${from}^{tree}`)) return { saved: false };
    const commit = run("commit-tree", tree, "-p", from, "-m", `factory: records for ${goal}: ${message}`);
    git(repo, "update-ref", ref, commit, parent || "0".repeat(40));
    return { saved: true, commit };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/**
 * F-708: "done" is signals that must agree: every package's author finished and was verified, every package was then
 * merged into the goal branch (none refused), every criterion has a passing verdict, the goal merged with the current
 * base passed its integration check (F-409), and (when the run says it merged) the commit is really on the base branch.
 */
export function completionSignals({ repo, baseBranch, tip, mergedIntoBase, candidates, verdicts, packageCount, criteriaCount = 0, mergedIds = null, refused = 0, integration = "" }) {
  const authorsDone = candidates.length === packageCount && candidates.every((c) => c.verified);
  const allMerged = mergedIds === null ? true : refused === 0 && mergedIds.length === packageCount;
  const criteria = Array.from({ length: criteriaCount }, (_, i) => `AC-${i + 1}`);
  const missing = criteria.filter((c) => !verdicts.some((v) => v.criterion === c));
  const verifiersPass = verdicts.length > 0 && missing.length === 0 && verdicts.every((v) => v.verdict === "pass");
  const integrationClean = String(integration).trim() !== "" && !String(integration).startsWith("integration test failed");
  const onBase = mergedIntoBase ? isAncestor(repo, tip, `refs/heads/${baseBranch}`) : null;
  const disagreements = [
    ...(authorsDone ? [] : [`${candidates.filter((c) => c.verified).length} of ${packageCount} package(s) verified`]),
    ...(allMerged ? [] : [`${mergedIds?.length ?? 0} of ${packageCount} package(s) merged into the goal branch, ${refused} refused`]),
    ...(verifiersPass ? [] : [`verdicts: ${verdicts.map((v) => `${v.criterion}=${v.verdict}`).join(", ") || "none"}${missing.length ? `; no verdict for ${missing.join(", ")}` : ""}`]),
    ...(integrationClean ? [] : [String(integration).trim() || "no integration result recorded"]),
    ...(onBase === false ? [`reported merged, but ${String(tip).slice(0, 12)} is not on ${baseBranch}`] : []),
  ];
  return { authorsDone, allMerged, verifiersPass, integrationClean, onBase, agree: disagreements.length === 0, disagreements };
}

/** The DeliveryReport record: what was asked, what was accepted, what is known to be limited, and how to undo it. */
export function deliveryReport({ goal, criteria, verdicts, candidates, integration, limitations, mergeCommit, baseBranch, goalBranch, release, completion }) {
  return {
    ...(completion ? { completion } : {}),
    reportId: `rep-${goal}`.slice(0, 44),
    requirementTrace: criteria.map((text, i) => ({ requirement: `FR-${i + 1}`, criterion: `AC-${i + 1}`, text, verdicts: verdicts.filter((v) => v.criterion === `AC-${i + 1}`).map((v) => v.verdict) })),
    acceptedCandidates: candidates.filter((c) => c.verified).map((c) => ({ package: c.id, commit: c.candidateCommit })),
    integrationResult: integration,
    limitations,
    rollbackPlan: mergeCommit ? `git revert -m 1 ${mergeCommit} on ${baseBranch}` : `${baseBranch} was not changed; the work is on ${goalBranch}`,
    releaseDecision: release,
  };
}

export function settleCandidate({ candidate, tip, outside, evidence, settingsChanged }) {
  if (candidate !== tip) return { status: "incomplete", reason: "branch moved after verification", rollback: false };
  const reason = evidence ? `evidence check failed (${evidence})`
    : settingsChanged ? "changes .factory.json; refused (F-205)"
    : outside.length ? `out of scope: ${outside.slice(0, 3).join(", ")}${outside.length > 3 ? " (+" + (outside.length - 3) + " more)" : ""}` : "";
  return { status: reason ? "incomplete" : "verified", reason, rollback: Boolean(reason) };
}

export function acceptanceDecision(facts, intoBase) {
  const signals = completionSignals({ ...facts, mergedIntoBase: false });
  return { merge: Boolean(intoBase && signals.agree), publish: signals.agree, reasons: signals.disagreements };
}
