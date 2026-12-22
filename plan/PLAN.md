# Standalone Factory: PLAN

Status: built. Re-planned 2026-12-06. Serves `PRD.md` and `SPEC.md`. Built; status per ticket in `TASKS.md`, evidence in section 6.

## 1. Order

```
Phase 0 spikes ─▶ 1 foundation ─▶ 2 gated workflow ─┬▶ 3 status page
                                                     ├▶ 4 verification ─┐
                                                     ├▶ 5 cost ─────────┼▶ 7 integration ─▶ 8 scheduling ─▶ 9 pilot
                                                     └▶ 6 harness ──────┘
```

Phases 3 to 6 are independent once 2 passes. Everything waits on Phase 0 because the design is unproven on stock T3 Code.

## 2. Folder layout (proposed)

```
factory/
  README.md          limits and commands
  install.mjs        install, update, uninstall
  settings.json      strict settings
  factory.ts         the one workflow (copied or linked into ~/.t3/workflows)
  lib/               helpers (git, records, gates, agents, evidence, cost, harness, status)
  schemas/           plain JSON schemas
  tests/             workflows run inside the throwaway server
  <goal>/            records written per goal
```

Names are proposals. A name that conflicts with `~/.t3/workflows/` rules (letters, digits, `-`, `_`, `.`; subfolders ignored) is fixed in Phase 0.

## 3. Tasks

| ID | Phase | Work | Needs |
|---|---|---|---|
| P0-1 | 0 | Throwaway server harness with isolation proved before any workflow runs (S-B1, S-B2, S-B3) | none |
| P0-2 | 0 | Code-step, thread, MCP-route and lost-launch spikes (S-A1 to S-A3, S-A3b, S-A7, S-A10 to S-A12) | P0-1 |
| P0-3 | 0 | Gate, helper reload and status render spikes (S-A4, S-A5, S-A6, S-A8, S-A9) | P0-1 |
| P0-4 | 0 | Verdict S-C1 and re-confirm Phases 5 and 8; owner decides any negative result | P0-2, P0-3 |
| P1-1 | 1 | Layout, install command, ownership manifest, multi-project resolution, Workflows-off message (F-101, F-102, F-110) | P0-4 |
| P1-2 | 1 | Settings and 11 record schemas, strict reader (F-103 to F-106, F-109) | P0-4 |
| P1-3 | 1 | Branch and worktree helper (F-107, F-108) | P1-2 |
| P2-1 | 2 | Entry workflow and plan record (F-201) | P1-1, P1-2 |
| P2-2 | 2 | Gates and stale check (F-202, F-203) | P2-1 |
| P2-3 | 2 | Agent launcher with tracked ids (F-204, F-207) | P1-3, P2-1 |
| P2-4 | 2 | Settings-file guard and stop all (F-205, F-206) | P2-3 |
| P2-5 | 2 | Pipeline steps and provenance (F-208, F-209) | P2-4 |
| P3-1 | 3 | Goal form and summarized gate questions (status page dropped, PRD row 18) | P2-4 |
| P4-1 | 4 | Verifier and evidence copy (F-401 to F-406) | P2-4 |
| P5-1 | 5 | Provider continuity (F-504); spend tracking removed (PRD row 17) | P2-4, P0-4 |
| P6-1 | 6 | Harness baseline, proposals and improvement evaluation (F-601 to F-604, F-605) | P2-2 |
| P7-1 | 7 | Merge helper, accept, push, draft pull request (F-701 to F-704); the draft pull request test needs a disposable forge or recorded fake as well as a bare remote | P4-1, P5-1, P6-1 |
| P8-1 | 8 | Scheduling, standing approvals, reminders, resume tolerance, trigger workflows, windows and races (F-801 to F-808, F-805b) | P7-1 |
| P9-1 | 9 | Pilot (F-901) and README walkthrough (Q-1 to Q-3) | P8-1, P3-1 |

## 4. Risks

