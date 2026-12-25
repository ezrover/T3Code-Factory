// One round of one package on the goal branch: author, optional cleaner, verifiers, then keep the work or undo it
// (F-204, F-205, F-209, F-213, F-401..F-407). Plain async functions; factory.ts makes each one a durable step.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { findLaunched, lastReply, launchPackage, requestId, threadText } from "./agents.mjs";
import { settleCandidate } from "./delivery.mjs";
import { brokenEvidence, collectEvidence, redact } from "./evidence.mjs";
import { outputPath } from "./files.mjs";
import { assertSingleBranch, enterBranch, git, goalBranch, isAncestor, pinGoalRef, requireGoalTip, restoreGoalBranch, trackedDirty, writeGoalRecord } from "./git.mjs";
import { changedFiles, changedSettings } from "./merge.mjs";
import { authorPrompt, cleanerPrompt, kickoff } from "./roles.mjs";
import { SIGNALS, judge, outOfScope } from "./verify.mjs";
import { correctionReports, runVerifiers, stopBeforeVerify } from "./verifyflow.mjs";

/**
 * The rounds of one approved goal. `goal` is the start payload, `plan` the plan step's result, `cfg` the run's settings.
 * Returns roundOf(pkg, { round, cycle, start, criterion }), where start is the tip the package began on.
 */
