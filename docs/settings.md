# Settings and runtime modes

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
| `improvement.enabled` | `true` | Run a [self-improvement](self-improvement.html#self-improvement) review of the Factory after each run that used agents. |
| `improvement.reviewers.<authors' provider>` | `claudeAgent` → Codex `gpt-6.3-astra`, `codex` → Claude `claude-sonnet-5-6`, `antigravity` → Codex `gpt-6.3-astra`, each at medium effort | `{"provider", "model", "options"}`. Who reviews a run, by the authors' provider. Your entries are added to the defaults. A provider with no entry reviews itself. Check that these models exist in your T3 Code. |
| `improvement.testCommand` | `["node", "factory/tests/gate.mjs"]` | The command a Factory fix must pass before it's merged. It's read from the **Factory repository's** `.factory.json`, not your project's. |

The recurring trigger's time (02:00) and the monitor's hourly tick are fixed in the workflow files, because T3 Code reads triggers before any project is known.

## Runtime modes and full access

T3 Code starts each agent thread in a runtime mode: `approval-required`, `auto-accept-edits`, `auto` or `full-access`. Threads the Factory launches use the project's `defaultRuntimeMode` from `~/.t3/userdata/settings.json` (`projectSettingsOverrides["<project id>"]`). The `t3` CLI has no per-thread mode flag.

- **Default: `auto`.** `agents.permissionMode` in `.factory.json` can be `approval-required`, `auto-accept-edits` or `auto`. `full-access` is refused there on purpose, so a committed file can't grant it.
- **Full access is granted by you, on this computer only:**
  - **From a thread:** `start.mjs` copies the starting thread's mode, so a goal started from a Full access thread runs at Full access.
  - **For one project:** run `setup --project-id <id> --runtime-mode full-access`, or `monitor.mjs add <config> --apply-mode` with `"runtimeMode": "full-access"`. This changes only that project's override.
  - **In the goal file:** set `"runtimeMode": "full-access"`.
- **Safety check.** For a restricted run, set an explicit permission mode in the project and in the Factory checkout if it runs the closing review. Before each agent launches, the Factory compares the project's mode with the mode you approved. If the project is set higher than that (for example Full access when you approved `auto`), the launch is refused and you're told why.
- **What Full access means:** agents never stop to ask, can run any command on the computer, and can answer the Factory's own questions. Use a restricted mode if a person must approve each plan and acceptance.