1. Spikes may show a step cannot start visible threads or read usage. Then decisions 5 and 10 return to the owner before any later phase starts.
2. Tests inside T3 Code are slow and cannot run in plain CI. Budget time for the harness first.
3. A full-access session can answer any gate. Accepted by the owner.
4. Same-provider verification and large evidence caps are owner overrides of the recommendation.
5. Gates check the managed-policy ceiling, not always Full access; a local host CLI session holds owner authority. Provider permission mode alone does not isolate agents. Accepted by the owner.
5b. ~~The worktree exception conflicts with the owner's global rule; document it in the README.~~ Withdrawn 2026-12-09: no worktrees and one branch (ADR-12, F-107). The S-A13 notes below are history.
6. Visible threads lose engine replay; the tracked-id rule (F-204.S2) is the only protection against duplicates.
7. Upstream T3 Code may change the workflow API. Pin the version the Factory is tested on.

## 5. Review

Codex review 2026-12-06 returned 4 critical, 8 high, 8 medium findings. Accepted and applied in `SPEC.md` §12 and the edited F-202, F-204, F-206, F-704. Phase 2 detail (poteto pipeline, provenance and scope) and Phase 8 detail (payload shapes, windows, races) are specified in §12 but their tickets are written just in time. Findings 1 to 3 (usage unreadable, CLI missing interrupt and runtime mode, launch idempotency) may change owner decisions 5 and 10; Phase 0 settles them before Phase 1 starts. Remaining plan step: a second Codex pass after Phase 0 results.

After this plan is accepted, Codex reviews `PRD.md`, `SPEC.md`, `PLAN.md` and `TASKS.md` before any ticket starts. No building until then.

## 5b. Disposition of the 20 first-review findings

| # | Disposition |
|---|---|
| 1 | S-A3b; negative result returns to the owner |
| 2 | S-A7; CLI limits recorded in SPEC §12 |
| 3 | F-204 request id and S-A10 |
| 4 | F-704 and factory.md §15 rewritten |
| 5 | Risk 5; factory.md ADR-09 and test rows rewritten; tests cover two ceilings |
| 6 | S-A8 |
| 7 | F-805b |
| 8 | F-206 |
| 9 | F-208 (P2-5) |
| 10 | F-209 (P2-5) |
| 11 | F-807 |
| 12 | S-B1, S-B3, Q-3 |
| 13 | SPEC §13 definition of ready (rows rewritten before each ticket) |
| 14 | F-808 (P8-1) |
| 15 | F-605 (P6-1) |
| 16 | F-109 (P1-2) |
| 17 | Dependencies fixed: ticket 14 needs 13, ticket 16 needs 10 |
| 18 | F-202 per-gate rejection |
| 19 | F-110 (P1-1) |
| 20 | S-B1 isolation check |

## 6. Spike results

### Ticket 01, test harness (2026-12-06, isolation strengthened, still partial)

Files: `factory/tests/harness.mjs` (the harness) and `factory/tests/run-isolated.sh` (the strong isolation wrapper). Run from Windows: `wsl -d Ubuntu -u root -- sh <wsl path>/run-isolated.sh <wsl path to the tests directory> /mnt/c/Users/<user>/.t3 harness.mjs <wsl path to T3Code/apps/server>` with `MSYS_NO_PATHCONV=1` under Git Bash.

How isolation works. The wrapper copies the harness into WSL, installs the published `t3@0.1.14` (`--ignore-scripts`), then enters a private mount namespace (`unshare -m`) and unmounts the Windows drives (`/mnt/<letter>` only, not `/mnt/wsl`, which carries DNS). The live Windows `~/.t3` is therefore unreachable to every process the harness starts, and the harness fails if it can still see it. The control is shown in the output: reachable before the namespace, "live home unreachable" inside it. The server then runs with its own `--base-dir`, a fake home and workflows on. The runtime is fetched once into the throwaway base before the server starts.

Last run: exit 0, all 11 checks pass: server reachable on port 3999; CLI reaches it; a project with a unique title is created and absent from the live database; sample workflow `hello` starts with `--key` and completes (S-B2); live home unreachable; log never names it. The live server on port 3773 kept running.

