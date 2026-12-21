# Tasks

Standalone Factory. Plan: `PLAN.md`. Spec: `SPEC.md`. No ticket starts before the Codex review of the plan. Tickets 01 to 04 are the only ones planned in detail; later tickets are filled just in time.

## 01-test-harness
Status: done 2026-12-07: isolation, CLI and Replay proved (`PLAN.md` §6). The MCP client check is moot: the Factory uses the CLI
Type: task
Blocked by: none
Plan task: P0-1. Prove isolation first, before any workflow runs: a throwaway T3 Code server with its own home, Workflows on and the Replay provider (S-B1, S-B3), where the server, the `t3` CLI and an MCP client all reach the same disposable instance and see a record unique to it, no live settings, workflow definitions or credentials are read, and the live `~/.t3/userdata` hash is unchanged. Do not use the development launcher path that seeds from the live database. The decisive isolation check is to run with the live `~/.t3` made unreadable and see everything still pass. Then run one sample workflow and assert its records (S-B2).

## 02-code-step-thread-and-recovery-spikes
Status: done 2026-12-07: S-A1, S-A2, S-A7, S-A10; S-A3 and S-A12 usage moot (PRD row 17); S-A11 is tracked in ticket 15
Type: task
Blocked by: 01
Plan task: P0-2. S-A1 (git and `t3` CLI both run from steps), S-A2 (visible thread opened from the project's list), S-A3 and S-A3b (status, result, usage incl. `otherUsage`, interrupt, cadence on a real provider turn too), S-A7 (authenticated route and capability matrix), S-A10 (lost launch reply, restart, one thread, Stop all interrupts it), S-A11 (quota recovery or recorded unverified), S-A12 (real-provider route for usage, unverified is not unsupported). Record each result in `PLAN.md` §6 with command, output and affected decision.

## 03-gate-reload-status-spikes
Status: done 2026-12-07: S-A4, S-A5, S-A9; S-A6 and S-A8 negative (PRD row 18); gates answered on the desktop app in the pilots. Phone alerts are stock T3 Code and not a Factory requirement
Type: task
Blocked by: 01
Plan task: P0-3. S-A4 (Needs you shows links and choices; phone delivery verified or unverified), S-A5, S-A6 (a page displayed and then updated in the app), S-A8, S-A9 (record restart or no restart and write the README update instruction).

## 04-spike-verdict
Status: done 2026-12-07 with partials (PLAN 6); owner decisions: PRD rows 17 and 18
Type: task
Blocked by: 02, 03
Plan task: P0-4. Write S-C1. Any negative result goes to the owner for a decision before ticket 05; nothing is substituted automatically.

## 05-install-and-layout
Status: done 2026-12-07: F-101, F-102 (`workflowsOffMessage`), F-110, Q-2; README walkthrough run on a clean home (install, uninstall leaves no file)
Follow-up: new-project `setup` initializes policy and optionally configures the T3 project mode (F-101.S2). The standalone setup guide is `../INSTALL.md`.
Type: task
Blocked by: 04
Plan task: P1-1.

## 06-settings-and-records
Status: done 2026-12-07: F-103 settings (6 tests), F-105 and F-109 eleven record types plus requirement (5 tests), F-106 movable folder via `factoryFolder`
Type: task
Blocked by: 04
Plan task: P1-2.

## 07-branch-worktree-helper
Status: done 2026-12-07 for F-104, F-107 (goal branch, own-worktree removal, never deletes branches) and F-108 (4 tests with real git). Package worktrees are made by T3 (S-A13 result)
Type: task
Blocked by: 06
Plan task: P1-3.

## 08-entry-workflow-and-gates
Status: done 2026-12-07: F-201 to F-203 and gates plan, accept, push, release verified in a real T3 run (`in-t3-phase2.mjs`, 14 checks)
Type: task
Blocked by: 05, 06
Plan tasks: P2-1, P2-2.

## 09-agent-launcher-and-stop
Status: done 2026-12-07: F-204 (including the unclear-launch question), F-205, F-206, F-207, F-208 (parallel batches and dependency bases verified in `in-t3-allpass.mjs`); S-A13 run once (`in-t3-launch.mjs`)
Type: task
Blocked by: 07, 08
Plan tasks: P2-3, P2-4, P2-5.

## 10-goal-form-and-gate-summaries
Status: done 2026-12-07: goal form is the start payload documented in the README; gate summaries carry plan, merge and verdict text
Type: task
Blocked by: 09
Plan task: P3-1 (status page dropped, PRD row 18; acceptance: start a goal and answer a summarized stock question).

## 11-verification-evidence
Status: done 2026-12-07: F-401 to F-406, including the all-pass merge path in a real server with a scripted test agent
Type: task
Blocked by: 09
Plan task: P4-1.

## 12-provider-continuity
Status: done 2026-12-07: F-504 holds (the Factory passes one provider through, never switches)
Type: task
Blocked by: 09, 04
Plan task: P5-1 (F-504).

## 13-harness
Status: done 2026-12-07: F-601 to F-604 and F-605 (`lib/harness.mjs`, `lib/proposals.mjs`, unit-tested; baseline recorded and drift shown at the accept gate in a real run)
Type: task
Blocked by: 08
Plan task: P6-1.

## 14-integration-review-release
Status: done 2026-12-07: F-701 to F-704 verified in a real server with a bare remote and a stand-in `gh`. A pull request on a real forge is not exercised
Type: task
Blocked by: 11, 12, 13
Plan task: P7-1.

## 15-scheduling-long-runs
Status: done 2026-12-07: F-801 to F-804 and F-806 to F-808, with `approve.mjs`. F-805: a second launch adopts the existing thread (unit); a real usage limit has not happened, so T3 Code's resume (S-A11) waits for one
Type: task
Blocked by: 14
Plan task: P8-1.

## 16-pilot-and-docs
Status: Q-1 and Q-3 done (pilot2 and pilot4 ran on Claude Sonnet and were accepted). F-901 done: pilot5 opened a draft pull request
Type: task
Blocked by: 15, 10
Plan task: P9-1.

## 17-monitor-dispatch-json-parse
Status: done 2026-12-09: an unreadable audit reply is reported for that monitor (`tryParseMonitorFindings`), `lastCheckedAt` stays so the threads are audited again, and the tick goes on
Type: bug
Blocked by: none
Found 2026-12-09 while comparing Factory implementations. A live `factory-monitor` run is paused at step `dispatch-<monitor>` with "Expected ',' or '}' after property value in JSON" (the audit reply's last fenced json block did not parse). `parseMonitorFindings` throws on a malformed block, which pauses the whole tick. Decide whether a malformed block should record the failure and skip that monitor (keeping `lastCheckedAt`), and add a unit test with a malformed block.

## 18-improve-failure-reason
Status: done 2026-12-21: a dead thread's refusal carries its provider, model, T3 Code's error (redacted) and snooze time; unit-tested with a failed thread
Type: bug
Blocked by: none
Found 2026-12-09 from a run whose three `improve-*` attempts failed on a provider usage limit. `verifyMode` in `factory/lib/agents.mjs` throws "thread <id> ended as failed; its work is not taken" and drops the thread's last error (title and text), its provider and model, and `snoozedUntil`, so `gate-improve-*` never says why. Carry that error into the thrown message and test it with a failed-thread fixture.

## 19-improve-reviewer-quota-and-fallback
Status: done 2026-12-09: `reviewerChain` falls back across the configured reviewers (commit 896fbcc) and `roomyReviewer` passes over a provider short of its usage reserve
Type: feature
Blocked by: none
Found 2026-12-09 with ticket 18. `improveFactory` launches the one reviewer `improvement.reviewers[<author provider>]` without the F-809 usage check, so a reviewer provider at its limit fails every retry. Decide whether to check its usage first and fall back to another configured cross-family reviewer (a list per author provider), and what the gate says when none has room. Changing the reviewers setting shape is a settings decision (F-103) for the owner.

## 20-improve-retry-reviewer-choice
Status: done 2026-12-09 (commit 896fbcc): `gate-improve-*` offers "Retry with another reviewer". A free-text reviewer name in the reason is still not read
Type: feature
Blocked by: 19
Found 2026-12-09 with ticket 18. `gate-improve-*` in `factory/factory.ts` offers Retry or Skip, and a Retry reason such as "review with opus instead" is ignored: the same reviewer runs again. Offer a retry on another reviewer, or honor a named one, without renaming the existing steps.

## 21-improve-failed-attempt-cleanup
Status: done 2026-12-09: one improvement branch per review and no worktree (ADR-12); a failed or dead review returns the checkout to the base branch and removes an empty branch
Type: bug
Blocked by: none
Found 2026-12-09 with ticket 18; restated 2026-12-09 after ADR-12. Attempts now share one branch, `factory/improve/<goal>-<since>`, and no worktree. When `launchPackage` throws, the reviewer leaves findings open, or the owner answers Skip, `improveFactory` in `factory/lib/improve.mjs` returns without `finish()`, so the Factory checkout stays on that branch. Return to the default branch on every exit path (safe delete only when empty or merged) and test it with real git.

## 26-no-worktrees-one-branch
Status: done 2026-12-09 (6e94d38, ae3d2e8; owner decision, ADR-12). Remove every worktree and per-package branch from the Factory; one branch `factory/<goal>/main` in the project checkout; the merge pauses and asks when it cannot be done; refuse worktrees in code, skills and rules; rewrite the tests that built worktrees. F-107, F-401, F-409, F-705.
Type: task
Blocked by: none.

## 22-monitor-held-finding-never-queued
Status: done 2026-12-21: the monitor holds its audit while a goal is active and keeps held findings out of the ledger (`in-t3-monitor.mjs`)
Type: bug
Blocked by: none
Found 2026-12-09 in the docs audit. In `factory/factory-monitor.ts` (around line 200), a finding held back because its scope overlaps an active goal is still written to the ledger as `proposed`, so later ticks treat it as known and never queue it. Record held findings so they are retried once the overlap clears.

## 23-redundant-scope-overlap-check
Status: done 2026-12-21: `blockOverlap` replaced by `activeGoalReason`, the one-goal rule; F-801 updated
Type: task
Blocked by: none
Found 2026-12-09 in the docs audit. Since ADR-12, `factory.ts` registration refuses any second goal in a project, so `blockOverlap` in `factory-hook.ts`, `factory-recurring.ts` and `factory-monitor.ts` (filtered to the same project) can never decide anything the one-goal rule has not. Remove it or give it a cross-project purpose, and update F-801.

## 24-start-ignores-t3code-home
Status: done 2026-12-21: `start.mjs` refuses when Workflows is off, before any write (it already honored `T3CODE_HOME`); `stop.mjs` and `runs.mjs` take `--base-dir`; one `t3Command` helper serves every command
Type: bug
Blocked by: none
Found 2026-12-09 in the docs audit. `factory/start.mjs` reads `~/.t3` directly (around line 29), ignoring `T3CODE_HOME` (which `monitor.mjs` honors), and never checks `workflowsEnabled` before writing the project mode. `stop.mjs` and `runs.mjs` take no `--base-dir`. Make the home-folder flags consistent across the commands.

## 25-monitor-interval-below-trigger
Status: done 2026-12-21: `monitor.mjs add` refuses an interval under 60 minutes; one stored earlier still loads
Type: bug
Blocked by: none
Found 2026-12-09 in the docs audit. `lib/monitor.mjs` accepts `intervalMinutes` below 60, but `factory-monitor.ts` ticks on `every("1 hour")`, so a shorter interval silently runs hourly. Refuse values under 60 or document the floor in the `add` output (INSTALL.md now states it).

## 27-integration-command-that-edits-tracked-files
Status: done 2026-12-21, owner decision: keep failing and explain. The reason names the files and suggests a check-only command
Type: task
Blocked by: none
Found 2026-12-09. Since the integration check stopped resetting a checkout that changed under it (F-409.S3), an `integrationCommand` that itself rewrites tracked files (a formatter, a generated file) fails every check, because its edits cannot be told from the owner's. The README says the command must not do that. Decide whether to snapshot and compare what the command changed instead.

## 28-intake-more-than-50-ready-issues
Status: done 2026-12-21, owner decision: no paging. When all 50 are refused and more wait, the skip note says to relabel or close some
Type: task
Blocked by: none
Found 2026-12-09. `readyIssues` reads the oldest 50 open issues with the ready label in one GraphQL call. If all 50 are refused (labelled by a stranger, edited after the label), a valid 51st waits until one of them is relabelled or closed. Page the query only if a repository ever gets there.

## 29-design-document-build-script-missing
Status: done 2026-12-21: the script came from the Windows checkout and is tracked in `docs/_src/design/`; the three statements are corrected and the HTML and PDF rebuilt
Type: task
Blocked by: none
Found 2026-12-21. `AGENTS.md` says to rebuild `factory.html` and `factory.pdf` with `.agents/build/build.sh`, but `.agents/` is git-ignored, so a clone has no such script. Three statements in `factory.md` (Concurrency, Project monitor, the traceability row for F-801) still describe the file-scope check removed by ticket 23 and the sub-hourly interval refused by ticket 25; they wait for the script so the three files stay in step.

## 30-commonjs-package-json-above-the-workflows
Status: done 2026-12-21: `install` warns and names the file
Type: bug
Blocked by: none
Found 2026-12-21. A `package.json` with `"type": "commonjs"` (what `npm init` writes) in any folder above the installed workflows, such as the user's home, stops T3 Code loading every workflow: "Cannot use import statement outside a module". The install reports success.

## 31-windows-suite-runner-writes-to-tmp
Status: needs-triage
Type: task
Blocked by: a Windows machine to test on
Found 2026-12-21. `run-all.sh`, `run-isolated.sh`, `proof.mjs` and `nightly.cjs` write logs, a lock and evidence to the system temporary folder. Move them under `.archive/.tmp/`, as `run-local.mjs` does.
