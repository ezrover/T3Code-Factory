# Standalone Factory: PRD

Status: built. Re-planned 2026-12-06 on the owner's instruction (re-approved by the owner 2026-12-06 after three Codex reviews) to build the Factory standalone, with no change to T3 Code. Replaces all earlier plan files (archived locally). Design: `factory.md`. Built; status per ticket in `TASKS.md`.

## Domain language

T3 Code's own terms (project, thread, worktree, workflow, Needs you) keep their meaning in `T3Code/docs/internals/00_glossary.md`.

| Term | Meaning | Avoid |
|---|---|---|
| Factory | One owner-approved goal built by a team of agents, run by the `factory` workflow. | pipeline, job |
| Factory folder | The self-contained folder the user drops into a project. It holds the workflow, helpers, schemas, settings, install script and records. | plugin, package |
| Goal | The owner's description of what should exist when the Factory is done, with acceptance criteria. | ticket |
| Package | One unit of work in a goal, with its own agent thread, built one after another on the goal's single branch. | task |
| Gate | A stop for the owner's decision, raised as a T3 Code question of kind `factory.<name>` and answered from Needs you. | approval step |
| Record | A JSON or Markdown file the Factory writes under its tracked folder. | document |
| Status page | A rendered HTML page the Factory refreshes with plan, agents, cost and evidence. | dashboard |

## Problem

The Factory design was approved on 2026-12-06 before the standalone change and was re-approved on 2026-12-06 after the standalone change. The owner wants it delivered as one folder that works on stock T3 Code with no code change to T3 Code. Users should be able to drop the folder into a project, run one install command and start a goal.

## Solution

A folder holding one entry workflow (`factory.ts`), helper modules in subfolders, plain JSON schemas and settings, an install command that links the workflow into `~/.t3/workflows/`, and a README. The workflow runs on T3 Code's existing durable engine. Gates use `ask` and appear in Needs you. Agents are ordinary visible project threads started with T3 Code's thread tools and tracked by the Factory. Branches and worktrees come from plain git. Status shows on a rendered HTML page. Nothing outside the folder changes.

## User stories

1. As the owner, I drop the folder into a project and run one install command, so the Factory is available without editing T3 Code.
2. As the owner, I start a goal from the Workflows page with a goal, acceptance criteria and a base branch.
3. As the owner, I answer plan, accept, push and release gates from Needs you, and my phone alerts through T3 Code's existing notifications.
4. As the owner, I see each agent as a normal thread under the project and can open and steer it.
5. As the owner, I stop every agent of a Factory with one command.
6. As the owner, agents use the model, effort and access level of the thread I start the goal from (Auto otherwise), and a bad settings file stops the run with the file and field named.
7. As the owner, every package of a goal works on one branch in my project folder, never in a worktree, and the Factory never deletes an unmerged branch or a commit.
8. As the owner, a different thread verifies each package and its evidence is kept with the goal.
10. As the owner, recurring and queued Factories run on schedules, and quota limits resume by themselves.
11. As a user, I can update or remove the Factory by re-running or reversing the install.

## Implementation decisions

- Keep T3 questions and workflow step names stable. Package and acceptance decisions use the same facts as the owner report. A paused or stopped run explains the last confirmed action and how to check an uncertain outcome.
- Record an intent before each claim, label update, push and draft. Resume only from a confirmed match. Keep local execution results separate from historical demonstrations and test references.

- **Standalone.** No change to T3 Code. Anything that would need one is degraded and stated in the Factory's own README (see Limits below).
- **Project and start.** The start payload names the project's path or id; the Factory folder is found from that project's root. One per-user install serves several projects.
- **Pickup.** An install command links or copies `factory.ts` into `~/.t3/workflows/`. Re-running it updates. The link is per user, not per project. The Factory must say when the Workflows lab switch is off.
- **Runtime shape.** Plain erasable TypeScript run with Node type stripping. `T3`, `Effect` and `Schema` are globals and `effect` is never imported. Helpers live in subfolders and are imported. Node built-ins are allowed.
- **Agents.** Visible ordinary project threads started with T3 Code's thread tools, not hidden `agent` steps. The Factory records each thread id in its records so a restart never starts one twice. This gives up the engine's checkpoint replay for agents.
- **Gates.** `ask` with kinds `factory.plan`, `factory.accept`, `factory.push`, `factory.release`, answered from Needs you by any full-access session, as today. The workflow records `answeredBy`, which is only a client label. A bad actor with Full access can approve a gate.
- **Screens.** Workflows page to start, Needs you for gates, threads in the sidebar, an HTML render for status. No sidebar group, Factory tab or Approve-button card.
- **Quota.** T3 Code's thread-level recovery worker resumes agent threads. The Factory tolerates a resumed turn.
- **No worktrees, one branch.** Decision 2026-12-09, replacing the earlier worktree exception: the Factory never creates a worktree and keeps one branch, `factory/<goal>/main`, checked out in the project folder. If it cannot merge, it pauses and asks the owner. It never deletes an unmerged branch or a commit.
- **Branches.** One only: `factory/<goal>/main`. Packages are commits on it; there are no package branches.
- **Records.** Under `factory/` in the project's first repository, movable by a setting in `.factory.json` (T3 Code's `t3.json` is not touched). Strict JSON, unknown keys kept.
- **Verification.** Fresh threads on the same provider as the author provide complementary signals: rerun applicable gates, exercise the changed surface, and audit the diff. Documentation-only changes use targeted checks without duplicating unrelated application suites. Evidence is copied into `factory/<goal>/evidence/`, capped at 25 MB per file and 250 MB per goal; larger files stay outside and the manifest links them by hash.
- **Harness.** The baseline digests files in the harness repository only. Proposals only, never edits.
- **Review and release.** The Factory merges packages with its own merge helper. Every criterion must have a passing verdict. Accepting an incomplete result records the decision and stops before merge or push. A draft pull request is opened only after a `factory.push` gate, because pushing stays behind the owner.
- **Scheduling.** Stock workflow triggers (`every`, `daily`, `webhook`) and `store` only.
- **Tests.** Run only inside T3 Code, on a throwaway server with its own home, Workflows on and the Replay provider. They never touch the live `~/.t3`.