Why not the alternatives. Node's permission model cannot wrap the server, because `t3.mjs` is a launcher that downloads and spawns a native binary. A second Windows user needs account creation. Renaming the live folder would disrupt the live server hosting this session.

Still open before ticket 01 is called done:

1. **MCP client not exercised** (S-B1 asks for it).
2. **Replay provider not enabled** (S-B3): it is seeded by the source dev launcher, and ticket 02 needs a way to run a thread.
3. **Linux, not Windows.** The server under test is the Linux build under WSL. Windows path and worktree behaviour must be rechecked in ticket 02 on the owner's real platform.
4. **Version.** Published 0.1.14, not the fork's pinned `3067c498`; rerun the spikes on the fork build.
5. **`t3 workflow start` requires `--key`.**

### Ticket 02, spike results so far (2026-12-06; published t3@0.1.14, Linux under WSL, isolated; script `factory/tests/spike-02.mjs`, helpers `factory/tests/lib.mjs`)

| Spike | Result |
|---|---|
| S-B3 Replay provider | **Solved.** Copy `apps/server/scripts/dev-replay-agent.ts`, `dev-replay/` and the fixtures from the T3 Code checkout (read only) into the throwaway root and add `providerInstances.devReplay` = `{driver: "acpRegistry", displayName: "Replay (dev)", config: {source: "local", commandPath: <node>, commandArgs: [<agent path>]}}` to the throwaway `settings.json`. The only model is `default`. Free, no credentials. |
| S-A2 visible thread | **Pass via the CLI.** `t3 thread start . "<msg>" --provider devReplay --model default --wait --json` creates a top-level thread (`parentThreadId` null, `creationSource` mcp, `createdBy` agent) that `t3 thread list --project . --json` returns with `status`, `link`, `providerInstanceId`, `runtimeMode`. The CLI has `--worktree` and `--branch` (the Factory can have T3 create the package worktree) and `--output-schema` (typed result). Not yet confirmed: that the thread shows in the app sidebar (needs a UI look). |
| S-A1 code step runs git and `t3` | **Pass with one trap.** A step can `import` `node:child_process`; `git` runs. Inside a step `process.execPath` is the server's own native `t3` binary, so `execFile(process.execPath, ["thread", "list", ...])` is the CLI. **`spawnSync` deadlocks** (it blocks the server's event loop while the child waits on the same server; the run hung for the full timeout). Always use async `execFile` through `Effect.promise`. |
| Runtime mode of CLI threads | **Negative, with a lever.** `t3 thread start` has no runtime-mode flag and the thread came up at `full-access`. The server setting `defaultRuntimeMode` controls it: with `defaultRuntimeMode: "auto-accept-edits"` the same call produced `auto-accept-edits`. So the Factory can meet "never Full access" only by relying on that setting (global to the server, or possibly project-scoped), not per launch. Owner decision needed (see below). |
| S-A3 status, usage, interrupt | **Partial.** `t3 thread show --json` returns `thread`, `messages`, `error` and no usage or token fields; `thread send` has no interrupt flag. Usage, interrupt, runtime mode and `clientRequestId` are reachable only through the MCP tools (per the Codex review), which the CLI uses internally (`creationSource` mcp). Not yet tested: calling the MCP tools from a step. S-A3b and S-A7 are open. |
| S-A10, S-A11, S-A12 | Not started. |

### Ticket 02, runtime-mode lever resolved (owner chose "look for a project-scoped setting first"; script `factory/tests/spike-02b.mjs`)

**Works.** A project-scoped override `projectSettingsOverrides[<projectId>].defaultRuntimeMode` in the environment's `settings.json` is hot-reloaded (no restart) and applies to threads started from the CLI afterwards. Evidence: with no override the first CLI thread was `full-access`; after writing `{"projectSettingsOverrides": {"<id>": {"defaultRuntimeMode": "auto-accept-edits"}}}` and waiting 5 seconds, the next thread in the same project was `auto-accept-edits` (the older thread stays `full-access`, since the mode is fixed at start). Only that project is affected; other projects keep their own mode. `t3.json` cannot carry this key. The same lever is available in the app as Settings, "Applying settings for" the project (docs `project-settings.md`).

