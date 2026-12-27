# Automation

Automatic starts go through [admission checks](branches.html#when-a-start-is-refused-or-skipped) and, like manual starts, wait at the plan question for you. A skipped start isn't queued; the reason is shown under `t3 workflow list --status skipped` and in `node factory/runs.mjs`.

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