## Limits of standalone (to appear in the Factory README)

1. No sidebar group, Factory tab or gate card.
2. A full-access session can answer any gate; the answer is only labelled.
3. Agent threads are tracked by the Factory, not replayed by the engine.
5. Same-provider verification shares the author's blind spots.
6. Records are unreadable while the Workflows switch is off.

## Testing decisions

Real runs of the named commands inside a throwaway T3 Code server. Real git in temporary directories for branch and worktree helpers. Expected values come from the design or worked examples. Each Phase 0 and Phase 1 acceptance row names the check that can fail. Later rows are rewritten to name a fixture, action and measured result before their ticket starts (`SPEC.md` §13).

## Out of scope

Any T3 Code change, mobile screens, a custom sidebar, deployment.

## Appendix: decision log

| # | Decision | Note |
|---|---|---|
| 1 | Build standalone, drop-in folder | Owner instruction 2026-12-06. |
| 2 | One-time install command picks up the folder | Follows the recommendation. |
| 3 | Existing screens plus a rendered status page | Follows the recommendation. Drops the owner's earlier sidebar layout. |
| 4 | Pause and re-plan everything | Owner choice. |
| 5 | Agents are visible threads with Factory-tracked state | Owner choice; costs engine replay. |
| 6 | Tests run only inside T3 Code | **Override.** Recommendation was self-contained Node tests. Slower, not CI-friendly. |
| 7 | Gates answered by any full-access session | **Override** (earlier). Recommendation was app clients only. |
| 8 | Same-provider verification | **Override** (earlier). |
| 9 | Evidence 25 MB per file, 250 MB per goal | **Override** (earlier). |
| 11 | Include `otherUsage` in cost | Follows the recommendation. |
| 12 | Harness digest covers harness repository files only | Follows the recommendation. |
| 13 | Merge by a Factory merge helper; draft PR after a push gate | Draft-PR-first was an override; the `factory.push` gate is the safeguard. |
| 14 | A user workflow named `factory` | No longer applicable: the Factory is a user-level workflow file, so a clash is a file-name clash the install command refuses to overwrite without a flag. |
| 16 | Dogfooding | Owner choice 2026-12-06: poteto-mode is hand-run for every phase; the Factory does not build itself. Phase 9's pilot is therefore a separate real goal. The hand-run follows pstack's steps (plan, packages, independent verification, owner gates) and notes where the workflow design should change. |
| 17 | No hard stop, no spend tracking | Owner choice 2026-12-07: spend tracking and limits are removed from the Factory (F-501 to F-503, the budget gate, the spend settings). Stop all cancels the run and asks the owner to stop running threads. |
| 18 | Status page | Owner choice 2026-12-07 after spikes S-A6 and S-A8 (PLAN 6): no status page. The Factory uses T3 Code's Workflows page and Needs you; each gate question carries its own short summary. Phase 3 keeps the gate card content and goal form only. |
| 15 | Quota resume | Derived: stock worker resumes visible threads; the earlier Factory-owned resume is dropped. |
| 19 | Agents inherit provider, model, effort and access level, including Full access | Owner instruction 2026-12-07. Agents at Full access can answer gates. |
| 20 | No deferred, unfinished or unverified work passes | Owner instruction 2026-12-07. |
| 22 | After each run a second model reviews that session and fixes the Factory; no Factory file is read-only to it | Owner instruction 2026-12-07. Merged only with unit tests passing and nothing left open. |
| 23 | Spawned threads report to the starting thread, then settle | Owner instruction 2026-12-07. |
| 24 | The pstack skills are copied into the project and every role reads them; public release prepared | Owner instruction 2026-12-07. |
| 21 | An accepted, complete goal is merged into the base branch | Owner instruction 2026-12-07. Replaces the earlier exclusion of merging to main. |
| 25 | Automatic starts wait for usage headroom and an idle owner | Owner instruction 2026-12-09 to adopt the recommendations of the comparison with other T3 Code factories; the defaults are the agent's choice. Recurring, webhook and intake starts are skipped below a usage reserve (default 10%, shrinking toward the reset) and while the owner worked in the project within 30 minutes. A missing reading does not block. Manual starts are never held. |
| 26 | Labelled GitHub issues may start goals | Owner instruction 2026-12-09 (same recommendations); the label names and the 15-minute poll are the agent's choice. Only a label applied by a listed instructor counts; the first claim comment wins across machines; every such goal still waits at the plan question. |
| 27 | An on-demand status page | Owner instruction 2026-12-09 (same recommendations). Narrows row 18: still no live page, but `factory/runs.mjs` prints one page of the Factory's runs when asked. |
| 28 | Done means agreeing signals, checked against the current base | Owner instruction 2026-12-09 (same recommendations). The final check runs on the goal merged with the base branch as it is now, an author's open items stop a round before verifiers are spent, and the delivery report records whether authors, verifiers, the integration check and the base branch agree. |