Consequence for the design: the Factory cannot choose a mode per launch from the CLI. Its start step must read the effective mode for the project and refuse to start any agent unless it is below Full access, telling the owner to set the project override. Whoever can edit settings can still loosen it between checks, so the check runs before every agent launch, not once. A mode chosen per launch needs the MCP route (S-A7, still open).

### Ticket 02, MCP route from a workflow step (S-A7, S-A3b; script `factory/tests/spike-03.mjs`; published t3@0.1.14, isolated)

**Reachable.** A step can run `t3 auth session issue --token-only --subject mcp-client --scope orchestration:read --scope orchestration:operate` and use the token as a bearer on `POST /mcp` (initialize, then send the returned `mcp-session-id` header). `tools/list`, `t3_thread_read` and `t3_thread_interrupt` all answered. A plain session token (no `mcp-client` subject) gets 401.

**Negative 1, interrupt reaches only approval-required threads.** A CLI-minted token has the ceiling `approval-required` and the CLI cannot raise it (the ceiling is set only by the MCP OAuth approval flow). Interrupt returned `interrupt_requested` for a thread at approval-required and `runtime_mode_escalation_denied` for auto-accept-edits and full-access threads. An agent that must write files cannot run at approval-required, so Stop all and the cost-ceiling interrupt have no stock route for the planned agent mode.

**Negative 2, usage is not readable.** `t3_thread_read` returns no usage, token or cost field, and no MCP tool output names one. S-A3b stays negative on the Replay provider; S-A12 (real provider) is still unverified.

**Owner decision needed** (S-C1 verdict input): options are an OAuth-approved MCP client at auto-accept-edits for the Factory, a small T3 Code change, or dropping hard interrupt and metering from the first release.

### Ticket 02, launch idempotency (S-A10; script `factory/tests/spike-04.mjs`; published t3@0.1.14, isolated)

**MCP launch is idempotent.** Two `t3_thread_launch` calls with the same `clientRequestId` returned the same `threadId` and left one thread in the list. Its accepted arguments include `runtimeMode`, `modelSelection`, `message` and `workspaceStrategy`.

**But it is capped like interrupt.** The same token cannot launch above `approval-required` (`runtime_mode_escalation_denied`, "broader than parent mode"). The CLI `thread start` has no request id.

**Consequence for F-204.** The Factory launches writing agents with the CLI (mode from the project override, S-A2b) and reconciles after a lost reply by listing threads and matching a request-id token placed in the thread title. This is proposed, not yet tested for a lost reply plus restart. S-A11 and S-A12 are not started; S-A4 to S-A9 are not started.

### Ticket 03 results (2026-12-07; scripts `spike-05.mjs`, `spike-06.mjs`, `spike-07.mjs`; published t3@0.1.14, isolated)

- **S-A4 server side, pass.** An `ask` with `kind`, `links` and choice objects shows in `t3 workflow questions --kind` with `choiceDetails` and links. A `requireReason` choice is refused by `t3 workflow signal` without a reason ("needs a reason"). `signal` with an allowed choice delivers and the run continues. Unverified: how the card looks in the app and phone delivery (no client in the harness). Trap: a workflow result must be JSON; return `answer.value`, not the `Option`, or the run pauses.
- **S-A5 and S-A9, pass.** A workflow imports a helper from a subfolder (`./factory/h.ts`). After editing the helper, the next run used the new code with no restart (201 became 302). The README can say "no restart needed for new runs". Runs already in progress were not tested.
- **S-A6 and S-A8, negative.** `html_render` and `html_preview` are not exposed to an outside MCP client (tool not found), so a step cannot render a status card. No stock route to a refreshing status page was found. Gate links must be HTTP(S).
- **Owner decision needed:** how the status page is produced (see the question asked 2026-12-07).

