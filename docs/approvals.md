# Answering the Factory

## Answering the Factory's questions

Every goal stops at `gate-plan` before any agent starts, and at `gate-accept` before anything is merged. You can answer in any of three places:

- **A thread in your project's sidebar.** While a question waits, the Factory opens a thread titled `Needs approval (<gate>): <goal>`. It shows what you're deciding (the plan's packages, scopes and checks, or the changes and any clash with your uncommitted work) and records your answer. Turn this off with `gates.approvalThread: false`.
- **The Workflows screen.** Press `Cmd+K` (macOS) or `Ctrl+K` (Windows and Linux) and choose **Open workflows**. Questions are under **Needs you**; every run is under **All runs**.
- **The terminal:**
  ```sh
  t3 workflow questions                                                             # what is waiting
  t3 workflow signal '{"choice":"Approve"}' --run <run-id> --wait gate-plan          # approve the plan
  t3 workflow signal '{"choice":"Reject","reason":"..."}' --run <run-id> --wait gate-plan
  node factory/runs.mjs                                                             # one-page status
  ```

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
