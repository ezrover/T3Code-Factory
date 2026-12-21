# Self-improvement and records

## Self-improvement

Each run that used agents ends with a review of the Factory itself, unless `improvement.enabled` is false.

- **Who reviews.** A second model chosen by the authors' provider from `improvement.reviewers`. By default, Codex reviews Claude and Antigravity runs, and Claude reviews Codex runs, at medium effort.
- **What it does.** It reads only that run's threads, fixes what it finds anywhere in the Factory repository, and commits on `factory/improve/<goal>-<time>`.
- **When a fix lands.** Only if it leaves nothing open and the Factory's `improvement.testCommand` passes is it merged into the Factory's default branch and reinstalled.
- **When it fails.** You're asked at `gate-improve-<n>`. The question gives the reason, including T3 Code's own error when the reviewer's thread died (a usage limit, for example). In that case the Factory moves to the next reviewer in the fallback chain by itself. You can also choose **Retry with another reviewer**, or **Skip**.

The Factory repository must be a T3 Code project. A cancelled run has no review.

## What the Factory writes

**In your project:**
- **Records:** `<factoryFolder>/<goal>/` holds:
  - the plan (`plan-R1.json`) and the baseline (`baseline.json`);
  - each package's records, candidate, evidence and verification reports;
  - your decisions (`decision-*.json` and `decisions.jsonl`);
  - a readable run log (`run-<run id>.log`): what started, each agent's thread, every question and answer, and how the run ended;
  - `delivery-report.json` for an accepted run.

  The folder is added to `.git/info/exclude` and committed to the hidden ref `refs/factory/<goal>/records`, which is never merged or pushed.
- **Large evidence:** files over `evidence.maxFileMB` stay in `.git/factory-evidence/<goal>/`, linked by hash.
- **Git:** the branch `factory/<goal>/main`, the hidden refs `refs/factory/<goal>/{tip,round,records}`, and the merge commit on your base branch.
- **Monitor:** `.agents/factory-monitor/ledger.jsonl` (or the monitor's `ledgerFile`), and beside it `monitor-<name>/` with its proposals, which git ignores.

**In your home folder:**
- The workflows in `~/.t3/workflows`.
- The project's `defaultRuntimeMode` in `~/.t3/userdata/settings.json`, written by `setup --project-id`, `start.mjs` and `monitor.mjs add --apply-mode`.
- The Factory reads T3 Code's usage cache and thread database, and never writes to them.

**In the Factory repository:** self-improvement branches, `factory/improve/*`, which are deleted after they merge, and session notes in `.git/factory-sessions/`.

## Limits of standalone

1. **No new T3 Code screens.** There's no sidebar group, Factory tab, live status page or approve-button card. Use **Needs you**, the approval threads, and `node factory/runs.mjs`. Each question carries its own summary.
2. **Any Full access session can answer a question**, and the answer is only labelled with the client. A command-line session at Full access can approve its own plan.
3. **Agent threads are tracked by the Factory** (a request-id token in the thread title), and T3 Code doesn't replay them. A launch whose reply is lost, and that leaves no tagged thread, pauses for you instead of retrying.
4. **No hard stop.** Stock T3 Code can only interrupt threads that need approval for every action. Cancelling stops the run and lists the threads still running for you to stop.
5. **Same-provider verification** shares the authors' blind spots, so every such verdict is labelled self-review. Use `verification.crossFamily` to verify with another provider.
6. **Runs advance only while this computer is awake and T3 Code is running.** Records can't be read through the Factory while Workflows is off.
7. **The runtime-mode check can't close a race** between checking the mode and the thread starting. If a Full access thread appears anyway, the package is marked failed and you're told.