### Ticket 04, Phase 0 verdict (S-C1), 2026-12-07

| Area | Result | Effect on the build |
|---|---|---|
| Visible threads, git and CLI from a step | Partial: a step reads git and runs the CLI; creating a branch or worktree in a step, and opening the thread from the app, are not shown (S-A13, Phase 1/2) | F-204 uses `t3 thread start` through async `execFile` |
| Agent mode below Full access | Pass via project override | Check the effective mode before each launch |
| Interrupt and launch by MCP | Capped at approval-required (tested: a CLI-minted token from the harness process, at approval-required, auto-accept-edits and full-access for interrupt; launch denial seen at auto-accept-edits only) | Dropped (PRD row 17) |
| Usage and cost | Not readable in `t3_thread_read` output for that client (full usage source-derived only) | No meter (PRD row 17) |
| Needs you question, links, reasons, signal | Pass (server side) | Gates build as designed |
| Helper reload | Pass, no restart for new runs | README says so |
| Status page | No stock route found for an outside MCP client (`html_render` is thread-scoped in source); a plain-file refresh was not tried | Dropped (PRD row 18) |
| Launch idempotency | MCP only, capped; CLI needs title token | Reconcile by title token (untested for a lost reply) |
| Quota recovery (S-A11), real-provider usage (S-A12) | Not run, unverified; F-805 stays an explicit Phase 8 dependency | No design depends on them now; recovery stays "T3 resumes, the Factory tolerates it" |
| Fork build and Windows | Not run | Rerun at the start of Phase 2 |

Phases 3 (status page, F-301 to F-303) and 5 (cost, F-501 to F-504) shrink to near nothing; Stop all (F-206) becomes cancel plus a list. The amended spec goes to Codex before any Phase 1 code.

### S-A13 first half, where a CLI thread writes (script `spike-08.mjs`; published t3@0.1.14, isolated)

- `thread start --worktree HEAD --branch pkg-1` makes a T3-owned worktree at `<base>/worktrees/<project>/pkg-1-<hash>` on branch `pkg-1`; `thread show` prints the branch and that path.
- A thread started from a path inside a manually made git worktree shows no worktree path: it ran in the project root, not the manual worktree.
- Consequence: the Factory cannot create package worktrees itself and point a CLI thread at them. It launches each package with `--worktree <base-ref> --branch <package branch>`, reads the path from `thread show`, and the helper only merges and inspects those branches. SPEC F-107 is amended below. The delayed-launch race across restart and cancel is still untested (stays in S-A13 for Phase 2).

### Phase 2 core (2026-12-07; `factory/factory.ts`, `factory/lib/agents.mjs`, `factory/tests/in-t3-phase2.mjs`)

Verified in a real isolated T3 server with the Replay provider (9 of 9 checks): the plan gate waits with a summary and starts no agent before approval; approve launches one visible thread titled with the request-id token; the accept gate is reached; plan, decision and package records are written; a plan reject starts no agent; a plan edited after the question is refused as stale; an empty goal is refused and creates nothing. 27 node unit tests pass for settings, records, install, git helper and launcher.

Finding: with no project override the CLI starts threads at full-access, and the launcher's guard correctly refused that thread. A real install must set the project override first (the install command should do this; open item for ticket 05). The Replay provider's model id here is `showcase`.

### Build status, 2026-12-07 (autonomous run after the owner said "Do it all")

Built under `factory/`: install command, strict settings, 11 record types, git and merge helpers, launcher with request-id tracking, verification rules and verifier threads, evidence copy with caps and redaction, harness baseline, proposal evaluation, scheduling rules, pipeline rules, the `factory`, `factory-hook` and `factory-recurring` workflows, and a README with the six limits. 62 node unit tests pass; real isolated T3 runs pass 14 of 14 (gates, records, launch, verification, push hold, stale, reject), 5 of 5 (webhook, standing approval, overlap) and 4 of 4 (two hard kills, one author thread, cancel keeps branches).