export function goalRounds({ goal, plan, cfg, author, verifier, runCli, skillsDir, settleMs }) {
  const repo = goal.projectPath, goalId = goal.goalId, branch = goalBranch(goalId);
  const goalDir = () => outputPath(repo, plan.folder, goalId);
  const record = (file, type, data) => writeGoalRecord(repo, plan.folder, goalId, file, type, data, goal.projectId);
  const threads = { runCli, goal: goalId, wait: true, approvedMode: plan.mode, report: goal.parentThread, settleMs };

  /**
   * Every thread of a goal runs in the project's own checkout, on the one goal branch, one after another. The checkout is
   * put on the branch, whose tip must be `tip`, before a launch; afterwards no worktree or second branch may have appeared.
   */
  async function launchOnBranch({ tip, pkg, attempt, ...launch }) {
    if (!(await findLaunched(runCli, requestId(goalId, pkg, attempt)))) {
      requireGoalTip(repo, goalId, tip);
      enterBranch(repo, branch);
    }
    const out = await launchPackage({ ...threads, ...author, pkg, attempt, ...launch });
    assertSingleBranch(repo, branch);
    if (!out.threadId) throw new Error(String(out.skipped ?? "no thread"));
    return { ...out, threadId: String(out.threadId) };
  }

  return function roundOf(pkg, { round, cycle, start, criterion }) {
    const tag = cycle === 1 ? `r${round}` : `c${cycle}r${round}`;
    const attempt = cycle === 1 ? round : tag;
    const name = `${pkg.id}-${tag}`;
    const checks = [...(pkg.checks ?? [])];
    const rid = requestId(goalId, pkg.id, attempt);
    // A package without its own scope is held to the goal's.
    const scope = [...(pkg.fileScope?.length ? pkg.fileScope : goal.fileScope ?? [])];
    const recordPackage = (status, threadId) => record(`${name}.json`, "WorkPackage", {
      packageId: pkg.id, planRevision: "R1", criterionIds: [criterion], dependencies: pkg.dependencies ?? [], fileScope: pkg.fileScope ?? [], status, requestId: rid, ...(threadId ? { threadId } : {}),
    });
    const recordCandidate = (commit, authorThread) => record(`${name}-candidate.json`, "Candidate", {
      candidateId: `cand-${name}`, packageId: pkg.id, baseCommit: start, candidateCommit: commit, authorThread, settledAt: new Date().toISOString(),
    });

    /** Launch the author on `tip`. Returns { threadId, commit }. */
    async function write(tip, { ownerNote, reason, reports }) {
      recordPackage("pending");
      const { threadId } = await launchOnBranch({
        tip, pkg: pkg.id, attempt, label: pkg.title,
        message: kickoff(skillsDir, "author") + authorPrompt({ message: pkg.message, checks, round, ownerNote, reason, reports }),
      });
      const left = trackedDirty(repo);
      if (left) throw new Error(`the author left uncommitted changes in the checkout; nothing was discarded. Commit or stash them, then retry:\n${left.slice(0, 300)}`);
      const commit = git(repo, "rev-parse", branch);
      recordPackage("candidate", threadId);
      recordCandidate(commit, threadId);
      return { threadId, commit };
    }

    /** Launch the cleaner on the author's commit. Returns { threadId, commit }; an empty threadId when none was started. */
    async function clean(written) {
      // F-213: an author who listed open items has failed this round already; cleaning that work is wasted.
      if (stopBeforeVerify(await threadText(runCli, written.threadId))) return { threadId: "", commit: written.commit };
      const { threadId } = await launchOnBranch({
        tip: written.commit, pkg: `${pkg.id}-clean`, attempt, label: `Clean ${pkg.id}`, message: kickoff(skillsDir, "cleaner") + cleanerPrompt({ base: start }),
      });
      const commit = git(repo, "rev-parse", branch);
      if (!isAncestor(repo, written.commit, commit)) throw new Error("the cleaner dropped the author's commit; inspect the branch before resuming");
      recordCandidate(commit, written.threadId);
      return { threadId, commit };
    }

    /** Copy the verifiers' reports into the goal's evidence and record them. Returns each report's manifest entry. */
    function keepEvidence(results, commit) {
      // Written inside the git folder first: a file over the caps is linked there instead of copied into the repository.
      const drafts = outputPath(resolve(repo, git(repo, "rev-parse", "--git-common-dir")), "factory-evidence", goalId);
      mkdirSync(drafts, { recursive: true });
      const files = results.map((r) => {
        const file = outputPath(drafts, `${name}-${r.role}.txt`);
        writeFileSync(file, redact(r.text).text);
        return file;
      });
      const { entries } = collectEvidence({ goalDir: goalDir(), files, producedBy: `ver-${pkg.id}`, maxFileMB: plan.maxFileMB, maxGoalMB: plan.maxGoalMB });
      files.forEach((file, k) => { if (!entries[k].linked) rmSync(file, { force: true }); });
      record(`${name}-evidence.json`, "EvidenceManifest", {
        manifestId: `evm-${name}`,
        entries: entries.map((e) => ({ path: e.path, sha256: e.sha256, kind: e.kind, producedBy: e.producedBy, capturedAt: e.capturedAt, ...(e.linked ? { linked: true, source: e.source, note: e.note } : {}) })),
      });
      results.forEach((r, k) => record(`${name}-verification-${r.role}.json`, "Verification", {
        verificationId: `ver-${name}-${k + 1}`, candidateId: `cand-${name}`, criterionId: criterion, verifierThread: r.verifierThread, providerFamily: verifier.provider,
        role: r.role, outcome: r.outcome, commandsRun: checks,
        limitations: [...(verifier.provider === author.provider ? ["same provider as the author (self-review)"] : []), `candidate commit ${commit}`], timestamp: new Date().toISOString(),
      }));
      return entries;
    }

    /** Verify the candidate. Returns { verdict, reason, entries, reports }; reports go to the author of a correction round. */
    async function verify(written, candidate) {
      // F-213: an author (or cleaner) whose final reply lists open items has failed already; spend no verifier on it.
      const authorText = await threadText(runCli, written.threadId);
      const stopped = stopBeforeVerify(authorText, candidate.threadId ? await threadText(runCli, candidate.threadId) : "");
      if (stopped) return { verdict: "fail", reason: `the ${stopped.startsWith("## cleaner") ? "cleaner" : "author"} reported deferred or unfinished work; no verifier was started`, entries: 0, reports: stopped };

      // Verifiers read the one checkout, which sits on the candidate commit; any change they make to it fails the round.
      requireGoalTip(repo, goalId, candidate.commit);
      enterBranch(repo, branch);
      const state = () => `${git(repo, "rev-parse", branch)}\n${git(repo, "status", "--porcelain")}`;
      const before = state();
      const results = await runVerifiers({
        ...threads, ...verifier, pkg: pkg.id, attempt, authorThread: written.threadId, candidateCommit: candidate.commit, worktreePath: repo,
        roles: [...SIGNALS.slice(0, Math.max(1, plan.lanes)), ...(cfg.quality.adversary ? ["adversary"] : [])],
        intro: (role) => kickoff(skillsDir, role === "adversary" ? "adversary" : "verifier"),
        goalText: goal.goal, criteria: [...goal.criteria], task: pkg.message, criterion, criterionText: goal.criteria[Number(criterion.slice(3)) - 1], checks,
      });
      // Compared before any record is written, since the goal's own records are files in this checkout.
      const tampered = state() !== before;
      const entries = keepEvidence(results, candidate.commit);
      if (tampered) throw new Error("The checkout changed during read-only verification. Inspect the branch and working files before resuming.");
      assertSingleBranch(repo, branch);

      let { verdict, reason } = judge({ candidateCommit: candidate.commit, results: results.map((r, k) => ({ ...r, evidence: [entries[k]] })), goalDir: goalDir() });
      if (checks.length) {
        const baseline = lastReply(authorText);
        writeFileSync(outputPath(goalDir(), `${name}-baseline.md`), redact(baseline).text);
        if (verdict === "pass" && !/^[\s*#>-]*baseline\**\s*:/im.test(baseline)) { verdict = "fail"; reason = "the author reported no baseline result for the checks"; }
      }
      const reports = verdict === "pass" ? "" : correctionReports(results.map((r) => ({ role: r.role, outcome: r.outcome, text: redact(lastReply(r.text)).text })));
      return { verdict, reason, entries: entries.length, reports };
    }

    /** Keep a verified candidate as the goal's tip, or undo it. Returns why it was refused, or "". */
    function settle(written, candidate) {
      const { status, reason, rollback } = settleCandidate({
        candidate: candidate.commit, tip: git(repo, "rev-parse", branch), evidence: brokenEvidence(goalDir()),
        outside: scope.length ? outOfScope(changedFiles(repo, start, candidate.commit), scope) : [],
        settingsChanged: changedSettings(repo, start, candidate.commit),
      });
      recordPackage(status, written.threadId);
      if (reason && !rollback) throw new Error(`${reason}. Review the branch before resuming.`);
      if (reason) restoreGoalBranch(repo, goalId, start);
      else pinGoalRef(repo, goalId, "tip", candidate.commit);
      return reason;
    }

    /** Undo a candidate that no round could verify. */
    function undo(candidate) {
      requireGoalTip(repo, goalId, candidate.commit);
      restoreGoalBranch(repo, goalId, start);
    }

    return { write, clean, verify, settle, undo };
  };
}
