# Install and set up the Factory

The Factory is installed once per user, into T3 Code's workflows folder. Each Git project then gets its own settings file, `.factory.json`, and its own run records. No T3 Code source changes are needed.

- [Setup](#setup)
- [First goal](#first-goal)
- [Runtime modes and full access](#runtime-modes-and-full-access)
- [Settings (`.factory.json`)](#settings-factoryjson)
- [Automation](#automation): [recurring and webhook goals](#recurring-and-webhook-goals), [GitHub issue intake](#github-issue-intake), [project monitor](#project-monitor)
- [Upgrading and removing](#upgrading-and-removing)
- [Troubleshooting](#troubleshooting)

## Setup

1. **Requirements.** Git, Node 22 or newer, and a T3 Code release with Workflows and the `t3 workflow` CLI. If the `t3` on your PATH is older than your desktop app, see [Using the desktop app's CLI](factory/README.md#using-the-desktop-apps-cli).
2. **Turn on Workflows** in T3 Code: **Settings → Labs → Workflows** (this sets `"workflowsEnabled": true` in `~/.t3/userdata/settings.json`). T3 Code reloads `~/.t3/workflows` by itself. If Workflows doesn't appear, reload T3 Code. To open it at any time, press `Cmd+K` (macOS) or `Ctrl+K` (Windows and Linux) and choose **Open workflows**.
3. **Add your project to T3 Code** with `t3 project add /path/to/my-project`, which prints the project ID. To find the ID of an existing project, read `projectId` from `t3 thread list --project /path/to/my-project --json`.
4. **Install the workflows** from your Factory checkout:
   ```sh
   git clone https://github.com/ezrover/T3Code-Factory && cd T3Code-Factory   # if you have not yet
   node factory/install.mjs install
   ```
   This copies the five workflows (`factory`, `factory-hook`, `factory-recurring`, `factory-intake`, `factory-monitor`) and their helpers into `~/.t3/workflows`, along with a manifest of what it installed. Keep the checkout where it is: the commands below and self-improvement run from it.
5. **Set up your project:**
   ```sh
   node factory/install.mjs setup --project "/path/to/my-project" --project-id "YOUR-T3-PROJECT-ID"
   ```
   - If your project has no `.factory.json`, setup creates `{"factoryFolder": ".factory-records"}`. An existing file is kept.
   - With `--project-id`, setup sets the project's runtime mode in T3 Code to `agents.permissionMode` (default `auto`). If a different mode is already set, it stops and tells you; pass `--runtime-mode <mode>` to replace it. See [Runtime modes](#runtime-modes-and-full-access).
   - `--agents-repo <folder>` names your own rules repository (a folder with an `AGENTS.md`). Changes to it are flagged during a run. Setup refuses a path that conflicts with the one already in `.factory.json`.
   - Setup never commits or pushes.
6. **Commit `.factory.json`** on your project's default branch. The Factory reads the committed copy so that a goal's branch can't loosen its own limits. Uncommitted edits are ignored, with a warning. The default branch is `origin/HEAD`, then `main`, then `master`, then the current branch.
7. **Decide where records live.** Run records go in `.factory-records/<goal>/` (or your `factoryFolder`). The Factory keeps them out of your commits and saves them on a hidden ref. Add the folder to `.gitignore` too if you want it ignored everywhere.
8. **Check it loaded:** `t3 workflow hooks` lists `factory-hook`.
9. **For self-improvement**, also add the Factory repository to T3 Code: `t3 project add /path/to/T3Code-Factory`.

Use `--home <folder>` to install into another user home (the workflows go in `<folder>/.t3/workflows`). Without `--home`, the folder is `T3CODE_WORKFLOWS` if set, then `$T3CODE_HOME/workflows`, then `~/.t3/workflows`. To try the Factory safely, use a scratch home and a scratch repository.

## First goal

Write a goal file outside your repository, using your own project path, ID, provider and model:

```json
{
  "projectPath": "/path/to/my-project",
  "projectId": "YOUR-T3-PROJECT-ID",
  "goalId": "first-goal",
  "goal": "Document how to run this project's tests",
  "criteria": ["The documented command runs successfully"],
  "baseBranch": "main",
  "packages": [{"id": "pkg-docs-1", "title": "Test instructions", "message": "Document and check the existing test command"}],
  "provider": "codex",
  "model": "gpt-6.3-astra"
}
```

The `provider` and `model` shown are examples; use IDs that exist in your T3 Code. To find a thread ID for `--thread`, run `t3 thread list --project /path/to/my-project --json` and read `threadId`.

Start it from a T3 Code thread, so the agents use that thread's provider, model, effort and access:

```sh
node factory/start.mjs goal.json --thread <your thread id>
```

Or start it directly: `t3 workflow start factory --input "$(cat goal.json)" --key first-goal`. Leave out `packages` and a planning agent writes them. Every field is described in [The goal file](factory/README.md#the-goal-file).

Before starting, make sure your project has no uncommitted changes to tracked files, no other Factory goal is active in it, and no leftover `factory/*` branch exists. Then:

1. The plan question appears. Review the packages and agent settings, then **Approve**, or **Reject** with a reason.
2. Agents build and verify each package in turn on `factory/first-goal/main`.
3. The acceptance question shows what was merged, what was refused, and whether the result passes against your current base branch. **Accept** merges it into `main`. **Reject** with a reason rebuilds it, up to `limits.acceptCycles` times.
4. This example has no `remote`, so nothing is pushed.

## Runtime modes and full access

T3 Code starts each agent thread in a runtime mode: `approval-required`, `auto-accept-edits`, `auto` or `full-access`. Threads the Factory launches use the project's `defaultRuntimeMode` from `~/.t3/userdata/settings.json` (`projectSettingsOverrides["<project id>"]`). The `t3` CLI has no per-thread mode flag.

- **Default: `auto`.** `agents.permissionMode` in `.factory.json` can be `approval-required`, `auto-accept-edits` or `auto`. `full-access` is refused there on purpose, so a committed file can't grant it.
- **Full access is granted by you, on this computer only:**
  - **From a thread:** `start.mjs` copies the starting thread's mode, so a goal started from a Full access thread runs at Full access.
  - **For one project:** run `setup --project-id <id> --runtime-mode full-access`, or `monitor.mjs add <config> --apply-mode` with `"runtimeMode": "full-access"`. This changes only that project's override.
  - **In the goal file:** set `"runtimeMode": "full-access"`.
- **Safety check.** For a restricted run, set an explicit permission mode in the project and in the Factory checkout if it runs the closing review. Before each agent launches, the Factory compares the project's mode with the mode you approved. If the project is set higher than that (for example Full access when you approved `auto`), the launch is refused and you're told why.
- **What Full access means:** agents never stop to ask, can run any command on the computer, and can answer the Factory's own questions. Use a restricted mode if a person must approve each plan and acceptance.

## Settings (`.factory.json`)

Strict JSON (no comments or trailing commas) in the project root, read from the default branch. Every key is optional; `{}` is valid. Unknown keys are kept but do nothing.

| Key | Default | Accepted values and effect |
|---|---|---|
| `schemaVersion` | `1` | Only `1`. |
| `factoryFolder` | `factory` (setup writes `.factory-records`) | Relative folder inside the project, without `..`. Holds run records and evidence. Use a folder with no source in it. |
| `agents.permissionMode` | `auto` | `approval-required`, `auto-accept-edits` or `auto`. `full-access` is refused (see [Runtime modes](#runtime-modes-and-full-access)). |
| `agents.provider`, `agents.model` | `""` | Provider instance ID and model ID for the authors. Empty uses the goal file's `provider` and `model` (from the starting thread when started with `start.mjs`). |
| `agents.options` | `[]` | Model options such as `"reasoningEffort=medium"` or `"effort=high"`. Empty uses the goal's `modelOptions`. |
| `verifiers.provider`, `.model`, `.options` | empty | The verifiers' model. Empty uses the authors'. |
| `verification.maxRounds` | `3` | 1–10. Correction rounds per package before it's refused. |
| `verification.swarmLanes` | `2` | 2–3. Read-only verifiers per package: rerun the checks, use the changed surface, and (with 3) audit the diff. A verifier that changes files fails the round. |
| `verification.crossFamily` | `off` | `off`, `prefer` or `require`. `prefer` verifies with the model from `improvement.reviewers` for the authors' provider. `require` also refuses a goal whose verifier would use the authors' provider. |
| `quality.planners` | `1` | 1–3. Planning agents when a goal names no packages. With 2 or 3, a judge picks the best plan. |
| `quality.cleanup` | `false` | Adds an agent that removes slop and needless comments before verification. |
| `quality.adversary` | `false` | Adds a verifier that tries to break the change. |
| `limits.packageTimeoutMinutes` | `60` | Above 0. How long to wait for one agent. When it runs out, the run pauses while the thread keeps going; resume once it settles. |
| `limits.reminderMinutes` | `1440` | Above 0. An unanswered question is asked once more after this long, then waits with no limit. |
| `limits.acceptCycles` | `3` | 1–10. How many times a rejected result is rebuilt. |
| `limits.approvalDays` | `30` | 1–365. How long a standing approval for a recurring or webhook template lasts. |
| `limits.quotaReservePercent` | `10` | 0–90. The share of each provider usage window that automatic starts leave unspent. It shrinks as the window nears its reset. `0` turns the check off. |
| `limits.quotaMaxAgeMinutes` | `60` | Above 0. A usage reading older than this counts as unknown, which doesn't block. A reading that was already below the reserve holds until its window resets. |
| `limits.ownerIdleMinutes` | `30` | 0–1440. Recurring, webhook and intake starts wait until none of your threads in the project has run or changed for this long. The thread a goal reports to doesn't count. `0` turns it off. |
| `workingWindow.enabled` | `false` | Limits recurring, webhook and intake starts to a daily window in local time. |
| `workingWindow.start`, `.end` | `22:00`, `06:00` | 24-hour `HH:MM`. Start is inclusive and end exclusive; the window may cross midnight. |
| `merge.intoBase` | `true` | Merge an accepted result into the base branch. With `false`, the result stays on `factory/<goal>/main` for you to merge. |
| `merge.removeBranches` | `true` | When a goal ends, delete `factory/<goal>/main` and its hidden refs, but only if its work is already in the base branch (`git branch -d`). Unmerged work is always kept. |
| `merge.singleBranch` | `true` (fixed) | Not a choice. `false` is refused, as is any `merge.removeWorktrees`. The Factory uses one branch and no worktrees. |
| `gates.approvalThread` | `true` | Opens a `Needs approval (<gate>): <goal>` thread in the project while a question waits. |
| `evidence.maxFileMB`, `.maxGoalMB` | `25`, `250` | Above 0. Evidence over the cap stays outside the records, in `.git/factory-evidence/`, linked by hash. |
| `harness.agentsRepoPath` | `""` | Absolute path to your own rules repository. Empty uses the Factory's bundled rules and skills. The folder must exist on the computer that runs the goal. |
| `improvement.enabled` | `true` | Run a [self-improvement](factory/README.md#self-improvement) review of the Factory after each run that used agents. |
| `improvement.reviewers.<authors' provider>` | `claudeAgent` → Codex `gpt-6.3-astra`, `codex` → Claude `claude-sonnet-5-6`, `antigravity` → Codex `gpt-6.3-astra`, each at medium effort | `{"provider", "model", "options"}`. Who reviews a run, by the authors' provider. Your entries are added to the defaults. A provider with no entry reviews itself. Check that these models exist in your T3 Code. |
| `improvement.testCommand` | `["node", "factory/tests/gate.mjs"]` | The command a Factory fix must pass before it's merged. It's read from the **Factory repository's** `.factory.json`, not your project's. |

The recurring trigger's time (02:00) and the monitor's hourly tick are fixed in the workflow files, because T3 Code reads triggers before any project is known.

## Automation

Automatic starts go through [admission checks](factory/README.md#when-a-start-is-refused-or-skipped) and, like manual starts, wait at the plan question for you. A skipped start isn't queued; the reason is shown under `t3 workflow list --status skipped` and in `node factory/runs.mjs`.

### Recurring and webhook goals

A **template** is a stored goal file plus a `fileScope` (the paths it may change). It needs a **standing approval** from you before it can start on its own.

1. Store the template (the value is the goal file as a JSON string; `goalId` is generated for each start):
   ```sh
   t3 workflow store set factory/templates/nightly-docs '"{\"projectPath\":\"/path/to/my-project\",\"projectId\":\"ID\",\"goal\":\"Keep docs current\",\"criteria\":[\"Docs match the code\"],\"baseBranch\":\"main\",\"provider\":\"codex\",\"model\":\"gpt-6.3-astra\",\"fileScope\":[\"docs/\"]}"'
   ```
2. Approve it: `node factory/approve.mjs nightly-docs`. This records the template's hash, the time and the base commit. The approval ends when the template changes, after `limits.approvalDays`, or when the base branch changes outside the template's `fileScope`. A stale approval is deleted, and you approve again.
3. Choose how it starts:
   - **Daily at 02:00:** `t3 workflow store set factory/recurring '"nightly-docs"'` (one template name, as a JSON string).
   - **By webhook:** send `{"template":"nightly-docs"}` as the body of a POST to the `factory-hook` URL shown by `t3 workflow hooks`.

### GitHub issue intake

`factory-intake` runs every 15 minutes. For each enabled entry, it takes the oldest open issue labelled `factory:ready` and turns it into a goal that waits at the plan question. It reads the 50 oldest. If none of them can be taken and newer ones are waiting, the skipped run tells you to relabel or close some.

1. Install the [GitHub CLI](https://cli.github.com/) and sign it in (`gh auth login`) as one of the entry's `instructors` or `claimants`. A computer signed in as anyone else never claims.
2. Create the labels `factory:ready` and `factory:claimed` in the repository.
3. Store the entries (a JSON array):
   ```sh
   t3 workflow store set factory/intake '[{"name":"site","repo":"owner/repo","projectPath":"/path/to/my-project","projectId":"ID","provider":"claudeAgent","model":"claude-sonnet-5-6","instructors":["your-github-login"]}]'
   ```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Short lowercase name. |
| `repo` | yes | `owner/name` on GitHub. |
| `projectPath`, `projectId` | yes | The T3 project the goal runs in. |
| `provider`, `model` | yes | The agents' model. |
| `instructors` | yes | GitHub logins whose `factory:ready` label counts. |
| `modelOptions` | no | Model option strings. |
| `baseBranch` | no | Default `main`. |
| `label` | no | Default `factory:ready`. |
| `enabled` | no | Default `true`. |
| `parentThread` | no | A thread to report to. |
| `claimants` | no | Machine accounts whose claims count. Use the same list on every computer. |

How an issue is taken:
- The label counts only if an instructor added it and the issue's title or text didn't change afterwards. If it did change, label the issue again.
- Text inside HTML comments is ignored.
- Criteria come from the issue's task-list items (up to 12).
- The Factory swaps the label for `factory:claimed` and posts a claim comment naming the goal and the run. Only claims by instructors or claimants count, so two computers never take the same issue.
- If the goal can't start, the issue goes back to `factory:ready`.

### Project monitor

`factory-monitor` ticks every hour. For each registered project that is due, it reads that project's active and recently finished threads. If there are none, the check ends at no model cost. If there are some, it starts one audit thread to look for concrete, evidence-backed bugs, failed tools, broken scripts and skill improvements. New findings are recorded in a ledger so they're never reported twice. Then, depending on `mode`:
- **`factory`** (the default): it queues a Factory goal, `mon-<name>-<time>`, with one package per finding, which waits at the plan question.
- **`propose`**: it only writes a proposals file.
- **`apply`**: the audit thread applies confirmed simplification and bug-fix findings directly in place on the current checkout (no worktrees, no new branch, never touching `excludePaths`), verifies them with targeted checks, and leaves findings that add new gates, hooks, secrets, or published/style changes as `proposed` in the run report and ledger.

1. Write a config file, for example `monitor.json`:
   ```json
   {
     "name": "my-project",
     "projectPath": "/path/to/my-project",
     "projectId": "YOUR-T3-PROJECT-ID",
     "provider": "antigravity",
     "model": "gemini-4-neon",
     "options": ["thought_level=high"],
     "runtimeMode": "full-access",
     "intervalHours": 6,
     "excludePaths": ["private/"]
   }
   ```
2. Register it, and with `--apply-mode` set the project's runtime mode to `runtimeMode`:
   ```sh
   node factory/monitor.mjs add monitor.json --apply-mode
   ```
   Running `add` again with the same `name` replaces the entry. Without `--apply-mode`, `add` warns if the project's mode doesn't match.
3. Manage it with `node factory/monitor.mjs list`, `enable <name>`, `disable <name>`, `remove <name>`, and `run-now`. `run-now` checks every enabled project immediately, whether or not it is due.

| Field | Default | Meaning |
|---|---|---|
| `name` | required | Lowercase letters, digits and dashes, up to 31 characters. |
| `projectPath`, `projectId` | required | The T3 project to watch. |
| `provider`, `model` | required | The model for the audit and for any goal it queues. |
| `options` or `modelOptions` | `[]` | Model option strings (use one of the two names, not both). |
| `runtimeMode` | `""` | `approval-required`, `auto-accept-edits`, `auto` or `full-access`. Empty uses the project's `agents.permissionMode`. |
| `mode` | `factory` | `factory`, `propose`, or `apply`. |
| `intervalHours` or `intervalMinutes` | 60 minutes | How often the project is checked (use one, not both). The monitor ticks once an hour, so `add` refuses anything under 60 minutes. |
| `lookbackMinutes` | the interval plus 10, at least 70 | How far back to look for recent threads. |
| `auditTimeoutMinutes` | `25` (`45` in `apply` mode) | How long the audit thread may take. |
| `baseBranch` | `main` | Base branch for queued goals. |
| `excludePaths` | `[]` | Findings that touch these paths are dropped. |
| `skill`, `skillPath` | `self-improve`, `""` | The skill the audit agent follows. It isn't bundled with the Factory: name one that the audit's provider can load, or give its path. |
| `collectorCommand` | `[]` | An optional command run before the audit. It can use `{projectPath}`, `{inventoryFile}`, `{eventsFile}` and `{outDir}`. |
| `ledgerFile` | `<project>/.agents/factory-monitor/ledger.jsonl` | Where findings are recorded. |
| `parentThread`, `parentTitle` | `""` | The thread that queued goals report to, and the title prefix for their threads. |
| `enabled` | `true` | Turn the monitor on or off without removing it. |

A project is skipped at no model cost when:
- it isn't due yet;
- an earlier monitor goal or audit is still open;
- another goal is active in the project and `mode` is `factory` or `apply`. The audit is held, and once the goal ends it covers the whole time it waited;
- it has no active or recent threads;
- the monitor's provider is below its usage reserve.

Monitor goals don't wait for the working window or for you to be idle. Proposals, inventories and event files go in `monitor-<name>/` beside the ledger, which git ignores. Proposals are kept. Inventories and event files are removed at the next audit.

## Upgrading and removing

- **Upgrade:** pull the Factory checkout, then run `node factory/install.mjs install` again. Finish active runs before upgrading. The installer checks for local edits before replacing workflows and helpers. Save any edits you want to keep before using `--force`. The installer refreshes the generated `source.mjs` pointer and removes obsolete files it owns.
- **A file the Factory didn't install** (for example your own `factory.ts`) blocks the install unless you add `--force`.
- **Remove:** `node factory/install.mjs uninstall` removes only the files in the manifest that you haven't edited (`--force` removes edited ones too). It leaves `.factory.json`, records, branches and T3 project settings alone. Stop active runs first, and use the same `--home` or `T3CODE_WORKFLOWS` you installed with.

## Troubleshooting

| What you see | Why, and what to do |
|---|---|
| Workflows isn't in T3 Code | Turn on **Settings → Labs → Workflows** for the environment you're viewing, then reload T3 Code. |
| `t3 workflow` isn't a command | The `t3` on your PATH is too old. Use the [desktop app's CLI](factory/README.md#using-the-desktop-apps-cli). |
| T3 Code lists no Factory workflows after the install | A `package.json` with `"type": "commonjs"` in a folder above `~/.t3/workflows`, often your home folder. `install` warns about it. Remove that line. |
| "another goal is active in this project" | Only one goal runs per project. Wait for it to finish, or cancel it. |
| A start is refused because of uncommitted changes | Commit or stash your changes to tracked files. The Factory never stashes or discards them for you. |
| A start is refused because a `factory/*` branch exists | A previous goal left unmerged work. Merge it into your base branch or delete it yourself (`git branch -D factory/<goal>/main`), then start again. |
| The run paused at `factory.merge` | Git couldn't merge (a conflict, uncommitted work in the way, a moved base or a failing check). Fix the cause shown, then choose **Retry**, or **Stop**. |
| A launch is refused for its runtime mode | The project's mode in T3 Code is higher than the one approved. See [Runtime modes](#runtime-modes-and-full-access). |
| An automatic start was skipped | `node factory/runs.mjs` lists the reason: outside the window, owner not idle, usage reserve, stale approval, or another active goal. |
| `.factory.json` changes have no effect | Commit them on the default branch. |