Not done or not proven, stated plainly:
- F-901 pilot and Q-3: need a real provider and an owner-approved goal.
- The all-verifiers-pass path through merge, accept, push, draft PR is unit-tested but not seen end to end in T3, because Replay cannot emit a verdict line. A real `gh` pull request was never created.
- F-208 is wired into `factory.ts`: dependency ordering, harness-first check (`requireChecks`), bounded correction rounds with a diminishing-returns stop (seen in a real T3 run: `in-t3-rounds.mjs`, 3 of 3), and an integration-test step (`integrationCommand`, unit-tested only). Not done: running packages in parallel batches (they run one at a time), and a dependent package does not start from its dependency's merged work (dependencies order the run only).
- F-805 quota recovery (S-A11), the delayed-launch race (S-A13), reminders as a scheduled trigger, the fork build rerun and Windows behaviour.
- No independent Codex review of the built code, no commit, no push.

### Codex review of the built code (2026-12-07, medium effort), disposition

Fixed with a test that fails without the fix (68 unit tests, 14 real-server checks re-run): merge takes the exact verified commit and compares the settings file's tree entry (finding 1); push is bound to the reviewed commit and refuses a moved branch (2); the integration command runs in a clean checkout of the merged commit (3); a thread above the approved mode is refused (4, preflight still open); verifiers get the criterion text and checks and a checkout pinned to the candidate commit, and package-to-criterion mapping is validated (5); the verdict must be the last line of the final reply and a pass needs evidence (6); scope and evidence integrity are re-checked at merge (7); an adopted thread still running is not captured (8, partial); uninstall only removes known installed paths (9); large text is redacted, the goal cap counts earlier copies and temp sources are removed (10); duplicate or malformed package ids are refused (13); accept, push and release decisions are recorded (14, reason field not stored); each correction round has its own record names and the verification record carries the commit and commands (16); the four weak tests (17 to 20) assert real outcomes (18, the overlap test, is unchanged).

Still open, stated plainly: persisted launch intent before dispatch (8); replay safety of a half-completed plan or draft-PR step (11); template hash derivation, base-change check and registering active scopes for recurring and webhook starts (12); acceptance rejection stops the run instead of starting a new building round (14); package deadlines and a cancel-reconciliation command (15); symlink-aware containment (9); the overlap test (18).

Follow-up found while re-running the suites: `factory-hook.ts` and `factory-recurring.ts` imported `factory.ts`, and T3 Code then reported "factory@1 is defined twice" and dropped some of the three workflows, so the webhook suite failed intermittently. The triggers now start the Factory through `t3 workflow start` from a step instead of importing it. A running Factory now registers its file scope in the `factory/active` store key and releases it when it ends, so the overlap block (F-801) works in production, not only in a test that seeds the key (finding 12, partly; finding 18 fixed: the overlap test now needs the real skip reason and exactly one Factory run).

Results at that time (superseded below): 68 unit tests pass; real isolated T3 runs pass 2 of 2 (full-access refused, nothing created), 14 of 14 (gates, verification, push hold), 3 of 3 (correction round, diminishing-returns stop), 4 of 4 (two hard kills, one author thread, cancel), 6 of 6 (webhook, approval, real overlap).

### Second pass, 2026-12-07: open items closed and second Codex review

Correction: every restart result recorded above before this pass is void. The harness killed only the `t3.mjs` wrapper, so the server never restarted. The harness now kills the process group and fails if the port stays open. F-207.S1 and the two-kill checks pass on that basis (`in-t3-restart.mjs`, 4 of 4).

Built or fixed, each with a real-server or unit check: the all-pass path through merge, accept, push and draft pull request (scripted test agent and a stand-in `gh`); dependent packages start from their dependencies' merged work; independent packages and verifiers run in parallel up to `maxParallelPackages`; the 24-hour gate reminder (F-804); the question raised by an unclear launch (F-204); `approve.mjs` for standing approvals (F-802); release of a goal's file scope when it ends; refusal of an overlapping manual goal (F-801); package records keep their file scope; the Windows `t3.cmd` launcher.

