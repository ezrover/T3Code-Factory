# Branches, merging and stopping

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
