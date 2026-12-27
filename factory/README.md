# Factory: command and workflow guide

A folder that adds a gated, multi-agent build pipeline to stock T3 Code. To install it and set up a project, follow [INSTALL.md](../INSTALL.md), which also has the full [settings reference](../INSTALL.md#settings-factoryjson) and [automation setup](../INSTALL.md#automation).

- [Commands](#commands)
- [Using the desktop app's CLI](#using-the-desktop-apps-cli)
- [The goal file](#the-goal-file)
- [How a run works](#how-a-run-works)
- [Questions the Factory asks](#questions-the-factory-asks)
- [Branches and merging](#branches-and-merging)
- [When a start is refused or skipped](#when-a-start-is-refused-or-skipped)
- [Stopping a goal](#stopping-a-goal)
- [Self-improvement](#self-improvement)
- [What the Factory writes](#what-the-factory-writes)
- [Limits of standalone](#limits-of-standalone)
- [Tests](#tests)

## Commands

Run these from the Factory checkout. Commands that call T3 Code take `--t3 <path>` when the `t3` on your PATH is too old.

| Task | Command |
|---|---|
| Install or upgrade the workflows | `node factory/install.mjs install [--home <user home>] [--force]` |
| Remove them | `node factory/install.mjs uninstall [--home <user home>] [--force]` |
| Set up a project | `node factory/install.mjs setup --project <repo> [--project-id <id>] [--runtime-mode <mode>] [--agents-repo <folder>]` (see [INSTALL.md](../INSTALL.md#setup)) |
| Start a goal from a thread | `node factory/start.mjs goal.json --thread <thread id> [--t3 <path>] [--base-dir <T3 home>]`. Agents use that thread's provider, model, effort and runtime mode, and report to it. It refuses to start, changing nothing, if Workflows is off. Otherwise it sets the project's runtime mode in T3 Code to match, and warns if `.factory.json` has uncommitted changes. |
| Check a goal offline | `node factory/start.mjs goal.json --check` checks required fields, package dependencies and criterion coverage. It prints the package order without contacting T3 Code or changing settings. It cannot verify provider access, the checkout or packages that planners have yet to write. |
| Start a goal directly | `t3 workflow start factory --input '<goal JSON>' --key <unique key>` |
| See what's waiting for you | `t3 workflow questions`, or **Open workflows → Needs you** in T3 Code |
| Answer a question | `t3 workflow signal '{"choice":"Approve"}' --run <run id> --wait <gate id>`. A choice that needs a reason: `'{"choice":"Reject","reason":"..."}'` |
| One-page status of every run | `node factory/runs.mjs [--out <file>] [--limit <n>] [--t3 <path>] [--base-dir <T3 home>]`. Sections: Needs you, Running or waiting, Paused (with the reason), Skipped (with the reason), Other states, Ended. `--limit` is 100 by default (1–500). |
| Inspect runs | `t3 workflow list [--status skipped]`, `t3 workflow show <run id>` |
| Stop a goal | `t3 workflow cancel <run id> --reason '<why>'`, then `node factory/stop.mjs <goalId> --project <repo> [--folder <records folder>] [--t3 <path>] [--base-dir <T3 home>]` (see [Stopping a goal](#stopping-a-goal)) |
| Approve a recurring or webhook template | `node factory/approve.mjs <template> [--t3 <path>] [--base-dir <T3 home>]` (see [INSTALL.md](../INSTALL.md#recurring-and-webhook-goals)) |
| Manage project monitors | `node factory/monitor.mjs add <config.json> [--apply-mode]`, `list`, `enable <name>`, `disable <name>`, `remove <name>`, `run-now` (see [INSTALL.md](../INSTALL.md#project-monitor)) |
| Judge a proposed change to your rules repository | `node factory/evaluate-proposal.mjs <cases.mjs> --goal-dir <goal records folder> --agents <rules repository>`. Writes `proposals/<name>.json`; exit code 0 means it can be adopted. |
| Run the unit tests | `node --test factory/tests/unit/*.test.mjs` |
| Privacy gate | `node factory/scripts/privacy-gate.mjs --install-hooks` (checks every commit, commit message and push, including PDF text), `--repo` (working tree, history and git identity), `--staged`, `--all-commits` |

T3 home folder: `--base-dir`, then `T3CODE_HOME`, then `~/.t3`. `install` takes `--home <user home>` instead.

## Using the desktop app's CLI

If `t3 workflow --help` fails, the `t3` on your PATH is older than your desktop app. Use the app's own CLI.

- **Windows** (desktop app):
  ```sh
  export ELECTRON_RUN_AS_NODE=1
  APP="$LOCALAPPDATA/Programs/t3code/T3 Code (Nightly).exe"
  BIN="$(cygpath -w "$LOCALAPPDATA")\\Programs\\t3code\\resources\\server.asar\\apps\\server\\dist\\bin.mjs"
  "$APP" "$BIN" workflow questions
  "$APP" factory/start.mjs goal.json --thread <thread id> --t3 "$BIN"
  ```
- **macOS:** `~/.local/bin/t3` provides `t3 workflow`. Otherwise pass `--t3 "/Applications/T3 Code (Nightly).app/Contents/Resources/app.asar/apps/server/dist/bin.mjs"`.

## The goal file

| Field | Required | Meaning |
|---|---|---|
| `projectPath` | yes | The project's folder. |
| `projectId` | yes | Its T3 Code project ID. |
| `goalId` | yes | Lowercase letters, digits and dashes, up to 41 characters. It names the branch `factory/<goalId>/main`. |
| `goal` | yes | What to achieve. |
| `criteria` | yes | One or more acceptance criteria. Packages refer to them as `AC-1`, `AC-2`, and so on. |
| `baseBranch` | yes | The branch to build from and merge into. |
| `provider`, `model` | yes | The authors' model, unless `.factory.json` sets `agents.provider` and `agents.model`. |
| `modelOptions` | no | Model options such as `["effort=high"]`. |
| `packages` | no | The work, in order. Leave it out and planning agents write it. |
| `packages[].id` | yes | `pkg-` followed by lowercase letters, digits and dashes, unique. |
| `packages[].title`, `.message` | yes | A short title, and the instructions for the author. |
| `packages[].criterion` | no | The criterion it satisfies, such as `AC-2`. |
| `packages[].fileScope` | no | Paths it may change. |
| `packages[].checks` | no | Commands that prove it. The author must report a `Baseline:` line (the result before the change) or the package fails. |
| `packages[].dependencies` | no | Package ids that must finish first. No cycles. |
| `requireChecks` | no | Every package must have `checks`. Always on for planner-written packages. |
| `fileScope` | no | Paths the goal as a whole may change. Required in a template that needs a standing approval. |
| `integrationCommand` | no | A command run on your current base branch with the goal merged in, before the acceptance question, such as `npm test`. Its arguments are split on spaces, with no quoting. |
| `remote` | no | The git remote to push to. Without it, there is no push question. |
| `forge` | no | `"gh"` opens a draft pull request with the GitHub CLI after a push. |
| `runtimeMode` | no | The runtime mode you approve for the agents (see [Runtime modes](../INSTALL.md#runtime-modes-and-full-access)). |
| `packageTimeoutMinutes`, `reminderMinutes` | no | Per-goal versions of the `limits` settings. |
| `parentThread`, `parentTitle` | no | The thread that agents report to, and their title prefix. `start.mjs` fills these in. |

## How a run works

The roles and their order follow [pstack](skills/LICENSE)'s poteto mode, using the copy of its skills in `factory/skills`. Every agent is an ordinary thread in your project's sidebar, titled `<your thread's title> - <step>`, which you can open and steer.

1. **Plan.** Each criterion needs a package. An explicit `criterion` names the requirement it covers. Otherwise Factory assigns criteria in dependency order, reusing the last one for any extra packages. If the goal names no packages, `quality.planners` agents restate the goal, trace the code and write packages. With more than one, a judge picks the best plan.
2. **You approve the plan** (`gate-plan`). The question shows the packages, the agents' model, current usage and any warning about this computer (for example: keep it awake).
3. **Build.** Before launching a thread, Factory checks the current project permission mode. For restricted runs, set an explicit project mode at or below the approved level. The closing reviewer uses the separate Factory project, so register that checkout in T3 Code and set its mode too. On `factory/<goal>/main` in your project folder, one author per package, one package after another, in dependency order. Bugs are fixed test-first. An author who lists open items fails the round before any verifier starts.
4. **Clean** (only with `quality.cleanup`). An agent removes slop and needless comments.
5. **Verify.** `verification.swarmLanes` fresh, read-only agents that wrote none of the code rerun the checks, use the changed surface and audit the diff; `quality.adversary` adds one that tries to break it. A pass needs two signals. On a failure, only the failing reports go back to the author for another round, up to `verification.maxRounds`. A package that never passes is rolled back off the branch; its commits stay reachable through a hidden ref.
6. **Integration check.** The goal is merged with your base branch as it is now, on a detached checkout in the project folder, and `integrationCommand` runs there. A conflict counts as a failed check.
7. **You accept** (`gate-accept`). The question shows what was merged and refused, the threads still running, and the integration result. **Reject** with a reason sends every package back to be rebuilt, up to `limits.acceptCycles` times.
8. **Merge.** Factory checks that every criterion has a passing verdict, every package passed verification and joined the goal branch, and integration succeeded. It checks the branch tip against the last verified commit. If the base moved while you decided, Factory checks integration again. Accepting incomplete work saves a report and stops before merge or push.
9. **Push and release** (only with `remote`). `gate-push` pushes the goal branch and, with `forge: "gh"`, opens a draft pull request. `gate-release` records your ship decision and does nothing else: the Factory never marks a pull request ready or merges it.
10. **Report.** An accepted run ends with `delivery-report.json`. It records whether the done signals agree: the authors finished, the verifiers passed, the check against the current base passed, and the commit is on the base branch.
11. **Improve.** A second model reviews the run (see [Self-improvement](#self-improvement)).

Each agent that finishes is reported to the starting thread, and each agent settles its own thread when done.

## Questions the Factory asks

| Gate | Kind | When | Choices |
|---|---|---|---|
| `gate-plan` | `factory.plan` | Before any agent builds | Approve / Reject (reason). An approval is refused as stale if the plan file changed after the question was asked. |
| `gate-launch-<step>` | `factory.launch` | An agent couldn't be started, or its thread can't be found | Retry / Stop (reason) |
| `gate-accept`, `gate-accept-c2`, `-c3`… | `factory.accept` | After verification and the integration check | Accept / Reject (reason) |
| `gate-merge-<n>` | `factory.merge` | Git couldn't merge into the base branch | Retry / Stop (reason). The full git message is shown. Nothing is forced or deleted. |
| `gate-push` | `factory.push` | After a merge, when `remote` is set | Push / Hold (reason) |
| `gate-release` | `factory.release` | After a push | Ship / Hold (reason). Authorizes nothing. |
| `gate-improve-<n>` | `factory.improve` | The self-improvement fix failed or left items open | Retry / Retry with another reviewer / Skip (reason) |

A question left unanswered is asked once more, as `<gate>-reminder`, after `limits.reminderMinutes` (24 hours by default). It then waits with no time limit. With `gates.approvalThread` on, each waiting question also opens a `Needs approval (<gate>): <goal>` thread in the project. If that thread fails to open, check the run log and answer in **Workflows → Needs you**.

## Branches and merging

- **No worktrees, ever.** The Factory never creates a git worktree or starts an agent thread in one, and it refuses to start a goal if a Factory worktree exists.
- **One branch, in place.** All of a goal's packages run on `factory/<goal>/main`, checked out in your project folder. Only one goal can be active in a project, and only one `factory/*` branch can exist in it.
- **Work made during the integration check is kept.** If a tracked file changes or a commit is made in the project folder while the check runs, the check fails and nothing is reset; the message says how to return to your branch. So `integrationCommand` must not rewrite tracked files itself: use a form that only checks, such as a formatter's `--check` option.
- **Your work is safe.** Resolve any extra local branch or linked checkout before starting a goal. A goal won't start, switch branches or run its integration check while tracked files have uncommitted changes. The Factory never stashes or discards them.
- **Merging.** Accepting a complete result merges the goal branch into the base branch with a commit titled `factory: merge factory/<goal>/main`. If git can't merge (a conflict, uncommitted work in the way, a moved base or a failing check), the run stops at `factory.merge` and shows git's full message.
- **Cleanup.** When a goal ends (and wasn't cancelled), `merge.removeBranches` deletes `factory/<goal>/main` and its temporary refs only if its work is already in the base branch. Unmerged work stays: an accepted result that couldn't merge, or a goal that was rejected too often, withdrawn or stopped. The audit history remains at `refs/factory/<goal>/records`. Cancelled runs keep their branch too. A kept branch blocks the next goal in that project until you merge it or delete it yourself.

## When a start is refused or skipped

| Check | Applies to | Result |
|---|---|---|
| Another goal active in the project, or the same `goalId` already active | every start | Refused: "another goal is active in this project". Recurring and webhook starts are skipped before they begin. A monitor in `factory` or `apply` mode holds its audit, and later covers the time it waited. |
| Uncommitted changes to tracked files, a leftover `factory/*` branch, or a Factory worktree | every start | Refused, with the reason |
| An existing goal branch that doesn't come from the base branch | every start | Refused |
| Project runtime mode above the approved mode | every agent launch, and the monitor audit | Launch refused |
| `verification.crossFamily: require` with the verifier on the authors' provider | every start | Refused |
| Working window closed | recurring, webhook, intake | Skipped |
| Standing approval missing, changed, too old, or the base changed outside its scope | recurring, webhook | Skipped; a stale approval is deleted |
| Uncommitted changes to tracked files, a `factory/*` branch, or a Factory worktree in the project folder | recurring, webhook, intake | Skipped before anything is claimed or started, so an issue is never left claimed |
| You worked in the project within `limits.ownerIdleMinutes` | recurring, webhook, intake | Skipped |
| A provider below its usage reserve (`limits.quotaReservePercent`): authors, verifiers and the closing reviewer | recurring, webhook, intake | Skipped |
| The monitor's provider below its usage reserve | monitor | Held. The next audit covers the time it waited. |
| A self-improvement reviewer below its usage reserve | the closing review | The next reviewer in the chain runs instead |
| Manual starts | — | Never held for usage; the plan question shows current usage, including the closing reviewer's |

A skipped start isn't queued. The day's recurring run is lost, and the webhook request or monitor tick is dropped. The reason appears in `t3 workflow list --status skipped` and `node factory/runs.mjs`.

## Stopping a goal

1. `t3 workflow cancel <run id> --reason '<why>'` stops the run, so no new step starts.
2. `node factory/stop.mjs <goalId> --project <repo>` lists the goal's agent threads that are still running, and marks its unfinished packages `stopped`. If the thread list or a record is unreadable, the command reports the error and still updates the readable packages. Stop those threads yourself in T3 Code: stock T3 Code can't interrupt a thread that doesn't ask for approval. `--folder` defaults to `factoryFolder` from `.factory.json`.

A cancelled goal keeps its branch, commits and records.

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

## Recovery after an interruption

Run `node factory/runs.mjs` to see why a run paused or stopped, its last confirmed step and what to check next. Follow the question reference or inspect the worker or run with the command shown. If the approval thread failed, answer the existing question in **Needs you**.

Factory saves an operation ID under `factory-operations` in the T3 home before a claim, push or draft request. Keep those files when resuming. Factory rechecks the approval label before claiming an issue and includes the approved criteria in the draft’s review guide. Check the trusted claim comment and labels, the remote branch commit or the draft’s marker, base and commit. If Factory cannot confirm a previous write, it stops before repeating it. If a read fails before Factory records an intent, you can retry that check. Finish active runs before updating the installed workflows.

Before starting a worker, Factory checks that the project ID belongs to the chosen checkout. If a branch changes between packages or during verification, inspect the extra commits before resuming. Factory leaves them in place. If the stop command cannot read the records folder, it still lists workers it finds.

## Tests

- Run `node factory/tests/proof.mjs --run` to record unit results and, on Windows with WSL, the Replay suites. Add `--nightly` on Windows to test the installed Nightly CLI in a temporary profile. Run `node factory/tests/proof.mjs` to read the latest local results. The report flags changes to the revision or checked files. Historical pilot notes in the requirements index stay separate.

- `node --test factory/tests/unit/*.test.mjs` runs the unit tests: settings, records, install, git, the launcher, verification, evidence, harness, merge and push, scheduling, intake, monitor, privacy and the pipeline rules.
- `sh factory/tests/run-all.sh` runs the real-server suites (Windows only: it needs Git Bash and WSL). They drive a throwaway T3 Code server with its own home and the free Replay provider, under WSL on Windows. Results are in `/tmp/all-summary.log`.
- `node factory/tests/run-local.mjs [suite ...]` runs the same suites on a Mac, using the installed desktop app's CLI. Each suite gets its own throwaway server and T3 home. Logs are in `.archive/.tmp/replay/`.
- `node factory/tests/status.mjs` regenerates [plan/STATUS.md](../plan/STATUS.md), the status against the requirements.

The Replay provider can't give a real verdict or measure real usage, so a run with a real provider is still needed to prove the agents' work (see `plan/PLAN.md`).