S-A13 result: a cancel sent at launch left one author thread, found by its title token, and no verifier started. This is one timing, not a proof for every timing, so an unclear launch still asks the owner.

Codex review (medium effort), 12 findings, all changed in code: still-active threads after `--wait` (1); rejection of merged work (2, 6); overlap race and cross-project cleanup (3, 7); verifier mode ceiling (4); evidence check before a dependency merge (5); invalid approval is deleted (8); over-cap evidence keeps a source inside the git folder (9); withdrawn question raises no reminder (10); `stop.mjs` with a script entry (11); the third retry (12). Findings 5, 8, 9, 10 and 12 have no dedicated test.

Results: 77 unit tests pass. Real isolated T3 runs, all exit 0: phase1 2, phase2 14, rounds 3, cycle 4, restart 4, phase8 8, allpass 11, launch 7 (53 checks). The first six ran as one chain on the final source; allpass and launch were rerun after their checks were extended.

Not proven, because it needs something outside this build: F-901 pilot and Q-3 (a real provider and a goal the owner approves); S-A11 quota recovery (only the Claude, Codex and Antigravity adapters report a usage limit); S-A12 usage figures (same); a pull request on a real forge. Real-server runs were on Linux under WSL; on Windows only the unit tests ran. The fork build was not rerun.

Second Codex check of those fixes (medium effort), six findings. Fixed: a dependency must pass again in the current cycle (1); a blocked package no longer breaks the merge step (2); a goal ID already active in another run is refused, and registration now comes before any branch or record write (3); approval deletion leaves a renewed approval alone (4); a withdrawn acceptance question stops the run (5). Left as a limit (6): if a question is withdrawn and the run only processes it after the reminder time has passed, one reminder question is raised. Findings 1, 4 and 5 have no dedicated test, and these last fixes had no further independent review.

Final results on the final source: 77 unit tests pass. All eight real isolated suites exit 0: phase1 2, phase2 14, rounds 3, cycle 4, restart 4, phase8 9, allpass 11, launch 10 (57 checks). These replace the counts above.

### Pilot setup, 2026-12-07

The owner approved the pilot on this project and asked for the T3Code and AutoGPT checkouts to be replaced by notes (`references/`). The replay agent the tests need is copied to `factory/tests/vendor/replay`. Found while setting up: the desktop app runs its server under Electron, so the Factory's own CLI calls would have started the app instead. Fixed with `selfCli`, unit-tested; not yet seen on the desktop app. 78 unit tests pass and the eight real suites pass from the copied replay agent.

### Pilot findings so far, 2026-12-07 (F-901, real Claude Sonnet on the desktop app)

- The plan gate, goal branch, package worktree and thread launch work on the real server, and the desktop CLI fix (`selfCli`) holds.
- `thread start --wait` returns while a thread waits for a command approval. The Factory then asks its launch question. The message now says the thread may be waiting for approval, but each stop costs the owner two answers.
- In `auto-accept-edits` the author stopped on a read-and-test command. In `auto` the author finished (commit `835692c`), and both verifiers stopped on a test command with a shell variable.
- Follow-up to decide after the pilot: wait for a thread to settle instead of asking at the first approval stop.

### Pilot completed, 2026-12-07

Run `pilot2` on the desktop app with Claude Sonnet reached acceptance and the owner accepted it: one package, both verifiers passed, branch `factory/pilot2/main`, nothing pushed. No remote exists, so no pull request was opened.

Owner rules given during the pilot, now built: no deferred or unfinished work can pass; verifiers receive the goal text, criteria and task; agents inherit the starting thread's provider, model and access level through `start.mjs`, including Full access (this replaces ADR-09 for owner-started goals); otherwise auto mode is the default. The Factory now waits for a busy thread before asking. A withdrawn question is recorded as `Withdrawn`.

With Full access an agent can run `t3 workflow signal` and answer the Factory's own gates. Gates are then not a barrier against the agents.

86 unit tests and 58 real-server checks pass on this source. `start.mjs` and the settle wait are unit-tested and have not run on the desktop app.

### Effort inheritance and rules, 2026-12-07

Run `pilot3` was cancelled: its agents ran at the default high effort while the starting thread was at low. `start.mjs` now reads the thread's model options from T3 Code's database and passes them to every launch (F-208). 87 unit tests pass. F-208.S2 has not been shown on the desktop app. The shared Stop hook now challenges open work reported beside a blocker line or sent mid-turn.

Final source: 87 unit tests and all eight real-server suites pass. The leftover `factory/tests/dbg.mjs` is removed.

F-208.S2 shown on the desktop app (run `pilot4`): the author and both verifiers ran `claude-sonnet-5-6`, effort low, Full access, the same as the starting thread. One package merged and AC-1 passed. This supersedes the "not been shown" note above.

### Merge into main, 2026-12-07

Accepting a complete result now merges the goal branch into the base branch (F-705). 88 unit tests and all eight real-server suites pass, including the check that an accepted goal's files are on `main`. The accepted `pilot4` branch was merged by hand.

### Phase audit, 2026-12-07

Found by searching for library functions no workflow or command calls: the usage-limit warning (F-805b), the sleep warning (F-806), package worktree cleanup (F-107) and the harness proposal check (F-603, F-605) were tested but unreachable. All are now wired: both warnings are in the plan question, clean package worktrees are removed after the merge into the base branch, and `evaluate-proposal.mjs` judges a proposal. F-803 needs no queue: a recurring or webhook start checks its approval when it starts. 91 unit tests and all eight real-server suites pass.

Q-3: the pilots ran on `claudeAgent/claude-sonnet-5-6`.

### Self-improvement and project settings, 2026-12-07

F-902 (review after each run) and F-903 (`.factory.json`) are built. 95 unit tests and all eight real-server suites pass, and the version is installed. Not yet run on a real provider: the review step, which the server suites skip because their copy of the Factory is not a repository.

### Pilot5, 2026-12-07 (F-901, F-902)

Run `pilot5` reached a draft pull request in a disposable private test repository. The review ran on `gpt-6.3-astra` at medium effort, fixed the approval command's hardcoded 30 days, overlapping verifier roles and the test runner's target, and its change was merged into `main`.

F-904.S2 shown on the desktop app: a test agent launched by the Factory reported to the starting thread and settled itself. 99 unit tests and all eight real-server suites pass.

### New-project setup, 2026-12-07

The accepted pilot5 improvement is recorded in merge `1b5cbd4` and fix `5dc52ca`, superseding the earlier self-improvement implementation status. The open installer item from the phase 2 finding is addressed by `node factory/install.mjs setup`: it initializes a repository policy, optionally adds its missing T3 project mode, preserves existing settings, and requires the owner to review and commit the policy. `INSTALL.md` lists every recognized setting and the steps for a first goal.

Installer evidence: 98 unit tests passed. A fresh Git repository and separate T3 home were configured using the actual setup CLI twice; the second install reported unchanged and the unrelated project mode was preserved. Phase 2 now uses the same setup function against a registered project in the isolated Replay server; 14 checks passed, including the plan gate, restricted agent launches and record creation. All eight real-server suites passed (61 checks, zero failed); the run used a separate scratch wrapper and port 43997 because another checkout occupied the standard port 3999. The real-forge draft PR and actual quota-recovery event remain unverified; spend and forced interrupt remain deferred under PRD row 17.

Quota probe (owner approved, desktop T3 Code, 2026-12-07): workflow `e83756d43040cb7e87899b1a5a60c27c` launched one Antigravity Gemini 4 Neon author at `approval-required` in a disposable project. The author read the README and completed its turn with the exact heading, without edits or a quota error. The workflow was cancelled before verification completed. This proves the real launch route, not quota recovery: S-A11 remains dependent on an actual eligible usage-limit failure.
