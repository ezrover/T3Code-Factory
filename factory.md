# AI Software Factory — Consolidated Proposal

**Design history and current scope.** The owner approved the standalone design on 6 December 2026. Factory runs on stock T3 Code. The original proposal and its review checklist below explain the design. For current behavior see `factory/README.md`. For evidence and remaining limits see `plan/STATUS.md`.

**In one sentence:** the Factory turns a software goal you approve into reviewed, independently verified changes in your project, using the workflow engine, threads, review tools and harness you already have, and it stops for your decision at every consequential step.

| Pinned revision | Repository | State at inspection |
|---|---|---|
| `3067c4984715c28dfcd7eb85b434535ad210d8b5` | T3 Code (`pingdotgg/t3code`) | clean working tree |
| `835eab3dfedacd392c73bd48cbdee6ef4187d926` | AutoGPT (`Significant-Gravitas/AutoGPT`) | clean working tree |
| not published | Engineering harness (the owner's private repository) | clean working tree, read-only |
| `0.15.51-local.1` | pstack plugin, installed for Claude Code and Codex | installed copy, read-only |

**Evidence labels used throughout.** **S** = the cited code was read at the pinned revision. **E** = the file was confirmed to exist at the pinned revision, but its behaviour is taken from documentation. **D** = taken from the product's own user or internal documentation and not checked in code. **P** = proposed by this design. Nothing is labelled as runtime-verified, because no runtime check was run in this phase.

## 0. Decisions already made

These owner decisions are settled and the rest of the document follows them. The 2026-12-06 design approval was given before the standalone change below, and the owner re-approved the standalone design on 2026-12-06 after three Codex reviews (§21). The re-plan is in `plan/` (`PRD.md`, `SPEC.md`, `PLAN.md`, `TASKS.md`).

| Topic | Decision | Date |
|---|---|---|
| Focus | Improve the harness, and fit the Factory into T3 Code's existing features. **Model training is out of scope**: the Factory improves instructions, skills, rules, hooks and evaluations, never model weights. | 2026-12-04 |
| Standalone | **The Factory is built standalone with no change to T3 Code.** It is one folder a user drops into a project. A one-time install command copies its five workflow files (`factory`, `factory-hook`, `factory-recurring`, `factory-intake`, `factory-monitor`), their `factory-lib/` helpers and a manifest into `~/.t3/workflows/`, because stock T3 Code loads workflows only from there (ADR-01). | 2026-12-06 |
| How a run works (ADR-02) | **Gated workflow.** A Factory run is a versioned T3 workflow that stops at owner gates for plan, acceptance, push and release. | 2026-12-04, 2026-12-06 |
| Screens | **Stock T3 Code screens (no live status page, PRD row 18)**: the Workflows page to start a goal, Needs you for gates (plus an optional approval thread per waiting gate, `gates.approvalThread`), ordinary threads in the sidebar. `node factory/runs.mjs` prints an on-demand status page (PRD row 27, 2026-12-09). No sidebar group, Factory tab or gate card (§7). | 2026-12-06, 2026-12-09 |
| Agents | **Visible ordinary project threads started with T3 Code's thread tools**, tracked by the Factory. Not hidden `agent` steps. The Factory records each thread ID so a restart never starts one twice; the engine's checkpoint replay does not cover them. | 2026-12-06 |
| Answering gates (ADR-09) | **Any full-access session can answer a gate, as today.** `answeredBy` is only the client's label and is recorded with each answer. Agent threads run below Full access, but stock T3 Code checks the managed-policy ceiling, so a lower mode is not guaranteed to be refused. Owner override of the recommendation (app clients only). | 2026-12-06 |
| Agent permission mode | **A repository setting in `.factory.json`, defaulting to Auto.** A goal started from a thread takes that thread's access level instead, including Full access (ADR-09, ADR-10). | 2026-12-07 |
| Inherited settings | **Authors and verifiers use the starting thread's provider, model, reasoning effort and access level.** | 2026-12-07 |
| Finished work only | **A package with deferred, unfinished or unverified work does not pass.** | 2026-12-07 |
| Verification limits | **Also in `.factory.json`: at most 3 verification rounds per package by default.** ~~2 packages at once~~ superseded 2026-12-09 by ADR-12: packages run one after another on one branch. | 2026-12-04, 2026-12-09 |
| Verifier independence (ADR-05) | **A fresh thread on the same provider as the author.** Owner override of the recommendation (a different provider). The verifier shares the author's provider and may share its blind spots, so every verdict is labelled self-review. | 2026-12-06 |
| Evidence | **Copied into `factory/<goal>/evidence/`, capped at 25 MB per file and 250 MB per goal.** A larger file stays outside the repository and the manifest links it with its hash. Owner override of the recommendation (5 MB and 50 MB). | 2026-12-06 |
| How a run works inside | **The same sequence of agents and checks as pstack's `/poteto-mode`**, adapted so owner gates replace its autonomous merge (§11.1, ADR-11). | 2026-12-04 |
| Where records live (ADR-06) | **Everything stays in the project repository and is tracked in git**, committed to the hidden ref `refs/factory/<goal>/records`. The folder is `factory/` by default (`setup` writes `.factory-records`), movable with `factoryFolder` in `.factory.json`. | 2026-12-04, 2026-12-06 |
| Branches (no worktrees) | **One branch, `factory/<goal>/main`, checked out in the project folder. The Factory never creates a worktree and never has a second Factory branch.** If it cannot merge, it pauses and asks the owner. It never deletes an unmerged branch or a commit. Owner decision 2026-12-09, replacing the earlier worktree exception (ADR-12). | 2026-12-09 |
| Retention | Keep backups and evidence **until the goal is completed and accepted**, then ask the owner, one question at a time, whether to delete them (§11). | 2026-12-04 |
| Concurrency | **One active goal per project** (superseded 2026-12-09 by ADR-12; was: several Factories per project, each on its own branch). A second start in the same project is refused with "another goal is active in this project". Goals in different projects may run at once; a recurring or webhook start is skipped while any goal is active in its project, tracked in `store` key `factory/active` (2026-12-21; was: only when file scopes overlapped). | 2026-12-06, 2026-12-09 |
| Harness | **The baseline digests files in the harness repository only, and agents propose changes, never edit.** Installed plugin copies are not digested, and the baseline says so (§13). | 2026-12-06 |
| Review and release | **A Factory merge helper merges verified packages. A draft pull request is opened only after a `factory.push` gate.** | 2026-12-06 |
| Per-project settings | **`.factory.json` in the project root sets every Factory value, including each role's model and effort.** Empty model fields inherit the starting thread. | 2026-12-07 |
| Self-improvement | **Each run ends with a second model reviewing that session only and fixing the Factory.** Every Factory file may change; a fix is merged only with unit tests passing and nothing left open. | 2026-12-07 |
| Merge to main | **Accepting a complete result merges the goal branch into the base branch**, locally. A blocked merge asks the owner (`factory.merge`). | 2026-12-07 |
| Scheduling and long runs | **Stock triggers (`every`, `daily`, `webhook`) and `store` only.** Working windows are optional per project. One reminder after `limits.reminderMinutes` (default 1440, 24 hours). Recurring Factories skip the plan gate while their template is unchanged. Queued starts: approve the plan now. A sleeping host is warned about, never blocked. Quota stops are resumed by T3 Code's own thread-level recovery worker, which the Factory tolerates (§7.2). Added 2026-12-09: GitHub issue intake, the hourly project monitor, and admission checks (usage reserve, owner idle) for automatic starts (§7.2, §10). | 2026-12-06, 2026-12-09 |
| Tests | **Run only inside T3 Code**, on a throwaway server with its own home, Workflows on and the Replay provider. Owner override of the recommendation (self-contained Node tests). | 2026-12-06 |
| Design approval | **Re-approved by the owner on 2026-12-06 for the standalone design and plan, after three Codex reviews. The owner then gave the go; the build and its evidence are in `plan/PLAN.md`.** | 2026-12-06 |

**What you will see as the owner:**

| Step | What happens |
|---|---|
| 1. Install | You keep a Factory checkout anywhere and run `node factory/install.mjs setup --project <repo> --project-id <id>` once per project (`install` alone updates the workflows). It copies the workflows into `~/.t3/workflows/` and seeds `.factory.json`. Workflows (Labs) must be on. |
| 2. Start a goal | You start `factory` from the Workflows page, `t3 workflow start factory`, or `node factory/start.mjs goal.json --thread <id>` (inherits that thread's model, effort and access), with the goal, acceptance criteria and base branch. Recurring templates, a webhook, labelled GitHub issues (`factory-intake`) and the project monitor (`factory-monitor`) can also start goals. |
| 3. Plan review | A `factory.plan` question appears in Needs you (and, by default, in a "Needs approval" thread in the project sidebar). You approve or reject with a reason. |
| 4. Work review | Each agent is an ordinary thread under your project. The Workflows page shows the run and its agents; `node factory/runs.mjs` prints a one-page summary (no live status page, PRD rows 18 and 27). Gates arrive in Needs you and, where your alerts are set up, on your phone. |
| 5. Acceptance and release | You accept at `factory.accept` (a complete result is then merged into the base branch locally), approve any push at `factory.push` (only when a `remote` is set), and record the ship decision at `factory.release`. The Factory opens only a draft pull request (`forge: "gh"`). |


**Definition of success.** Every agreed acceptance criterion has current evidence from a verifier who is not the author. No known blocking defect remains. Untested or unknown behaviour is disclosed. "100% of the agreed criteria" is a measurable claim about that criterion set; it is not a guarantee that the software is perfect or bug-free, which no process can support.

## 1. Executive summary

The Factory is a **project-level feature of T3 Code**. It turns an owner's software goal into approved requirements, an architecture, a plan of work packages, independently verified candidate changes and an evidence-backed delivery report. Owner gates sit at every consequential step.

The recommendation is to **build almost nothing new**. T3 Code already provides the durable engine (Workflows), agent execution in ordinary threads (workflow steps and T3's thread tools), human gates (`ask` and the **Needs you** queue), worktree isolation (which the Factory deliberately does not use, ADR-12), diffs and inline review, pull requests and CI, a built-in browser and devices for verification, usage and quota accounting, layered project settings, a managed-policy floor, milestone events that drive mobile notifications, and an MCP surface for outside agents. The owner's engineering harness already provides the engineering method: `qa`, `qa-verification-skill`, `qa-verify-fix`, `tdd`, `spec-review`, the review legs, `qa-llm-evals`, `skillify`, and an adoption rule for harness changes.

The genuinely new pieces are small and justified one by one in §5. All of them live in one folder and none changes T3 Code:

1. **A Factory record set.** Plan revisions, requirements with IDs, work packages, candidates, verification records, decisions and harness proposals, stored as JSON and Markdown files in the records folder and committed to the hidden ref `refs/factory/<goal>/records`.
2. **Five workflows**: `factory.ts` runs the lifecycle; `factory-hook.ts` (webhook), `factory-recurring.ts` (daily 02:00), `factory-intake.ts` (GitHub issues, every 15 minutes) and `factory-monitor.ts` (project monitor, hourly) start goals. Helper modules sit beside them in `factory-lib/`.
3. **Owner gates** as `ask` questions of kind `factory.*`, answered from Needs you. Any full-access session can answer; the answer's client label is recorded (ADR-09).
4. **Visible agent threads.** Agents are ordinary project threads; no live status page (PRD row 18), and `node factory/runs.mjs` prints one on demand (PRD row 27). No new T3 screens.
5. **A harness baseline manifest and project overlay.** Digest-pinned, diffable and promoted only by the owner through the harness's own adoption rule.
6. **A repository settings file, `.factory.json`,** for the agent permission mode, verification limits, evidence caps and the harness repository path (ADR-10).
7. **A run pipeline that follows pstack's `/poteto-mode`** step for step, with owner gates where pstack would merge on its own (§11.1).
8. **An install command** that copies the workflows into `~/.t3/workflows/` (tracked by a manifest), seeds a project's `.factory.json` and runtime mode (`setup`), and can update or remove them.


A workflow finishing, or a model saying "done", never counts as acceptance. Acceptance needs criterion-level evidence from a verifier who is not the author, against the exact candidate revision. Release needs a separate owner decision.

```mermaid
flowchart LR
    G[Goal] --> R[Requirements and ADRs]
    R --> PG([Plan gate])
    PG --> W[Packages in turn on one branch]
    W --> V[Independent verification]
    V -->|insufficient| W
    V --> I[Integration]
    I --> AG([Acceptance gate])
    AG --> RG([Release gate])
```

## 2. T3 Code source architecture analysis

T3 Code is "not a harness": it drives provider harnesses such as Claude Code, Codex and ACP agents through one interface (D, `docs/user/faq.md`). In this design, **"the harness" means the owner's harness repository**, which those providers load. T3 Code is the host and the Factory runs inside it.

| Layer | What exists | Factory consequence | Label |
|---|---|---|---|
| Clients | Web (React/Vite), desktop (Electron, bundles the server), mobile (React Native). | The Factory adds no client code. The owner uses the Workflows page, Needs you, threads and HTML renders as they are. | S |
| Contracts | Effect Schema wire contracts in `packages/contracts`. `workflow.ts` defines `WorkflowRun` (status, version, `parentRunId`, tags, subject), `WorkflowStep` (kinds `step`, `wait`, `agent`, `ask`, `sleep`, `queue`; `threadId`, `environmentId`, `result`), `WorkflowQuestion` and `WorkflowRunReference` (issue, PR, thread, URL). | Factory records reference runs, steps, threads and PRs by these identities instead of copying them. | S |
| Orchestration | Event-sourced: `Orchestrator` → `EventSink` (projection and outbox) → `EffectWorker` (side effects after commit). Turn completion is not checkpoint settlement. | A candidate must point at a settled checkpoint or commit, never at "turn ended". | S/D |
| Workflow engine | `apps/server/src/workflows/`: durable runs, checkpointed steps, versioned definitions hot-loaded from `~/.t3/workflows/` (subfolders ignored; helpers can be imported), `ask` questions. Workflow files run with Node type stripping: erasable TypeScript only, `T3`, `Effect` and `Schema` as globals, Node built-ins importable. The `agent` step accepts `project`, `model`, `environment`, `workspace`, `runtimeMode`, `interactionMode`, `timeout` and a typed `returns` schema. Pools (`within`), triggers, `invoke` child runs and the shared `store` are documented in the user docs. | The Factory lifecycle is a workflow file. It needs no new engine. | S (agent step), D (the rest) |
| Workflow constraints | Labs feature, off by default. Runs advance only while the starting server is online. Failed agent steps pause for manual resume. Step retry defaults to none; the 5, 20 and 80 minute schedule belongs to run auto-resume. Old versions must stay defined while runs use them. | Unavailable states and recovery rules in §14. | D |
| Providers | Provider instances declare capabilities; general UI does not branch on vendor. `ModelCatalog` in `provider-core`. | Model choice uses declared capabilities only; nothing is emulated. | D (doc), E (`ModelCatalog`) |
| Usage | Two sources. **Live:** each turn carries `TurnTokenUsage` (`usageStatus` is `complete`, `partial` or `unavailable`) and thread context usage, in `providerRuntime.ts` and `orchestrationV2.ts`. **After the fact:** `UsageService` scans provider history and aggregates by day, provider, model and session (`usageAggregation.ts`), not by thread. Plus `usagePricing.ts` (input, output, cache read and cache write rates, context tiers) and `providerUsageLimits.ts` (`checkedAt`, windows, `zeroSpendCap`, unavailable states). | | S |
| Settings | `ProjectSettingsOverrides` in `packages/contracts/src/settings.ts`: per-project `defaultModelSelection`, `defaultRuntimeMode`, `providerInstances` enablement, `defaultProjectScripts`, `enableAgentBrowserAccess`, `enableAgentDeviceAccess`, `reviewGuideInstructions`, and sparse per-name `mcpServers` and `disabledSkills`. Resolution: project override → environment → `t3.json` → built-in default. | The project harness overlay maps onto keys that already exist; §13 adds only what is missing. | S |
| Policy | `apps/server/src/policy/`: `ManagedPolicy.ts` carries `maxRuntimeMode` and `webhookTasks` limits; `managedProviders.ts` restricts providers. Remote-access limits are documented. | This is the floor that no overlay can weaken. | S (named limits), D (rest) |
| Events | `MilestoneEvents.ts` defines `workflow.run_started`, `workflow.needs_input` and `workflow.input_resolved` alongside thread and approval events, published through `MilestoneHub`. The docs say these drive mobile push and MCP event subscriptions. | A Factory gate is an `ask`, so it appears in Needs you and in the workflow's question events. `workflow.needs_input` now has an emitter (`WorkflowStore.ts`), but phone delivery is unverified, so it is checked in Phase 0 (S-A4). No new notification system. | S (events), D (push delivery) |
| Review | `ReviewService` (branch commits, diff preview, file contents) and `PullRequestReviewGuideService`. | The candidate diff view reuses these. | S (`ReviewService`), E (guides) |
| Workflow MCP toolkit | `mcp/toolkits/workflow/handlers.ts`: `signal` answers a question and records `answeredBy` as the calling client's label. Access goes through `McpToolAccess.writesOwnerWork`, which requires the caller's broadest access (Full access, or the policy ceiling). An agent thread running at Full access passes that check. | Any full-access session can answer a Factory gate. The Factory runs agents below Full access and records the label with each answer (ADR-09). | S |
| Testing | `docs/internals/15_testing.md`: unit, browser tests, real-app scenarios (`vp run scenarios:prove`). `evals/` runs real models against model-facing text, with `--baseline` comparison and cases that cite their source. | The Factory's tests and its harness evaluations both reuse these patterns (§16). | S/D |
| Repo rules | T3's `AGENTS.md` "Hit every surface" checklist: entry points, clients, providers, agent reachability through MCP and scheduled tasks, contracts, reverse states, connection modes, languages, docs. | Used directly as the Factory's integration acceptance list (§4). | S |

## 3. AutoGPT architectural comparison

AutoGPT is a reference only. Its `autogpt_platform/` directory is under the PolyForm Shield licence and the rest of the repository is MIT. No platform code is copied.

| AutoGPT (source) | What it shows | Factory takeaway | T3 already has it? |
|---|---|---|---|
| `Graph`, `Node`, `Link` in `data/graph.py` | Versioned graphs of typed blocks | Work packages with typed inputs, outputs and dependencies | Partly: workflow steps, typed `returns` |
| `GraphExecutionMeta` in `data/execution.py` | Version, status, owner, timestamps and stats per execution | Keep the plan version separate from the run record | Yes: `WorkflowRun.version`, steps |
| `llm_registry/catalog_model.py` | A schema-versioned model catalog with credentials kept out | An auditable model catalog | Yes: `ModelCatalog` and usage pricing |
| `executor/cost_tracking.py` | Asynchronous cost records, with pending logs acknowledged | Separate estimated, observed and unsettled cost | Partly: usage scanning is after the fact |
| Executor tests (cancel, restart, fan-out, billing) | Failure-mode coverage | The same scenarios belong in Factory acceptance | Pattern only |

**Decision:** keep T3's engine. AutoGPT needs separate services, a database, Redis and RabbitMQ, and duplicating that would compete with T3's single-server, remote-ready design.

## 4. Feature integration map

This is one row per T3 Code user feature at the pinned revision. **Reuse** means the feature is used as it is. **Adapt** means it needs a small, named extension. **New** means a Factory addition. **None** means the Factory deliberately leaves the feature alone. The Factory changes no T3 Code code, so T3's own "Hit every surface" checklist applies to T3 Code, not to this folder. The Factory's own acceptance list is in `plan/SPEC.md`.

### 4.1 Execution and orchestration

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Workflows (Labs) | Runs the Factory lifecycle as `factory`, a user-level workflow file. Gates are `ask` steps with question kinds `factory.plan`, `factory.accept`, `factory.push` and `factory.release`. Tags carry project and plan revision. | Reuse | `workflows/workflow.ts` | S |
| Workflow `agent` steps | **Not used for Factory agents.** They run in hidden threads. Factory agents are visible threads started with T3's thread tools (owner decision 2026-12-06). | None | `workflowAgent.ts` | S |
| `within` pools and `concurrency` | ~~Caps parallel work packages (default 2)~~ Not used since 2026-12-09 (ADR-12): packages run one after another on one branch | None | `docs/user/workflows.md` | D |
| `invoke` child runs | Not used. Visible threads are not agent steps, so packages are tracked in the Factory's own records. | None | `WorkflowRun.parentRunId` (S); `invoke` (D) | S/D |
| Workflow `store` | Run-to-run memory such as standing approvals. It is not the record of truth; the files are. | Reuse | `t3 workflow store` | D |
| Subagents and `delegate_task` | Ad-hoc research or reviews started from a Factory thread. A child never exceeds its parent's permission mode. | Reuse | `docs/user/subagents.md` | D |
| Scheduled tasks and webhooks | `factory-recurring` (`daily("02:00")`) and `factory-hook` (`webhook("factory")`, body `{"template":"<name>"}`) start approved templates; `factory-intake` (`every("15 minutes")`) turns labelled GitHub issues into goals; `factory-monitor` (`every("1 hour")`) audits registered projects. Webhook payloads are untrusted data. | Reuse | Stock workflow triggers (`every`, `daily`, `webhook`) in `triggers.ts`; scheduled tasks are not extended | E/D |
| Triage | None. Triage diagnoses T3 Code itself, not the project. | None | `docs/user/triage.md` | D |

### 4.2 Threads, workspaces and code

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Threads and sidebar | Factory agent threads are ordinary project threads started with T3's thread tools. They show in the sidebar like any other thread. There is no Factory group. | Reuse | `docs/user/thread-sidebar.md` | D |
| Branch (no worktrees) | One branch for the whole goal, `factory/<goal>/main`, checked out in the project folder. Packages run one after another on it; the integration check runs on a detached HEAD in the same folder and returns to the branch. The Factory refuses every `git worktree` call (ADR-12). | Reuse (git) | `docs/user/project-settings.md` | D |
| Multi-repo projects | A plan may span repositories, and each package names its repository | Reuse | `docs/user/multi-repo-projects.md` | D |
| `t3.json` actions | Verification uses the project's own `test` and `lint` actions, so the commands are the project's, not the agent's | Reuse | `docs/user/t3-json.md` | D |
| Diffs and inline review | The owner opens a package's thread and the Diff pane on its branch. Line comments go back to the author thread as feedback. | Reuse | `ReviewService.ts` (S), `DiffPanel.tsx` (E) | S/E |
| Checkpoints and revert | A candidate records the settled checkpoint or commit. A failed package rolls the goal branch back to the commit before it; the discarded commits stay reachable through a hidden ref. | Reuse | `CheckpointDiffQuery.ts` | E |
| Terminal | Owner inspection only. The Factory does not script terminals. | Reuse | `docs/user/terminal.md` | D |
| Composer | The goal is entered through the workflow start form on the Workflows page. Attachments and citations work in the threads. | Reuse | `docs/user/composer.md` | D |
| Activity log | The source of the commands a verifier actually ran, cited from verification records | Reuse | `docs/user/activity-log.md` | D |
| Portable handoffs | When a run switches provider for an independent review, review threads start fresh instead of inheriting the author's context | Adapt: the Factory passes "fresh context" explicitly | `docs/user/portable-handoffs.md` | D |
| Thread migration (V1→V2) | None | None | `docs/user/thread-migration.md` | D |

### 4.3 Verification surfaces

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Built-in browser | Web acceptance runs. Recordings and screenshots become evidence files. Agent browser access is gated per project. | Reuse | `enableAgentBrowserAccess` override | S |
| Devices | Mobile acceptance runs through the device tools, with screenshots as evidence. Gated per project. | Reuse | `enableAgentDeviceAccess` override | S |
| HTML renders and MCP apps | Not used as built: there is no rendered status page; the delivery report is `delivery-report.json` and `node factory/runs.mjs` prints Markdown | None | `docs/user/html-renders.md` | D |
| SnapShots | Owner-attached evidence of desktop app state | Reuse | `docs/user/snap-shot.md` | D |
| Question attachments | The owner can attach files when answering a Factory gate | Reuse | `docs/user/question-attachments.md` | D |

### 4.4 Source control and release

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Pull requests | The release path. An accepted, release-authorized candidate becomes a PR through the existing tools. Merge takes an `expectedHeadSha` and refuses if the head moved. | Reuse | `mcp/toolkits/pullRequests/handlers.ts` | S |
| PR watch and CI | After the release gate, the run waits on CI through PR watching. A failed check returns the run to verification. | Reuse | `docs/user/source-control.md` | D |
| Review guides (beta) | After push approval, Factory puts review instructions and the approved criteria in the draft description. It leaves the project’s `reviewGuideInstructions` setting unchanged. Before that there is no pull request, so no guide. | Adapt: the plan supplies the instructions | `reviewGuideInstructions` override (S); guide service (E) | S/E |
| Issues (GitHub, Linear, Jira and others) | GitHub only, as built: `factory-intake` polls `factory/intake` repositories every 15 minutes through `gh` and starts a goal from the oldest open issue an instructor labelled `factory:ready` (§7.2). | Reuse | `WorkflowReferenceKind.issue` | S |
| Git push hooks below Full access | The owner always sees the push-hook prompt. The Factory never works around it. | Reuse | `docs/user/permission-modes.md` | D |
| Branch cleanup | When a goal ends (not cancelled) and `merge.removeBranches` is on, the Factory safe-deletes (`git branch -d`) `factory/<goal>/main`, which succeeds only once its work is in the base branch, plus its hidden refs. Any unmerged branch (accepted but not merged, rejected too often, withdrawn or stopped) stays with its refs and blocks a new Factory branch until the owner decides; a cancelled run keeps its branch. Nothing is lost. | Reuse | `docs/user/project-settings.md` | D |

### 4.5 Models, cost and providers

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Model catalog and picker | The work-package model proposal lists only models the catalog and the instance declare | Reuse | `ModelCatalog.ts` | E |
| Usage page | As built, the Factory reads T3 Code's provider usage cache (`~/.t3/caches/*.json`) for admission (§10) and prints current usage in the plan question; spend tracking and a per-run roll-up were removed (2026-12-07). The Usage page remains the after-the-fact view. | Reuse | `TurnTokenUsage`, `usageAggregation.ts`, `UsagePage.tsx` | S/E |
| Custom prices | Estimates use owner-set prices where present and are otherwise marked unpriced | Reuse | `UsagePriceOverrides.tsx` | E |
| Text generation models | Thread titles and commit/PR text for Factory threads use the configured generator | Reuse | `docs/user/text-generation.md` | D |
| Per-project providers | The plan may only pick providers enabled for the project | Reuse | `providerInstances` override | S |
| Provider pages (Claude, Codex, Grok Build, OpenCode, Antigravity, Kiro, Pi, Muse, fx, ACP) | Each needs a recorded decision. Differences that matter: support for `disabledSkills` (Claude, Codex and OpenCode only), Auto mode support, and MCP server support (not Muse or Pi). | Reuse, with a per-provider capability table in §13 | `docs/user/tools.md`, `permission-modes.md` | D |
| Provider updates | None. The Factory reports an outdated provider as a blocker and never updates it unasked. | None | `docs/user/updating.md` | D |

### 4.6 Settings, policy, security and governance

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Project settings and inheritance | Harness overlay keys (`mcpServers`, `disabledSkills`, `defaultRuntimeMode`, `defaultModelSelection`) use the existing layers. The layers icon already shows the inheritance chain. | Reuse | `ProjectSettingsOverrides` | S |
| MCP servers and skills | Project-level skill visibility and MCP servers come from the overlay | Reuse | `settings.ts` `mcpServers`, `disabledSkills` | S |
| Skill discovery | Not built: agents load the Factory's own `factory/skills` copy (or `harness.agentsRepoPath`); the harness digest is recorded in the plan | None | `providerSkills.ts` | S |
| Permission modes | Each package runs at the plan's approved mode. Gates never escalate a mode. | Reuse | `docs/user/permission-modes.md` | D |
| Managed policy | The floor. The Factory reads it (for example `maxRuntimeMode`, `webhookTasks`) to grey out impossible choices and never edits it. | Reuse | `ManagedPolicy.ts` | S |
| Secrets | Agents request secrets through private cards. Factory records never hold secret values. | Reuse | `docs/user/secrets.md` | D |
| Telemetry | No prompts or files are sent. Factory events reuse the existing product-usage events only if the owner keeps telemetry on. | None, beyond the existing behaviour | `docs/user/telemetry.md` | D |
| Open-source licences | Third-party code introduced by a candidate is a review finding (licence check) | Adapt: a verification check | `docs/user/open-source-licenses.md` | D |

### 4.7 Remote, notifications and access

| Feature | Factory touchpoint | Mode | Anchor | Label |
|---|---|---|---|---|
| Remote access and T3 Connect | Runs and records stay on the environment that owns the project. Records never move between hosts. | Reuse | `docs/internals/05_remote.md` | D |
| Linked environments | Not used in the first version. Everything runs on the owning environment. | None | `WorkflowStep.environmentId` | S |
| Background service | Recommended for long Factory runs, because runs only advance while the host is online | Reuse | `docs/user/background-service.md` | D |
| Mobile notifications, Live Activities and widgets | A gate is an `ask`, which Needs you lists. Whether it alerts a phone is unproven (Spike S-A4). Phone alerts need four things: the environment linked to T3 Connect, a signed-in cloud account on the phone, notification permission, and managed policy that allows Connect. The Factory does not check these (not built); a gate also opens a "Needs approval" thread in the project sidebar by default. | Reuse | `MilestoneEvents.ts`, `AgentAwarenessRelay.ts` (S); push delivery (D) | S/D |
| Outside agents (MCP) | External clients can read Factory status. Starting or signalling runs needs the broadest access, as today, so a full-access outside agent can answer a gate; its label is recorded (ADR-09). | Reuse | `McpToolAccess.writesOwnerWork` | S |
| Guest links | Guests may watch a Factory thread. Guest messages already wait for owner approval. | Reuse | `docs/user/guest-links.md` | D |
| Voice input | Dictating the goal and gate reasons | Reuse | `docs/user/voice-input.md` | D |


## 5. Existing versus required capability matrix

| Required capability | Existing T3 or harness capability | Gap | Addition and justification |
|---|---|---|---|
| Durable multi-stage process | Workflow engine | Definitions load only from `~/.t3/workflows/` | **New: an install command** that copies the Factory workflows and helpers there and can update or remove them. No T3 Code change. |
| Owner decision queue | `ask` plus **Needs you** plus mobile push | Any caller with Full access, including an agent thread at Full access, can answer | **Unchanged rule, recorded answers** (ADR-09). Question kinds `factory.*` reuse existing filtering. |
| Goal, requirements and ADR documents | Composer; harness `grilling`, `domain-modeling`, `to-spec` | No typed, revisioned plan with stable requirement IDs | **New: `FactoryPlan` files.** Needed so approvals bind to an exact revision. |
| Work packages with dependencies | `invoke`, `within`, `to-tickets` | No criterion-to-package links | **New: `WorkPackage` records.** Needed for traceability. |
| Candidate identity | Checkpoints, commits, worktrees | No record tying a candidate to its package and plan revision | **New: `Candidate` record**, pointing at an existing commit |
| Independent verification | Review skills, separate threads, provider choice | No rule that blocks author self-certification | **New: `Verification` record plus a role check** (§11) |
| Evidence storage | Activity log, browser recordings, attachments | No manifest with hashes; evidence is not tied to a commit | **New: evidence manifest.** A workflow code step copies evidence files into `factory/<goal>/evidence/` under the size caps and commits them with their SHA-256 hashes to the Factory branch. |
| Model selection | Catalog, project default model, harness `model-policy.json` | No per-package justification record | **New: a justification field** on the package; no new selector |
| Harness inheritance | Settings layers, `disabledSkills`, `mcpServers`, harness repository symlinks | No digest-pinned baseline; no drift check | **New: baseline manifest plus drift check** (§13) |
| Harness improvement | harness adoption rule, `skillify`, T3 `evals/` pattern | No proposal record linked to its evidence | **New: `HarnessProposal` record** |
| Repository Factory settings | `t3.json` (two keys feed project settings), `ProjectSettingsOverrides.defaultRuntimeMode`, managed `maxRuntimeMode` | No tracked file for Factory limits | **New: `.factory.json` with a JSON schema (ADR-10)**, read from the default branch |
| Agent sequence for verified output | Visible agent threads launched from workflow code steps, pstack skills installed through the harness | No step order tying them together | **New: `factory` workflow steps per §11.1** |
| Delivery report | HTML renders, PR description | No standard report contract | **New: `delivery-report.json`** in the goal's records, fed by the records and the done signals |

## 6. Architectural decision records

**ADR-01 — Build standalone on stock T3 Code; do not fork or change it, and do not embed another platform.** The Factory is one folder with an install command. It uses T3's engine, threads, settings and screens as they are. AutoGPT is a reference only (licence and operating weight). *Trade-offs:* Workflows is a Labs feature, so the Factory inherits its maturity; features that need a T3 change (a sidebar group, a Factory tab, a gate card, refusing an agent's gate answer, skipping the quota worker) are not delivered, and each limit is stated in the Factory's README.

**ADR-02 (owner approved 2026-12-04) — A Factory run is a versioned T3 workflow with owner gates.** The run starts agent threads for authoring, verifying and integrating, within the permission mode, providers and file scope the owner approved at the plan gate. It stops at `ask` gates for plan approval, acceptance, push and release. *Rejected:* a review-only workspace that never starts work, because it makes the owner carry every hand-off and does not use the engine they asked about. *Also rejected:* an unattended pipeline, because acceptance and release must stay owner decisions. *Guardrails:* a gate answer never raises a permission mode. Push, PR, merge and deploy each require their own release gate. *Shipping:* `factory` is a user-level workflow file installed into `~/.t3/workflows/` by the folder's install command, which refuses to overwrite a different file without a flag. Old versions stay defined while runs use them. A user who wants to customise it copies the file under another name.

**ADR-03 — Evidence is bound to identity.** Every verification cites the plan revision, package, candidate commit, test revision and verifier. Changing any of them makes earlier results historical. Failed and inconclusive results are kept.

**ADR-04 — The environment that owns the project owns its Factory records.** Remote clients show which host that is. Linked-machine work reports back to it. Records never move silently.

**ADR-05 — Independence is structural, within the owner's choice.** A verifier must run in a different thread with fresh context and must not have authored the candidate. *Owner decision 2026-12-06:* the verifier runs on the same provider as the author. That is weaker than a different provider, because both may share blind spots, so every verdict is labelled self-review. A different model name alone does not prove independence. `verification.crossFamily` in `.factory.json` can ask for a different provider (`prefer` or `require`).

**ADR-06 (owner decision 2026-12-04, updated 2026-12-06) — Everything stays in the project repository and is tracked in git.** Plans, requirements, ADRs, packages, candidates, verification records, decisions, evidence manifests, evidence files, the harness baseline and harness proposals are JSON and Markdown files under a tracked `factory/<goal-slug>/` folder at the root of the project's first repository. The folder can be moved with a key in `.factory.json`; `t3.json` is not touched. *Branches:* each goal has a Factory branch, `factory/<goal-slug>/main`, checked out in the project folder (no worktree; ADR-12). Packages are commits on that one branch, not branches of their own. *Worktrees (owner, 2026-12-09, ADR-12):* none. The Factory never creates a worktree; the exception recorded here on 2026-12-06 is withdrawn. It deletes only the merged Factory branch, once the goal is merged, and never an unmerged branch or a commit. Settings are read from the repository's default branch so a goal cannot loosen its own limits. Plan revisions and gate decisions are committed on the Factory branch. Each work package, in turn, commits its candidate code on that branch. Verification records and evidence are committed to the Factory branch by a workflow code step after each check, not by the author, so an author cannot rewrite its verdict. Each package's commits are already on the Factory branch. Record files keep project and environment IDs for provenance, and a reader ignores them when they do not match the local project. *Commit authority:* approving the plan gate authorizes the Factory to commit to that goal's local Factory and nothing else. Pushing, opening a PR and merging to the default branch stay behind the `factory.push` and `factory.release` gates. *Why it works in place:* tracked files exist in the one checkout, and the Factory never deletes unmerged commits. The Factory's helper modules read records from git. *Trade-offs:* evidence grows the repository (caps in ADR-10 and §20), and records you commit live in project history, including after a later cleanup commit. **As built (updated 2026-12-09), where this differs:** record and evidence files are written into the records folder (default `factory/`, excluded from git status through `.git/info/exclude`) and committed to the hidden ref `refs/factory/<goal-slug>/records`, which is never merged or pushed. Package agents commit their code on `factory/<goal-slug>/main`, one after another; there are no package branches. Evidence files over the caps stay in `.git/factory-evidence/<goal>/` and are linked by hash.

**ADR-07 — The harness stays in the harness repository.** The Factory reads a baseline manifest pinned to a harness commit and keeps a project overlay. Promotion to the global harness is an ordinary harness repository change, evaluated under the harness adoption rule and committed only on the owner's command. The Factory never writes to the global harness, provider config or hooks.

**ADR-08 — Model training is out of scope.** Improvement happens only through instructions, skills, rules, hooks, evaluations and model routing.

**ADR-09 — Gate answers are recorded; any full-access session can give one.** *Revised 2026-12-07.* (1) A goal started with `start.mjs` runs its agents at the starting thread's access level. Other goals use the settings mode, default Auto. (2) Any session at Full access, including a command-line session, can answer a `factory.*` gate. `answeredBy` is only the client's label, so the workflow records it with each answer. (3) Stock `writesOwnerWork` checks the caller against the managed-policy ceiling, so a lower mode is not guaranteed to be refused. *Rejected:* owner-only gates, which stock T3 Code cannot enforce. *Trade-off:* a goal started from a Full access thread has agents that can run any command and answer the Factory's own gates, so gates are no barrier against them. The owner accepted this on 2026-12-07.


**ADR-10 (owner direction 2026-12-04) — Repository-wide Factory settings live in `.factory.json`.** One tracked file at the root of the project repository holds the agent permission mode, the optional working window and the verification limits for every goal in the repository. *Defaults:* `auto`, 3 rounds per package (the earlier "2 packages at once" default was withdrawn 2026-12-09, ADR-12). *Precedence:* managed policy ceiling, then `.factory.json`, then the built-in defaults; the plan gate may tighten a value for one goal but never loosen it past the file. *Snapshot:* the plan gate copies the effective settings into the plan revision, so editing the file never changes a run in progress. `start.mjs` warns when `.factory.json` is uncommitted or differs from the committed copy, because only the default branch's copy counts. *Editing:* by hand or by an agent the owner asks, then committed by the owner. *Protection:* package file scopes always exclude `.factory.json`, and a workflow code step rejects any candidate whose diff touches it, so an agent cannot raise its own limits. *Validation:* the file is parsed as strict JSON (no comments or trailing commas, unknown keys kept) and checked against a JSON schema at the boundary; an invalid file blocks new runs with the field and the reason named, and nothing falls back silently. Full schema in §12.

**ADR-11 (owner direction 2026-12-04) — A Factory run follows pstack's `/poteto-mode` sequence.** Each run uses the same agent roles, order and verification standard as poteto-mode's Feature, Multi-phase plan, Autopilot-full and Shipping playbooks (§11.1). *Adapted, not copied:* the pstack Claude Code adapter itself ranks the user's rules above every pstack step, so owner gates replace pstack's autonomous push and merge, one branch in the project folder replaces pstack's per-owner remote machines, and T3 provider instances replace pstack's per-role model list. The Factory uses pstack only through its Claude Code and Codex adapters and depends on no Cursor product or feature. *Reused as-is:* the bundled skills (`architect`, `arena`, `swarm`, `interrogate`, `show-me-your-work`, `create-verification-skill`, `deslop`, `no-comments`, `blast-radius`, the principle skills) load from the installed pstack plugin through the harness baseline (§13); the Factory never forks them.

**ADR-12 (owner decision 2026-12-09) — No worktrees, one branch.** The Factory and every agent it starts never create or use a git worktree, in any project, and at most one Factory branch exists per repository (`factory/<goal>/main`, or the one improvement branch). It is checked out in the project folder and the packages run one after another on it. This replaces the earlier written worktree exception and the per-package branches. Consequences: a goal needs a project folder with no uncommitted changes to tracked files (the Factory never stashes or discards); a second goal in the same project is refused at start ("another goal is active in this project") and can be started again once the first ends; verifiers read the one checkout and any change they make fails the round; the merge into the base branch happens in place, and if it cannot (a conflict, uncommitted work in the way, a moved base, a failing check) the run pauses at `factory.merge` and asks the owner. The helper refuses `git worktree` calls, a post-thread check stops the run if a worktree or a second branch appears, and `no-worktree.test.mjs` fails if shipped code or skills bring one back.

## 7. Factory UX on stock T3 Code

The Factory changes no T3 Code code, so it uses the screens T3 Code already has. Nothing here is a Factory-specific screen; `node factory/runs.mjs` prints a Markdown status page on demand.

| Job | Where it happens |
|---|---|
| Install | Run `node factory/install.mjs install` once (or `setup --project <repo> --project-id <id>` per project). It copies the five workflow files, the `factory-lib/` helpers and a manifest into `~/.t3/workflows/` (or `T3CODE_WORKFLOWS`, or `T3CODE_HOME/workflows`). `setup` with a project ID refuses when Workflows (Labs) is off. A foreign file blocks the install unless `--force`. |
| Start a goal | Start `factory` from the Workflows page, with `t3 workflow start factory --input '<json>' --key <goalId>`, or with `node factory/start.mjs goal.json --thread <id>` (inherits the thread's provider, model, effort and access). The payload carries goal, criteria, base branch and optional packages, file scope, `remote`, `forge` and `integrationCommand`. |
| Decide | Each gate is an `ask` in **Needs you**: `factory.plan`, `factory.accept`, `factory.push`, `factory.release`, plus `factory.launch`, `factory.merge` and `factory.improve` when something is blocked. Its title carries the summary, and choices that can require a reason. By default a "Needs approval (<gate>): <goal>" thread also opens in the project sidebar. Answering from any client records `answeredAt` and the client label. |
| Watch agents | Each agent is an ordinary project thread in the sidebar. The owner can open it, read it and steer it. |
| Watch the Factory | No live status page (owner decision 2026-12-07, PRD row 18). Use the Workflows page for runs and agent threads, Needs you for gates (each question carries a short summary), `node factory/runs.mjs` for a one-page summary (Needs you, Running or waiting, Paused, Skipped, Other states, Ended; PRD row 27), and the goal's `run-<run id>.log`. |
| Stop | `t3 workflow cancel <run>` stops new steps; `node factory/stop.mjs <goalId> --project <path>` then marks open packages stopped and lists the threads still running so you can stop them yourself (no stock interrupt route, PRD row 17). A cancelled run keeps its branch and commits. |
| Concurrency | One active goal per project (ADR-12, 2026-12-09; superseded: several Factories per project). A second start in the same project is refused; goals in different projects may run at once. |
| Finish | A finished or stopped Factory leaves its records readable. Archiving is the owner's request. |

**States the owner must be able to see** (in the question text, the Workflows page or the `runs.mjs` page; rows marked *not built* are design intent):

| State | Shown as |
|---|---|
| Workflows (Labs) off | "Factory needs Workflows on". Records cannot be read through the Factory while it is off, because the code runs inside the workflow engine. |
| Run paused after a failed step or thread | The pause reason and the Workflows page **Resume** |
| Provider lacks a needed capability | The package is blocked and the missing capability is named. There is no silent fallback. |
| Managed policy forbids a choice | The choice is refused and the policy is named |
| Gate alerts off | *Not built*: the Factory does not check alert prerequisites. The plan question warns about host sleep and disabled quota recovery. |

**Limits of standalone** (also in the Factory's README): no sidebar group, Factory tab, live status page or Approve-button card; any full-access session can answer a gate and the answer is only labelled; agent threads are tracked by the Factory and not replayed by the engine; cost and ceilings depend on what a step can read; same-provider verification shares the author's blind spots; records are unreadable while Workflows is off.

**Accessibility.** The Factory reuses T3 Code's own screens, so keyboard and screen-reader behaviour is T3's. The `runs.mjs` page and gate questions give status in text, never by colour alone.

### 7.2 Scheduling and long-running Factories (decided 2026-12-06)

A Factory may run for days. Its length is set by gates, not the clock: while it waits at a gate it waits until you answer, without losing state.

**Owner decisions**

| Topic | Decision |
|---|---|
| Issue intake (2026-12-09, PRD row 26) | `factory-intake` polls every 15 minutes, because a GitHub webhook cannot reach a local server. An issue becomes a goal only when a listed instructor applied `factory:ready`; renames are judged by event order, untimed labels and partial GraphQL answers refuse, and text inside HTML comments is ignored. The label is swapped for `factory:claimed`, only claims by a listed instructor or `claimants` account count (an untrusted `gh` login claims nothing), the first claim comment wins across machines, and a failed goal start returns the issue to `factory:ready`. The goal has no packages, so planners write them and the plan question shows them. |
| Project monitor (2026-12-09) | `factory-monitor` ticks hourly (`every("1 hour")`) for projects registered with `node factory/monitor.mjs add <config.json> [--apply-mode]` (store key `factory/monitors`). Each project has its own cadence (`intervalMinutes` or `intervalHours`, default 60; `add` refuses less, because the trigger is hourly) and is skipped at no model cost when not due, idle, already holding an open monitor goal, or its provider is below the usage reserve. In `factory` mode it also waits while any other goal is active in the project, then audits the whole time it waited (2026-12-21). It runs a read-only `self-improve` audit thread on recent threads, deduplicates findings in `.agents/factory-monitor/ledger.jsonl`, then either writes proposals (`mode: "propose"`) or queues a gated goal `mon-<name>-<ms>` (`mode: "factory"`, the default) that waits at the plan gate. Per-project `provider`, `model`, `options` and `runtimeMode` (including `full-access`) apply only to that project; `--apply-mode` writes that project's `defaultRuntimeMode`. `run-now` forces a tick. |
| Status page (2026-12-09, PRD row 27) | Still no live page. `factory/runs.mjs` prints one on demand from `t3 workflow list` and `questions`, including pause/skip reasons, an "Other states" section, and `request.kind` fallback. |
| Quota or rate-limit stop | **T3 Code's thread-level recovery worker resumes a stopped agent thread at the provider's reset time.** The Factory waits on its threads and tolerates a resumed turn without starting a second agent. |
| Working windows | **Optional per project**, off by default, set in `.factory.json`. As built, the window gates only automatic starts (recurring, webhook and issue intake); a started goal runs to its next gate. Manual and monitor starts ignore it. The in-run checkpoint pause is not built. |
| Gate reminders | **One reminder `limits.reminderMinutes` after the gate is raised** (default 1440, 24 hours), asked as `<gate>-reminder`, then no more. The question stays in Needs you. |
| Alert path | **Reuse T3's alerts and warn when they are off.** No separate Factory notification system. |
| Base branch moved | **As built:** a standing approval ends when the base branch changed outside the approved scope since approval (`approvedBase`); before merging an accepted goal, the Factory rechecks it on the moved base (`recheckBeforeMerge`) and asks at `factory.merge` if that fails. |
| Recurring Factories | **Allowed from a saved template** through stock `every` or `daily` triggers. An unchanged template starts without a plan gate (a standing approval kept in `store`). |
| When a standing approval ends | The plan gate returns if the template changed, the base branch changed outside the approved file scope, or the approval is older than `limits.approvalDays` days (default 30). The approval command reports the configured lifetime. Acceptance, push and release gates always ask. |

**Design that follows from them**

- **Queued start** (design, not built). A goal can be set to start at a given time. You approve the plan now and the work starts at that time. If the base branch changes inside the file scope, the scope changes or the estimate rises above the approved one before then, the approval ends and the plan gate returns.
- **Always-on host.** The Factory runs on the owning server. At the plan gate, a host that is not a background service gets a warning that a long Factory may stop when it sleeps. Nothing is blocked, and a Factory is never moved to another machine without a gate (§14).
- **Recovery after a gap** (design; as built, only the merge-time recheck above exists). On resume the Factory compares the base branch with the last verified state. New commits that touch nothing in the file scope are merged in automatically and logged. Commits that touch scoped files raise a gate showing what changed.
- **One lead thread.** The workflow starts a single coordinating thread when useful and relies on the provider's context compaction. The tracked record, not the chat, is the source of truth for plan, decisions and state, and the thread re-reads it after compaction (P).

**How each part uses T3 Code's existing features**

| Need | T3 Code feature used | Evidence |
|---|---|---|
| Run survives restarts and long waits | Workflow checkpoints every step and resumes after a restart. Runs advance only while the owning server is online. | D |
| Start later, recurring Factories | Workflow `daily` and `every` triggers. The trigger starts a Factory from a template. | D |
| Wake a waiting Factory from outside (CI, an issue) | Workflow signals and webhooks, with the engine's delivery dedupe and rate limit. Payloads are untrusted data. | D |
| Quota stop and resume | The thread-level `UsageLimitRecoveryWorker` resumes a failed thread after its usage-limit reset. | S |
| Limit how much runs at once | One active goal per project, tracked in `store` key `factory/active`; packages run one after another (ADR-12). | D |
| Gate alerts and reminders | `ask` appears in Needs you. Whether it alerts a phone is checked in Phase 0 (S-A4). The reminder is a timed step in the workflow. | D |
| Failed steps | Run auto-resume (5, 20, 80 minutes) and the manual **Resume** for failed agent steps. Step retry defaults to none. Failed Factory threads are visible threads and are resumed through the thread tools. | D |
| Control from a phone or another machine | Remote access, T3 Connect and the existing mobile app. | D |
| Evidence of what ran | Checkpoints, thread history and the run's recorded answers (who, when, why). | D |

**What stock T3 Code does not have, and what the Factory does about it**

| Gap | What the Factory does |
|---|---|
| No view of queued and recurring starts | `node factory/runs.mjs` lists waiting, running, paused, skipped (with reasons) and ended runs; templates live in `store` (`t3 workflow store list factory/templates`) |
| No working windows | Window check before each new step, with a checkpoint pause at the end |
| `daily` runs are skipped if the host was offline for more than 10 minutes | Never made up later; the owner can start one by hand. Skipped runs show in `runs.mjs` and `t3 workflow list --status skipped`. |
| A gate waits until answered, so it can go unnoticed | One reminder after `limits.reminderMinutes`; an approval thread in the sidebar; the question stays in Needs you |
| No standing-approval concept | `node factory/approve.mjs <template>` writes `factory/approvals/<name>`: template hash, approved base and scope, and the `limits.approvalDays` expiry (default 30) |
| No host heartbeat shown to the owner | *Not built.* The plan question warns that a sleeping host stops the run. |
| Visible threads are not replayed by the engine | The Factory records each thread ID before the next step so a restart never starts a second agent |

## 8. System and component diagrams

```mermaid
flowchart TD
    O[Owner: Workflows page, Needs you, threads] --> WE[Workflow engine running factory from ~/.t3/workflows]
    MP[Managed policy] -.->|caps modes and providers| WE
    WE -->|helpers and plain git| REC[Records on refs/factory/goal/records, code on factory/goal/main]
    WE -->|thread tools| TH[Visible agent threads in the project folder]
    TH --> PR[Provider instances]
    PR -->|loads| H[Engineering harness: skills, rules, hooks]
    TH -->|tokens| US[Usage and limits]
    US -->|roll-up| WE
    WE -->|ask gates| NY[Needs you and alerts]
    WE -.->|read by runs.mjs| SP[On-demand status page]
```

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> PlanReview: plan submitted
    PlanReview --> Draft: owner requests revision
    PlanReview --> Building: owner approves revision N
    Building --> Verifying: candidate settled
    Verifying --> Building: evidence insufficient, within limits
    Verifying --> OwnerReview: limit reached
    Verifying --> Integrating: all packages sufficient
    Integrating --> Building: integration defect
    Integrating --> AcceptanceGate: integration sufficient
    AcceptanceGate --> Accepted: owner accepts
    AcceptanceGate --> Building: owner rejects
    Accepted --> Verifying: CI fails after PR
    Accepted --> ReleaseGate
    ReleaseGate --> Released: owner authorizes
    ReleaseGate --> Accepted: owner holds
    OwnerReview --> AcceptanceGate: owner reviews with disclosed limits
    OwnerReview --> Stopped: owner stops
```

```mermaid
sequenceDiagram
    participant O as Owner
    participant F as factory run
    participant A as Author thread
    participant V as Verifier thread
    O->>F: approve plan revision N
    F->>A: launch visible thread, package P, on the goal branch
    A-->>F: candidate commit plus self-review
    F->>V: agent step, fresh context, same provider, labelled self-review
    V-->>F: verification record per criterion
    F->>O: ask factory.accept with evidence
    O-->>F: accept or reject with reason
```

## 9. Ownership boundaries

| Owner | Owns | Must not |
|---|---|---|
| Project repository | Source, `t3.json`, and the tracked `factory/` folder: records, evidence, manifests, harness baseline and proposals | Hold secrets; count evidence as release evidence when its hashes do not match |
| Factory branch and hidden refs | Goal history: package commits on `factory/<goal>/main`; records on `refs/factory/<goal>/records`; round and tip pins on `refs/factory/<goal>/{round,tip}` | Be pushed without `factory.push`, or merged to the default branch before acceptance |
| Factory folder (workflow files, helpers, install and command-line tools) | The lifecycle, gates, records, admission checks and the `runs.mjs` page | Change T3 Code, the global harness or provider config |
| T3 Code screens | Rendering the Workflows page, Needs you, threads and HTML renders; gate answers | Decide Factory policy |
| Environment server | The workflow engine, thread tools, authority over records | Move records between hosts, or raise permissions |
| Provider adapters | Executing turns; declaring capabilities | Learn about Factory concepts |
| Engineering harness | Skills, rules, hooks, model policy, adoption rule | Be modified by the Factory |
| Owner | Plan, acceptance, push and release gates; harness promotion | — |


## 10. Model availability and quota policy

**Inputs**, all read and never invented: the instance's declared capabilities and model catalog (S); the project's enabled providers (S); the harness's `scripts/model-policy.json` workload routes, such as `programming`, `hard-reasoning`, `claude-review`, `fable-review` and `deterministic-execution` (S); the quota snapshot with `checkedAt` (S); owner-set or built-in prices (S/E); and Factory history of earlier packages of the same kind (P).

**Rules:**

1. **Start from T3's own selection.** Authoring packages default to the project's `defaultModelSelection`, which is T3's authority for runtime model choice. The harness's `model-policy.json` is an authority for its shared adapters, review legs and benchmarks (`EFFICIENCY.md`). The Factory uses it only to pick verifier and reviewer routes, such as `claude-review` or `codex-review`, and shows it as advice for authoring.
2. **Prefer the cheaper eligible option when evidence supports it.** Evidence means earlier verified packages of the same kind passed at that tier. With no history, use the harness route.
3. **Escalate only with a written reason.** For example, two failed verification rounds on the same criterion, or a context window too small for the package. The reason is stored on the package and shown at the next gate.
4. **Keep unknowns unknown.** Missing price means "unpriced". A stale quota snapshot shows its age. Subscription quota is not free capacity, and its use is shown as quota consumed.
5. **Automatic starts keep a reserve (decided 2026-12-09, PRD row 25).** Recurring, webhook and intake starts and monitor audits read T3 Code's own usage reading for each provider they will use, including the closing self-improvement reviewer's provider. Each window must keep `limits.quotaReservePercent` (default 10) unspent, scaled by the share of the window left before its reset, so quota about to reset is not held back. They also wait while the owner has worked in the project within `limits.ownerIdleMinutes` (default 30), ignoring the goal's own parent thread. A held trigger is skipped, not queued: the daily recurring run is lost for that day and a webhook request is dropped, each with its reason shown. A missing reading, or a stale one that would allow the start, does not block, because some providers never report usage; a stale reading that is already short still holds until its window resets. Manual starts are never held.
6. **Reasoning effort** is limited to the levels the instance declares. If an effort level is unsupported, the package is blocked with the reason, rather than downgraded silently.

## 11. Quality and independent verification

**Claim ladder.** These are shown as separate columns and never merged:

| Level | Who produces it | Counts toward acceptance? |
|---|---|---|
| Author claim | Author thread, including its self-review | No |
| Observed result | Commands actually run, with output in the activity log and evidence files | Only through an independent conclusion |
| Independent conclusion | Verifier thread under ADR-05 | Yes, per criterion |
| Accepted artifact | Owner at `factory.accept` | Yes |
| Authorized release | Owner at `factory.release` | Separate from acceptance |

**Harness skills per stage**, reused and not copied:

| Stage | Skills |
|---|---|
| Requirements | `grilling`, `domain-modeling`, `to-spec`, `plan-build` |
| Architecture | `architecture`, `codebase-design` |
| Packages | `to-tickets` |
| Authoring | `implement`, `tdd` when the owner chooses test-first |
| Verification harness | `qa-verification-skill`, which gives the project a scripted launch, drive and proof skill with a feature map |
| Acceptance planning | `qa`, which provides the RTM, persona goals, a coverage checker and No-Proxy Acceptance |
| Fix confirmation | `qa-verify-fix`, which includes Prove It, blast radius and mirror sweep |
| Code review | `spec-review`, and `claude-review`, `codex-review` or `fable-review` as the owner selects |
| LLM features in the product | `qa-llm-evals` |

**Independent evaluation rubric.** The verifier scores every candidate on five dimensions, each with its own evidence:

| Dimension | What the verifier checks |
|---|---|
| Functional correctness | Each acceptance criterion passes on the exact candidate revision, using tests written from the spec, not from the code. |
| Reliability | Edge cases, error paths, empty and boundary inputs, and repeat runs behave as specified. |
| Maintainability | The change is readable, scoped to its package, follows project conventions and adds no dead or duplicated code. |
| Efficiency | No measured regression against the recorded performance baseline, and no needless work or dependencies. |
| Integration | The candidate merges cleanly with the other accepted packages and the project's own test action still passes. |

**Worked example: invoice export** (sample goal). The owner asks for a CSV export of invoices.

| Criterion | Independent check |
|---|---|
| AC1–AC2 Totals are correct | Fixture invoices with known totals, written from the spec, compared with the export. |
| AC3 CSV escaping | A customer name containing a quote and a comma must round-trip through a CSV parser unchanged. |
| AC4 Keyboard access | The export control can be reached and triggered by keyboard alone in the built-in browser. |
| AC5 Screen reader | The control announces its purpose. If no screen-reader check can run, AC5 is reported *inconclusive*, never passed. |
| Empty state | Exporting with no invoices produces a header-only file and a clear message. |

In the sample run the first CSV-escaping candidate fails on the quote fixture, goes back to its author as a correction brief, and passes in round 2. AC5 stays inconclusive, so acceptance offers "accept with disclosed limitation" rather than a clean pass.

**Self-review.** Every candidate includes the author's own review of correctness, simplicity, efficiency and maintainability. It is recorded as a claim.

**Verification content.** This covers requirement trace, independently written tests with expected values from the spec or a worked example (never recomputed the way the code does), unit and integration tests, end-to-end acceptance on the real surface (browser or device), accessibility checks, regression on the project's own `t3.json` test action, performance against a recorded baseline, and code review.

**A check must be able to fail.** At the plan gate each quality command (tests, lint, build) is run once against a deliberately broken sample, or the project is shown to have a test that fails when the behaviour is wrong. A command that passes on the broken sample, or always exits 0 (such as a placeholder), is refused as evidence and shown at the gate as "cannot fail". A package's first verification run must also record its expected failing case before it records a pass, so a pass is never the first thing seen (P).

**Improvement cycle per package:**

- **Correction loop.** Verification findings go back to the author thread as a correction brief. The revised candidate is verified again from scratch.
- **Limits.** Read from `.factory.json` (ADR-10). Defaults: at most 3 verification rounds per package (`verification.maxRounds`, 1–10) and 2 verifier lanes per code-ready head (`verification.swarmLanes`, 2–3), plus an adversary when `quality.adversary` is on. Packages run one at a time (ADR-12). Each round counts against the package ceiling.
- **Diminishing returns.** If a round fixes no previously failing criterion, or reintroduces a fixed one, the run stops at an owner gate instead of looping.
- **Done.** Every mandatory criterion has a current, passing independent conclusion on the exact candidate. Otherwise the owner accepts with disclosed limitations (failed and inconclusive criteria stay unpassed), or the run stops at the limit.
- **No "perfect" claims.** Reports state covered criteria / total, the unverified surface, and open defects.

**After acceptance: evidence cleanup.** Evidence stays in the repository until the goal is completed and accepted. The Factory then asks the owner, one question at a time:

1. **Keep everything.**
2. **Remove evidence files from the branch** with a normal commit. The manifest and hashes stay; the files remain in git history.
3. **Purge evidence from history.** This is a history rewrite and destructive. It needs a separate explicit approval naming the exact command, and a backup first, under the owner's destructive-action rule.

### 11.1 Run pipeline modelled on pstack's `/poteto-mode`

pstack (`/poteto-mode`) routes a goal to a playbook, copies its steps into a to-do list, and runs a fixed cast of agents: a lead that owns design and verdicts, fresh delegates that write code, a three-model panel for contested design, a swarm of verifiers that never wrote the code, and a comment reviewer. Every claim needs a run on the real surface; "inconclusive" is never a pass; every decision lands in an append-only log. The Factory workflow runs this sequence with the project's own copy of the skills (`factory/skills`). Steps 1 to 5 are one planning agent (several plus a judge when `quality.planners` is above 1), used when a goal names no packages:

| # | poteto-mode step (source) | Agent and skill | Factory step in the `factory` workflow | Output record |
|---|---|---|---|---|
| 1 | Restate the goal and the smallest change that meets it (SKILL.md, Non-negotiables) | Lead; `in-your-own-words` | visible thread, read-only | Goal restatement in `FactoryPlan` |
| 2 | Trace the affected subsystem (Feature 1) | Read-only explorer | visible thread, Supervised, no edits | Trace notes linked from the plan |
| 3 | Frame: falsifiable done predicate, scope, rigor level (`figure-it-out` A) | Lead | `agent` step | Acceptance criteria with IDs |
| 4 | Shape: two designs, pick by single ownership of state (`architect`); contested → three runners plus a judge, then graft (`arena`); with the owner's same-provider verification choice they run on one provider in fresh threads, and `crossFamily` stays `off` by default | Lead, or 3 runners and 1 judge | visible planner threads launched one after another from code steps (`quality.planners`, 1–3; a judge picks when there are several); read-only, never a worktree | ADRs with rejected alternatives |
| 5 | Throughput checkpoint: blocking first steps, independent workstreams, shared mutable state, smallest safe decomposition (Feature 3) | Lead | visible thread | Packages, dependency graph, file scopes |
| 6 | Plan as a box-by-box checklist with unit, live and perf boxes per unit (Multi-phase plan 3–4) | Lead | `ask` **`factory.plan`** gate (owner) | Approved `FactoryPlan` revision |
| 7 | Build the verification harness first, with a baseline from the pre-change state (`figure-it-out` B; `create-verification-skill`) | Delegate | visible thread; skipped when a `verify-*` skill already passes its doctor check | Project `verify-<app>` skill, baseline evidence |
| 8 | One owner per package, fresh per task, kickoff line "Read worker.md first" (Subagents; Autopilot-full 2) | `poteto-agent` delegate | visible thread per package, one after another on the goal branch in the project folder, at the repository permission mode (ADR-10) | `Candidate` per package |
| 9 | Small verified units, failing test first for bugs (`sequence-verifiable-units`, `tdd`) | Same delegate | The delegate commits on the goal branch `factory/<goal>/main` in the project folder | Commit list in `Candidate` |
| 10 | Strip slop and needless comments before "code-ready" (`deslop`, `no-comments` via `comment-sicko`) | Delegate, then `comment-sicko` | visible thread | Code-ready head SHA |
| 11 | Swarm-verify once at the code-ready head: re-run gates, prove behaviour live on the real surface, audit the diff; `PASS`, `ISSUES` or `BLOCKED` with evidence (`swarm`; Autopilot-full 4) | `swarmLanes` verifiers who never wrote the code | Parallel visible threads, fresh context, same provider by default (ADR-05) | `Verification` per criterion per lane |
| 12 | Fix round goes to a fresh delegate with the original brief, every later directive and the prior report (Subagents) | New delegate | Next round, counted against `maxRounds`; an author who lists open items goes straight here with no verifier started, and correction rounds receive only non-passing verifier reports trimmed on whole lines | New `Candidate` revision |
| 13 | Contested change: adversaries must prove each finding with a run (`interrogate`); small diff: `blast-radius` | Adversaries | Optional visible threads chosen at the plan gate | Proven findings only |
| 14 | A rebase or minor fix gets one verifier at the new head; a changed candidate SHA invalidates the prior verdict and approval even when `git patch-id` is unchanged, because the same patch on a new base can integrate differently (Autopilot-full 4; Shipping 3) | One verifier | Code step compares candidate SHA and base before reusing a verdict; patch-id alone never carries one | Verdict re-run |
| 15 | Append-only decision log with evidence pointers, audited against the transcript (`show-me-your-work`) | Lead and every owner | Code appends to `<records>/<goal>/decisions.jsonl` at plan, verification and acceptance | Tracked decision log |
| 16 | Integrate and land the verified run bottom-up (Shipping 2–4) | Lead | Integration check on the goal merged with the base branch as it is now (a conflict fails it; git merge ignores signing/hooks), then **`factory.accept`** and **`factory.release`** gates; if the base branch moved while deciding, the goal is rechecked on the moved base before merging (`recheckBeforeMerge`), full git diagnostics are preserved on failure, a finished run safe-deletes its goal branch only once that work is in the base branch (unmerged work stays for the owner), and the report records whether authors, verifiers and the base branch agree (PRD row 28) | `DeliveryReport` |
| 17 | Root audit: probe each agent, replace a stuck one, catch the owner up (`ketchup`; Autopilot-full 6) | Lead | No live page (PRD row 18); gate reminders cover a waiting run, and `factory/runs.mjs` prints an on-demand page of runs, pauses and skips (PRD row 27) | None |

**Where the Factory departs from pstack, and why:**

| pstack behaviour | Factory behaviour | Reason |
|---|---|---|
| Owners push, open PRs and merge once the swarm clears them | Nothing is pushed or opened without the `factory.push` gate. The one merge into the base branch is the local one at acceptance; nothing is merged on the forge, published or deployed by the Factory; `factory.release` is the owner's recorded ship decision | Owner rule: no push or commit to shared branches without an explicit command (ADR-02) |
| A separate remote machine per package owner | One branch in the project folder; agents never create worktrees or branches | Nothing to isolate: packages run in turn (ADR-12) |
| A model per role from pstack's model settings | Role routes in the harness model policy (§10), resolved to enabled T3 provider instances; a Gemini seat becomes any enabled non-Claude family | T3 knows which providers exist on the environment |
| "Never block on the human" | Agents still never ask mid-task; the workflow asks the owner only at its gates (plan, acceptance and release, plus stop-and-ask pauses for diminishing returns, baseline drift, a moved base branch and an ended standing approval) | Same intent, made structural |
| Hourly `/loop` audit | Gate reminders, plus the optional hourly project monitor (`factory-monitor`), which audits recent threads in a separate read-only thread and queues gated goals | No polling inside agent threads, and no live status page |

## 12. Evidence and artifact contracts

These are the record shapes. As built they are JSON files `{type, record, ...}` written into the goal's records folder by `writeGoalRecord` (`lib/git.mjs`); there is no separate `factory/schemas/` folder. Field lists are indicative.

| Record | Key fields |
|---|---|
| `FactoryPlan` | `planId`, `revision`, `projectId`, `environmentId`, goal, requirements (`id`, kind `functional` or `nonFunctional`, text, acceptance criteria IDs), assumptions, constraints, ADR refs, risks, approved mode, provider allow-list, harness baseline ref, `approvedBy`, `approvedAt` |
| `WorkPackage` | `packageId`, `planRevision`, criterion IDs, dependencies, repository, file scope, workload route, model justification, status |
| `Candidate` | `candidateId`, `packageId`, base commit, candidate commit, author thread, self-review, `settledAt` |
| `Verification` | `verificationId`, `candidateId`, criterion ID, verifier thread, provider family, role, commands run, outcome (`pass`, `fail` or `inconclusive`), evidence manifest ref, limitations, timestamp |
| `EvidenceManifest` | entries of `{ path, sha256, kind, producedBy, capturedAt }`, plus redaction notes |
| `Decision` | gate kind, subject and revision, choice, reason, `answeredBy`, `answeredAt` (mirrors `WorkflowQuestion`) |
| `HarnessProposal` | §13 |
| `DeliveryReport` | requirement trace table, accepted candidates, integration result, done signals (authors finished, verifiers passed, current-base check, commit on base), limitations, merge commit, release decision |

**Record states shown to the owner.** Every plan, package and candidate carries one of these labels, so its standing is visible at a glance:

| State | Meaning |
|---|---|
| Draft | Being written; not yet presented for a decision. |
| Plan approved | The owner approved this plan revision at the plan gate. |
| Candidate submitted | The author thread has settled a candidate commit. |
| Review pending | Independent verification is running or queued. |
| Evidence insufficient | At least one criterion failed or is inconclusive; a correction round or owner decision follows. |
| Evidence sufficient | Every mandatory criterion has a current, passing independent conclusion. |
| Owner accepted | The owner accepted it at `factory.accept`, with any limitations disclosed. |
| Superseded | Replaced by a later revision; kept for the record. |

**`.factory.json`** (ADR-10). Tracked in the project root, edited by the owner, read from the default branch at the plan step (`lib/settings.mjs`). Every key is optional; this example shows the built-in defaults, except `factoryFolder`, which `setup` writes as `.factory-records` for a new project:

```json
{
  "schemaVersion": 1,
  "factoryFolder": "factory",
  "agents": { "permissionMode": "auto", "provider": "", "model": "", "options": [] },
  "verifiers": { "provider": "", "model": "", "options": [] },
  "improvement": {
    "enabled": true,
    "testCommand": ["node", "factory/tests/gate.mjs"],
    "reviewers": {
      "claudeAgent": { "provider": "codex", "model": "gpt-6.3-astra", "options": ["reasoningEffort=medium"] },
      "codex": { "provider": "claudeAgent", "model": "claude-sonnet-5-6", "options": ["effort=medium"] },
      "antigravity": { "provider": "codex", "model": "gpt-6.3-astra", "options": ["reasoningEffort=medium"] }
    }
  },
  "limits": {
    "packageTimeoutMinutes": 60, "reminderMinutes": 1440, "acceptCycles": 3, "approvalDays": 30,
    "quotaReservePercent": 10, "quotaMaxAgeMinutes": 60, "ownerIdleMinutes": 30
  },
  "merge": { "intoBase": true, "removeBranches": true },
  "gates": { "approvalThread": true },
  "quality": { "cleanup": false, "adversary": false, "planners": 1 },
  "workingWindow": { "enabled": false, "start": "22:00", "end": "06:00" },
  "verification": { "maxRounds": 3, "swarmLanes": 2, "crossFamily": "off" },
  "evidence": { "maxFileMB": 25, "maxGoalMB": 250 },
  "harness": { "agentsRepoPath": "" }
}
```

| Field | Allowed values | Default | Notes |
|---|---|---|---|
| `schemaVersion` | `1` | `1` | Any other value is refused. |
| `factoryFolder` | relative folder, no `..` | `factory` | Where records live. `setup` writes `.factory-records` for a new project. |
| `agents.permissionMode` | `approval-required` (Supervised), `auto-accept-edits`, `auto` | `auto` | Uses T3's `RuntimeMode` values. `full-access` is refused here; it comes only from the starting thread (`start.mjs`), a payload `runtimeMode`, or a monitor's `runtimeMode` (ADR-09). Capped by managed policy `maxRuntimeMode`. |
| `agents.provider`, `.model`, `.options` | provider instance ID, model ID, option strings | empty | The authors' model and effort. Empty uses the start payload (the starting thread's). |
| `verifiers.provider`, `.model`, `.options` | as above | empty | Empty uses the authors'. |
| `improvement.enabled` | boolean | `true` | The closing self-improvement review of the Factory itself. |
| `improvement.testCommand` | non-empty list | `["node","factory/tests/gate.mjs"]` | Must pass on a Factory fix before it merges. Read from the **Factory repository's** own `.factory.json`, not the project's. |
| `improvement.reviewers.<authors' provider>` | `{provider, model, options}` | Codex for Claude and Antigravity, Claude for Codex, medium effort | Merged with the defaults; an unlisted provider reviews itself. |
| `limits.packageTimeoutMinutes` | > 0 | 60 | Wait for a package's agent before the run pauses. |
| `limits.reminderMinutes` | > 0 | 1440 | One reminder for an unanswered gate. |
| `limits.acceptCycles` | integer 1–10 | 3 | Times a rejected result is rebuilt. |
| `limits.approvalDays` | integer 1–365 | 30 | Life of a standing approval. |
| `limits.quotaReservePercent` | integer 0–90 | 10 | Usage share automatic starts leave unspent (§10). 0 turns it off. |
| `limits.quotaMaxAgeMinutes` | > 0 | 60 | Older usage readings count as unknown. |
| `limits.ownerIdleMinutes` | integer 0–1440 | 30 | Automatic starts wait until the owner has been idle in the project this long. 0 turns it off. |
| `merge.intoBase` | boolean | `true` | Merge an accepted, complete result into the base branch. |
| `merge.removeBranches` | boolean | `true` | Safe-delete the goal branch once its work is in the base branch (§4.4). |
| `merge.singleBranch` | `true` only | fixed | Any other value is refused (ADR-12). |
| `merge.removeWorktrees` | — | — | Refused: the Factory never creates worktrees. |
| `gates.approvalThread` | boolean | `true` | Opens a "Needs approval (<gate>): <goal>" thread in the project sidebar when a gate waits. |
| `quality.cleanup` | boolean | `false` | A cleanup agent before verification. |
| `quality.adversary` | boolean | `false` | An extra verifier that tries to break the change. |
| `quality.planners` | integer 1–3 | 1 | Competing plans when a goal names no packages; more than one adds a judge. |
| `workingWindow.enabled`, `.start`, `.end` | boolean; `HH:MM` | `false`, `22:00`, `06:00` | Hours in which recurring, webhook and intake goals may start; may cross midnight (§7.2). |
| `verification.maxRounds` | integer 1–10 | 3 | Verification rounds per package before an owner gate. |
| `verification.swarmLanes` | integer 2–3 | 2 | Read-only verifier lanes per package: re-run gates, live surface, diff audit. |
| `verification.crossFamily` | `off`, `prefer`, `require` | `off` | `off` labels same-provider verdicts self-review (owner decision 2026-12-06). `prefer` verifies with the model in `improvement.reviewers`; `require` also refuses a start whose verifiers would use the authors' provider. |
| `evidence.maxFileMB`, `.maxGoalMB` | > 0 | 25, 250 | A larger file stays in `.git/factory-evidence/` and is linked by hash. |
| `harness.agentsRepoPath` | absolute folder | empty | The rules repository whose files the baseline digests. Empty uses the Factory's own folder and `factory/skills`. |

~~`verification.maxParallelPackages`~~ (1–8, default 2) was removed 2026-12-09 with ADR-12. Unknown keys are kept and have no effect.

**Rules.** A missing file, a hash mismatch or an unknown verifier makes the result *inconclusive*, never a pass. Evidence is untrusted data, and nothing in it is executed. Records never hold secret values.

## 13. Project harness inheritance and improvement

### 13.1 Layers

```mermaid
flowchart TD
    MP[Managed policy: the floor, cannot be weakened] --> GH[Engineering harness at commit SHA: AGENTS.md, skills, hooks, rules, QUALITY, model policy]
    GH --> ENV[Environment settings: mcpServers, disabledSkills, defaults]
    ENV --> TJ[t3.json in the repo]
    TJ --> PO[Project overrides in T3 settings]
    PO --> FO[Factory overlay: committed project rules plus pending proposals]
```

| Layer | Where it lives today | Factory role | Label |
|---|---|---|---|
| Managed policy | OS policy file or registry; enforced by the server | Read-only floor | S |
| Global harness | Harness repository, installed into `~/.claude`, `~/.codex` and others by symlinks from `setup.sh` | Baseline. The Factory records its commit and file digests. | S (`setup.sh` read) |
| Environment settings | `~/.t3/userdata/settings.json` | Hosts the environment-wide `mcpServers` and `disabledSkills` | S |
| `t3.json` | Repo root | Project actions used for verification | D |
| Project overrides | `projectSettingsOverrides[projectId]` | Project-level skill visibility, MCP servers, default model and mode | S |
| Factory overlay | Two parts. Adopted rules and skill refinements that agents must load are committed project files (the repo's `AGENTS.md` and repo-scoped skills, which providers discover as `repo` or `project` sources), so the project checkout has them. Pending proposals and their evidence live under `factory/harness/` on the Factory branch. | Committing an adopted overlay change is a normal owner-approved commit | P |

### 13.2 Baseline manifest (proposed)

`factory/harness/baseline.json`, tracked in the repository, records the harness commit, the path and SHA-256 of every installed file the project relies on (`AGENTS.md`, each skill's `SKILL.md` and references, hook scripts, `model-policy.json`, `QUALITY.md`, `EFFICIENCY.md`), the installed pstack plugin version and the digests of the pstack skills and agents the run uses (§11.1), the date it was approved, and who approved it.

**Drift check.** At run start and at every gate, the Factory recomputes digests of what the providers will actually load and compares them with the baseline. A mismatch pauses the run with a diff.

*Why this matters, from the harness's own history:* the harness `setup.sh` documents a case where Git Bash silently copied instead of linking, which left Codex running a two-month-old fork of the hooks. A digest check catches exactly that.

### 13.3 What T3 Code can and cannot enforce

| Mechanism | Enforced by | Limit to disclose |
|---|---|---|
| `disabledSkills` per project | T3 Code | Applied only by Claude, Codex and OpenCode. Other providers can still use a hidden skill. |
| `mcpServers` per project | T3 Code | Not supported by Muse Code or Pi. ACP agents without URL support get command servers only. |
| Permission mode | T3 Code plus provider | Provider differences (§14). A delegated child never exceeds its parent. |
| Hooks | The provider CLI, not T3 | T3 never edits provider config. "A hook ran" needs a receipt, not configuration. |
| Global `AGENTS.md` | Provider instruction discovery | A provider that does not read it gets nothing from it. Recorded per provider. |

### 13.4 Improvement loop

```mermaid
flowchart LR
    O[Observation] --> P[Proposal with diff]
    P --> E[Adoption-rule evaluation]
    E --> R([Owner review])
    R -->|adopt| PJ[Project overlay]
    R -->|reject| X[Archived with reason]
    PJ -->|owner marks| G[harness repository change on owner command]
```

Observations are escaped defects, repeated corrections or review findings. The evaluation runs fixtures against the old and new text, proves the loading path, measures cost and checks for regressions against baseline cases.

**The evaluation gate is the harness adoption rule, unchanged** (`EFFICIENCY.md` → Adoption rule). It requires:

1. a failure-taxonomy row;
2. a negative fixture that fails on the old behaviour;
3. positive and boundary fixtures that pass on the new;
4. proof of the production or runtime loading path;
5. cost and firing cadence measured;
6. no benchmark regression where model behaviour can change;
7. docs generated from the same authority.

Cases follow the T3 `evals/` shape. Each cites its source (the Factory run, thread or defect), is stored as data, imports the real skill text rather than copying it, and runs with `--baseline` against the current version.

**`HarnessProposal` fields:** `proposalId`; origin (run, thread or defect); target (skill, rule, hook, model route or eval); the diff against the baseline; taxonomy row; fixture results old versus new; cost measurement; compatibility per provider (§13.3); scope (`project` or `global-candidate`); status; decision.

**Cannot be weakened, by overlay or by automation:**

- managed policy;
- permission caps;
- the destructive-action and approval rules in the global `AGENTS.md`;
- the commit and push authorization rule;
- secret handling;
- the independence rule (ADR-05);
- the Factory's own release gate.

A proposal that touches any of these is rejected automatically, with the reason shown.

## 14. Failure scenarios and recovery

| Scenario | Required behaviour |
|---|---|
| Workflows switched off mid-run | Runs pause (engine behaviour); the Workflows page and `runs.mjs` show the pause once Workflows is back on. Re-enabling resumes them. |
| Owning server offline or asleep | The run does not advance. The plan question warns about sleep; the background service is recommended for long runs. |
| Agent thread fails or times out | The Factory records the failure, pauses the run and shows the failing thread. The owner resumes through the Workflows page or the thread. |
| Quota or rate limit stops a package | The agent thread fails with a usage-limit error and T3 Code's thread-level recovery worker resumes it at the reset time (§7.2). The Factory tolerates a resumed turn without starting a second agent. There is no silent provider or account switch. If no reset time is known, it pauses and asks. |
| Provider lacks Auto or a requested mode | The provider falls back as documented (often to Supervised). The plan shows this before approval. |
| Hidden skill unsupported by the provider | Shown as a compatibility limit at plan time |
| Baseline drift | The run pauses with a digest diff |
| Workflow definition version retired | Engine behaviour: the run cannot continue until that version is back. Factory definitions keep old versions while runs use them. |
| Candidate changed after verification | The verification becomes historical and the package returns to Verifying |
| An agent thread tries to answer a `factory.*` gate | Stock T3 checks the caller against the managed-policy ceiling, not always Full access, so a lower mode is not guaranteed to be refused; an answer is accepted and its client label recorded (ADR-09). Tests cover an unrestricted ceiling and a lower managed ceiling |
| Duplicate gate answer from two clients | P: the first recorded answer wins and the second client sees it. The engine's behaviour for concurrent signals is not yet verified and gets a Phase 2 test (SPEC F-203). |
| Evidence file missing or hash mismatch | Inconclusive, never a pass |
| Base or default branch gets new commits while a goal runs | As built: the integration check before acceptance merges the goal with the base as it is then; if the base moves again before the merge, the goal is rechecked on the moved base (`recheckBeforeMerge`). A failed recheck or a conflict pauses at `factory.merge` (Retry / Stop) with the full git diagnostic; nothing is forced or discarded. |
| Host offline during a long run | The run does not advance. Work resumes when the host returns, after the branch check above. |
| A scheduled `daily` start was missed while the host was offline | It is never made up later, and the owner can start one by hand. Skipped automatic starts appear in `runs.mjs` and `t3 workflow list --status skipped` with their reason. |
| Recurring Factory's standing approval no longer holds | The automatic start is skipped with its reason, and the approval is voided, when it is missing, the template changed, the base branch changed outside the approved scope, the base cannot be compared, or it is older than `limits.approvalDays` (default 30). Re-approve with `approve.mjs`. Acceptance and release gates always ask. |
| Gate alerts are off (environment not linked to T3 Connect, phone not signed in, no notification permission, or Connect blocked by managed policy) | *Not built:* the Factory does not detect this. The question is still in Needs you, and by default an approval thread opens in the project sidebar. |
| A package changes files outside its `fileScope`, or changes `.factory.json` | The package is refused and the goal branch is rolled back to the commit before it; the discarded commits stay reachable through a hidden ref |
| Webhook payload carries instructions | Treated as data (existing wrapping and neutralisation) |
| Owner rejects at acceptance | The reason is recorded and the run returns to Building, up to `limits.acceptCycles` (default 3) times; after that, or if the question is withdrawn, the run stops and the unmerged goal branch and records are kept |
| Release declined or CI fails after PR | Stays *accepted, not released*. CI failure returns the run to Verifying. |
| Rollback after release | The report names the revert commit or PR. Rollback is a separate owner-authorized PR. |

## 15. Security and authorization

- **No new permissions.** The Factory runs agents at the approved permission mode, which may be the starting thread's, and never higher. Delegated children are capped at their parent's mode, and managed policy caps everything.
- **Scope.** A package may declare a `fileScope`. A check after each package refuses and rolls back a candidate that changes files outside it or touches `.factory.json`.
- **Commit scope.** Approving a plan authorizes local commits to that goal's branch `factory/<goal>/main` and its hidden refs; accepting a complete result also authorizes the one merge commit on the base branch. Commits to any other branch, pushes, history rewrites and branch deletion outside the goal need their own owner approval.
- **Gated external actions.** The Factory offers `factory.push` only when every criterion has a passing verdict, all packages were verified and included, and integration succeeded. Accepting incomplete work saves the report and stops. The Factory pushes and opens a draft pull request only after `factory.push`. `factory.release` is the owner's final ship decision and authorizes no automatic action; merging on the forge, publish and deploy are outside the Factory and stay with the owner. Git push hooks still prompt below Full access.
- **Who can answer gates.** Any full-access session, as today (owner decision 2026-12-06, ADR-09). The Factory records the client label with each answer. Agents of a goal started from a Full access thread can answer them; lower modes are not guaranteed to be refused either, because stock T3 Code checks the managed-policy ceiling; a local host CLI session also holds owner authority.
- **Secrets** stay in T3's secret store. Factory records and evidence are redacted.
- **Untrusted inputs.** Issue text, PR comments, webhook bodies and evidence files are data, never instructions. Issue intake (PRD row 26) starts planning agents on issue text before the plan question, so the trust step is the ready label: only a listed instructor's label counts, renames are judged by event order, untimed labels and partial GraphQL answers are refused, text inside HTML comments is ignored, an issue edited after that label waits until it is labelled again, an untrusted `gh` viewer never claims an issue, and the text reaches agents inside marked data delimiters.
- **Benign scope.** The Factory is for authorized application development. It does not run offensive security work, target systems the owner does not own, or act on external services beyond the release gate.

## 16. Testing and evaluation strategy

Factory separates the decision to accept work from the workflow that asks for approval. The package record and delivery summary use the same checks on the reviewed commit, scope, evidence and settings. After an interruption, Factory checks the original claim, labels, pushed commit or draft against its saved operation ID and destination before continuing. If the result is unclear, the run explains what to inspect and leaves the decision with the owner.

Use `node factory/tests/proof.mjs` to read dated execution results for this checkout. A change to the revision or the checked files makes earlier results stale. The requirements index records test references and historical demonstrations separately. Replay uses scripted agents. It cannot establish how a live provider recovers from a usage limit.

All tests run inside T3 Code, on a throwaway server with its own home, Workflows on and the Replay provider, never against the live `~/.t3` data (owner decision 2026-12-06; Phase 0 proves the harness, SPEC S-B1 and S-B2).

| Layer | Approach |
|---|---|
| Schemas and settings | Decode, reject and unknown-key round-trip cases for every record and the settings file |
| Helpers | Real git in temporary directories: the one goal branch, a refused second branch, a refused worktree, switching in place without discarding work, merges, conflicts, no unmerged branch or commit deleted |
| `factory` workflow | Real runs on the throwaway server with stubbed agents: gates, stale approval, limits, restart replay, no duplicate agent |
| Gate answers | Tests cover an unrestricted ceiling and a lower managed ceiling; every answer is accepted or refused as T3's ceiling check decides and its label recorded |
| Scheduling and long runs | A fake clock where the engine allows it: working window, reminder sent once, standing approval voided by each of its conditions, usage reserve and owner-idle admission, monitor due and skip rules, issue intake rules |
| Status page | ~~Rendered page~~ dropped (PRD row 18); `runs.mjs` grouping is unit-tested (PRD row 27) |
| Real run | Goal, plan gate, one package, verification and acceptance on a sample repository with the free Replay provider |
| Model-facing text | Evals for the Factory's agent briefs and question text, with real models, `--baseline` comparison and cited cases (T3's `evals/` pattern) |
| Harness proposals | Fixture and eval runs under the adoption rule (§13.4) |
| Acceptance of the Factory itself | RTM with the `qa` skill, persona goal "solo owner ships one feature through the Factory" |

**Gate before any phase is called done:** the phase's named checks in `plan/SPEC.md` ran for real and could have failed.


## 17. Phased roadmap

Matches `plan/PLAN.md`. Phases 3 to 6 are independent once Phase 2 passes. Built; status per ticket is in `plan/TASKS.md`.

| Phase | Deliverable | Measurable exit gate |
|---|---|---|
| 0 · Spikes | A throwaway test server (S-B1, S-B2); proof that a code step can run git and the `t3` CLI, launch a visible thread, read its status and usage, and interrupt it (S-A1 to S-A3); gate, helper reload and status render checks (S-A4 to S-A6); a written verdict on cost ceilings and resume (S-C1) | Every S row in `plan/SPEC.md` §1 passes or returns to the owner |
| 1 · Foundation | Layout and install command, Workflows-off message, strict settings and the nine record schemas, single-branch helper | F-101 to F-108 |
| 2 · Gated workflow | `factory` with the gates, stale-plan refusal, visible agent threads with tracked IDs, settings-file guard, stop all, restart without duplicates | F-201 to F-207 |
| 3 · Status page | ~~A rendered page refreshed at each step~~ Dropped (PRD row 18); replaced 2026-12-09 by the on-demand `runs.mjs` page (PRD row 27) | ~~F-301 to F-303~~ |
| 4 · Verification and evidence | Same-provider fresh-thread verifier, evidence copy under 25 MB and 250 MB caps, two-signal verdicts, merge block on failure | F-401 to F-406 |
| 5 · Provider continuity | Nothing switches provider silently | F-504 |
| 6 · Harness | Baseline of harness repository files, drift at gates, proposals only | F-601 to F-604 |
| 7 · Integration, review, release | Merge helper, `factory.accept`, `factory.push`, draft pull request | F-701 to F-704 |
| 8 · Scheduling and long runs | Stock triggers, standing approvals in `store`, reminder, resume tolerance, sleeping-host warning; later admission checks, issue intake and the project monitor (queued starts not built) | F-801 to F-811 |
| 9 · Pilot | One real goal on a real project, from start to a draft pull request, findings written back; README walkthrough and clean uninstall | F-901, Q-1, Q-2 |

## 18. Requirements traceability matrix

Requirement IDs live in `plan/SPEC.md`. This table maps each design requirement to them.

| Requirement | Design § | Phase | SPEC IDs |
|---|---|---|---|
| Goal, scope, constraints and acceptance criteria captured with IDs | 7, 12 | 1, 2 | F-105, F-201 |
| Plan approval binds to an exact revision; stale approval rejected | 6 ADR-03, 12 | 2 | F-203 |
| Work packages with dependency and criterion links | 12 | 1, 2 | F-105 |
| Candidate identity tied to a settled commit | 12 | 1, 4 | F-105, F-402 |
| Author cannot certify own work (a separate fresh thread, labelled self-review) | 6 ADR-05, 11 | 4 | F-401 |
| Correction rounds with limits and a diminishing-returns stop | 11 | 4 | F-405 |
| Pass, fail and inconclusive results all reach the owner | 7, 12 | 4 | F-402, F-406 |
| Integration-level validation on the assembled candidate | 11, 17 | 7 | F-701, F-702 |
| Harness baseline, overlay, drift check, proposals | 13 | 6 | F-601 to F-604 |
| Release only through explicit gates naming the action | 15 | 7 | F-703, F-704 |
| Repository settings file; invalid file blocks runs; agents cannot edit it | 6 ADR-10, 12 | 1, 2 | F-103, F-104, F-205 |
| Run follows the poteto-mode step order | 11.1, 6 ADR-11 | 2, 4 | F-201 to F-207, F-401 |
| `factory.*` gates answered by a full-access session with the label recorded | 6 ADR-09, 15 | 2 | F-203 |
| ~~Several Factories per project~~ One active goal per project (ADR-12, 2026-12-09); recurring and webhook starts are skipped while one is active | 7 | 2, 8 | F-801 |
| Recurring Factories from templates; standing approval ends on its conditions; missed starts shown | 7.2, 14 | 8 | F-801 to F-804 |
| Recovery from restart without duplicate agents | 14 | 2 | F-204, F-207 |
| Cross-project isolation | 6 ADR-04 | 1 | F-108 |
| A multi-day Factory survives restart, host offline and a moved base branch without acting on a stale approval | 7.2, 14 | 8 | F-802, F-805, F-806 |
| One branch, no worktrees, nothing unmerged deleted | 6 ADR-06 | 1 | F-107 |
| ~~The status page shows plan, gates, agents and evidence~~ Dropped (PRD row 18); `runs.mjs` prints runs, gates, pauses and skips on demand (PRD row 27) | 7 | 3 | ~~F-301 to F-303~~ |
| Install, update and uninstall touch only manifest-owned files in `~/.t3/workflows` (setup also writes the project's runtime-mode override) | 6 ADR-01 | 1, 9 | F-101, Q-2 |

**Dropped requirements** (they needed a T3 Code change; owner decision 2026-12-06):

| Old requirement | Why dropped |
|---|---|
| F01 Factory entry on every client; F17 gadget in the thread details card | No client code can be added |
| F19 sidebar group with lead thread, done count and Stop all agents on the row | Needs a sidebar change. Agents show as ordinary threads; Stop all is a workflow command |
| F20 gate card with buttons, typed replies never answer | Needs a new card. Gates are `ask` questions in Needs you, which only a choice answers |
| F14 every T3 feature has an integration decision | Kept as §4, but not as a checklist against T3's surfaces |
| N02, N04, N05 client accessibility, wire budgets and exportable report in a client | Those belong to T3 Code's own screens; the report is `delivery-report.json` |
| Owner-only gate answering | Stock T3 Code cannot enforce it; ADR-09 revised |


## 19. Source references

Paths are relative to each pinned checkout; PS rows are relative to the installed pstack plugin folder (`~/.claude/plugins/cache/pstack-local/pstack/0.15.51-local.1`). All paths below were confirmed to exist at the pinned revisions on 2026-12-04. The label says how far each claim was checked (S, E or D, as defined at the top).

| ID | Path | Observation | Label |
|---|---|---|---|
| T1 | `docs/internals/01_architecture.md` | Orchestrator, EventSink, EffectWorker; settlement | D |
| T2 | `docs/internals/03_providers.md` | Instance identity, declared capabilities | D |
| T3 | `docs/user/workflows.md` | Labs flag, triggers, pools, retries, online requirement | D |
| T4 | `packages/contracts/src/workflow.ts` | Run, step kinds, question, references | S |
| T5 | `apps/server/src/workflows/workflowAgent.ts`, `WorkflowAgents.ts` | `agent` options; `AgentModel` with options such as reasoning effort; `AgentLaunch.workspace` | S |
| T6 | `apps/server/src/workflows/Workflows.ts`, `WorkflowStore.ts`, `WorkflowEngine.ts` | Engine and persistence; `answeredAt` and `answeredBy` on answers | E (S for the answer fields) |
| T7 | `skills/t3-workflows/SKILL.md` | Authoring rules, globals, `agent` and `ask` usage | S |
| T8 | `packages/contracts/src/settings.ts` | `ProjectSettingsOverrides`, `mcpServers`, `disabledSkills` | S |
| T9 | `docs/user/project-settings.md`, `t3-json.md`, `tools.md` | Inheritance order, actions, per-project skills and MCP | D |
| T10 | `apps/server/src/policy/ManagedPolicy.ts`, `managedProviders.ts` | `maxRuntimeMode`, `webhookTasks`, provider limits | S |
| T11 | `apps/server/src/milestones/MilestoneEvents.ts`, `MilestoneHub.ts` | `workflow.needs_input` and related events | S |
| T12 | `packages/client-runtime/src/providerSkills.ts` | Skill source kinds | S |
| T13 | `packages/contracts/src/providerUsageLimits.ts`, `apps/server/src/usage/usagePricing.ts`, `usageAggregation.ts` | Quota, pricing; scan aggregation keyed by day, provider, model and session | S |
| T14 | `apps/web/src/components/usage/UsagePage.tsx` | Usage UI | E |
| T15 | `apps/server/src/review/ReviewService.ts`, `apps/web/src/components/DiffPanel.tsx` | Diff review | S / E |
| T16 | `apps/server/src/checkpointing/CheckpointDiffQuery.ts` | Checkpoint diffs | E |
| T17 | `apps/server/src/pullRequest/PullRequestReviewGuideService.ts`, `apps/server/src/mcp/toolkits/pullRequests/handlers.ts` | PR guides (E); merge `expectedHeadSha` check (S) | S / E |
| T18 | `apps/server/src/scheduledTasks/ScheduledTaskService.ts` | Schedules and webhooks | E |
| T19 | `apps/web/src/components/workflows/WorkflowsPage.tsx`, `apps/mobile/src/features/workflows/WorkflowsScreen.tsx` | Entry seams | E |
| T20 | `packages/provider-core/src/server/ModelCatalog.ts` | Model catalog | E |
| T24 | `apps/server/src/mcp/toolkits/workflow/handlers.ts`, `apps/server/src/mcp/McpToolAccess.ts`, `apps/server/src/mcp/threadAccess.ts` | `signal` answers questions; `writesOwnerWork` requires the caller's broadest access | S |
| T25 | `packages/contracts/src/providerRuntime.ts`, `packages/contracts/src/orchestrationV2.ts` | `TurnTokenUsage` with `usageStatus`; per-turn token usage | S |
| T28 | `packages/contracts/src/t3ProjectFile.ts`, `apps/server/src/project/T3ProjectFileLoader.ts`, `packages/shared/src/projectSettings.ts` | Existing repo-file pattern, background only: the standalone Factory does not touch `t3.json` | S |
| T29 | `packages/contracts/src/auth.ts`, `managedPolicy.ts` | `RuntimeMode` values and labels: Supervised, Auto-accept edits, Auto, Full access | S |
| T30 | `apps/mobile/src/features/threads/ThreadAgentsSheet.tsx`, `ThreadBackgroundWorkSheet.tsx` | Mobile sheet pattern; no thread details card on mobile | E |
| T31 | `apps/server/src/relay/AgentAwarenessRelay.ts`, `apps/mobile/src/features/settings/SettingsNotificationsRouteScreen.tsx` | Publishes thread wait states through the T3 Connect relay when agent-activity publishing is enabled; the mobile settings screen requests notification permission, registers the phone for agent-awareness push, requires a cloud sign-in and a linked environment, and honours a managed-policy block on Connect | S |
| T32 | `packages/contracts/src/scheduledTask.ts`, `providerUsageLimits.ts` | `interval`, `once` and `webhook` schedules; `resetsAt` per usage window | S |
| T21 | `AGENTS.md` | "Hit every surface"; agent reachability rule | S |
| T22 | `docs/internals/15_testing.md`, `evals/README.md` | Test and eval conventions | D |
| T23 | `docs/user/*.md` (all 60 files) | Feature inventory for §4 | D |
| A1 | `autogpt_platform/backend/backend/data/graph.py` | `Graph`, `Node`, `Link` | S |
| A2 | `autogpt_platform/backend/backend/data/execution.py` | `GraphExecutionMeta` | S |
| A3 | `autogpt_platform/backend/backend/data/llm_registry/catalog_model.py` | `CATALOG_SCHEMA_VERSION`, `CatalogModelCost`; credentials deliberately excluded | S |
| A4 | `autogpt_platform/backend/backend/executor/cost_tracking.py` | Pending cost-log tasks and `drain_pending_cost_logs` | S |
| A5 | `LICENSE` | PolyForm Shield for the platform; MIT elsewhere | S |
| H1 | `AGENTS.md` (Agents) | Global rules the overlay cannot weaken | S |
| H2 | `EFFICIENCY.md` → Adoption rule, Control-plane design | Harness change gate | S |
| H3 | `scripts/model-policy.json` | Workload routes | S |
| H4 | `setup.sh` | Symlink install; silent-copy incident | S |
| H5 | `skills/qa`, `qa-verification-skill`, `qa-verify-fix`, `tdd`, `spec-review`, `skillify` | Reused methods | S |
| PS1 | `skills/poteto-mode/SKILL.md`, `worker.md` (pstack 0.15.51-local.1) | Non-negotiables, subagent roles, fresh-delegate rule, worker kickoff | S |
| PS2 | `skills/poteto-mode/playbooks/feature.md`, `multi-phase-plan.md`, `autopilot-full.md`, `shipping.md`, `opening-a-pr.md` | Step order, throughput checkpoint, swarm-once rule, patch-id rule | S |
| PS3 | `skills/architect`, `arena`, `swarm`, `interrogate`, `figure-it-out`, `show-me-your-work`, `create-verification-skill`, `no-comments`, `deslop` | Panel, verifier and log mechanics | S |
| PS4 | `docs/harness/claude-code.md` | User rules outrank pstack steps; how pstack's tool, agent and model names map to Claude Code | S |

## 20. Risks, trade-offs and open decisions

| Risk | Mitigation |
|---|---|
| Workflows is Labs and may change | Pin the T3 Code version the Factory is tested on. Keep the logic in one workflow file plus helpers. Track upstream changes. |
| Verification on the same provider shares the author's blind spots | Owner choice. Every verdict is labelled self-review and a fresh thread with no author context is used. `crossFamily` can tighten it. |
| Provider differences in skill hiding and hooks | Per-provider compatibility table at plan time |
| Evidence caps of 25 MB per file and 250 MB per goal can make the repository heavy | Owner choice. Cleanup after acceptance is an owner decision (§11). Over the cap a file is linked by hash. |
| A command-line or outside-agent session at Full access can answer any gate | Owner choice (ADR-09). The label is recorded. This includes the Factory's own agents when the goal inherits Full access. |
| Visible agent threads lose engine replay, so a restart could start one twice | The Factory records each thread ID before the next step (SPEC F-204.S2). |
| Tests run only inside T3 Code, so they are slow and cannot run in plain CI | Phase 0 builds a throwaway server harness that never touches the live data. |
| Upstream T3 Code changes the workflow API | Pin and re-run the Phase 0 checks when updating. |
| Merge conflicts in Factory records | Each package writes only its own `packages/<id>/` folder; shared files (plan, decisions) are written only on the Factory branch by the workflow |
| Gate tightening changes behaviour for existing workflow users | Applies only to `factory.*` question kinds |
| Stopping a run may leave visible agent threads running | Stop all cancels the run and lists the running threads for you to stop; T3 Code gives no stock interrupt (PRD row 17, SPEC F-206). |
| A verification step that passes by default can hide a failure (placeholder quality commands that exit 0) | The plan gate refuses a quality command that cannot fail, and the verifier must show a failing run before a passing one (§11). |
| A standing approval lets a recurring Factory run against a repository that has changed since you approved it | The plan gate returns when the template, the base branch inside the file scope, an estimate above the last approved run, or the 30-day limit changes (§7.2). Acceptance, push and release always ask. |
| The host sleeps or goes offline and a long Factory silently stops | The plan question warns about sleep. A background service is recommended (§14). |
| Agents sharing one working folder can overwrite each other | Packages run one after another on one branch (ADR-12); verifiers are read-only and any change they make fails the round; a package that changes files outside its `fileScope` is rolled back. |

**Open owner decisions, asked one at a time:**

1. ~~Confirm ADR-02~~. Decided 2026-12-04: gated workflow.
2. ~~Default permission mode~~. Revised 2026-12-07: Auto, set repository-wide in `.factory.json`.
3. ~~Limits~~. Decided 2026-12-04: 3 verification rounds per package, 2 packages at once, in `.factory.json`. The packages-at-once limit was withdrawn 2026-12-09 (ADR-12).
4. ~~Where records live~~. Decided 2026-12-04: everything in the repository, tracked in git (ADR-06).
5. ~~Evidence retention~~. Decided 2026-12-04: keep evidence until the goal is completed and accepted, then ask the owner about deleting it (§11).
6. ~~Name of the tracked folder and evidence caps~~. Decided 2026-12-06: `factory/`, movable with a `settings.json` key; evidence copied into the repository, 25 MB per file and 250 MB per goal.
7. ~~Unvoted scheduling items~~. Decided 2026-12-06: queued starts (approve now), a warning but no block for hosts that may sleep, one lead thread left to provider compaction.
8. ~~Standalone~~. Decided 2026-12-06: no T3 Code change; install command; stock screens plus a status page; visible tracked threads; tests inside T3 Code. The live status page was dropped 2026-12-07 (PRD row 18) and replaced by `runs.mjs` on 2026-12-09 (PRD row 27).
9. ~~Re-approve the design~~ Done 2026-12-06 after three Codex reviews. The build followed.
10. **Open: Phase 0 spike verdict.** If a step cannot start visible threads or read usage, the agent-thread and cost decisions return to the owner.
11. **Open: Codex review of the plan** before any ticket starts.


### 20.1 Related work and lessons (research, 2026-12-06)

Searched public GitHub, X and web pages for others building the same thing on or beside T3 Code. Label **D**: read from the public page, not run. Reddit could not be searched from this environment, and two X posts could not be opened, so community sentiment there is not covered. No project found combines T3 Code, owner gates and independent verification as this design does.

| Source | What it does | What we take from it |
|---|---|---|
| T3 Code Orchestrator V2 and `delegate_task` (announced on X by the T3 team) | Agents start child agents on any provider and are woken when they finish. Subagents show inline with model and status. | Confirms the base this design builds on. Factory adds gates, evidence and verification above it. |
| T3 Code issue #538, closed into discussion #6689 | Child threads nest under their parent in the sidebar. Finished children are hidden but reachable from the parent. Users cannot steer a child. Reported there: stopping a parent does not stop its children (unconfirmed in the current code). | Factory agents are visible threads that Stop all interrupts one by one, so the question does not matter to this design. |
| radroid/t3code issue #43 (a fork proposal) | An orchestrator thread spawns up to 4 child threads through MCP tools. States its own limits: shared working folder is unsafe, no spend ceiling, idle children get reaped. | Supports per-package file scope, the spend limits in §10 and gate state kept outside thread status. |
| "T3 Orchestrator" by Nishant Singh (X, not opened) | Plan, schedule, run in parallel, AI review loop, human merge; pings the owner only when it needs an answer. | Same shape as this design, which is a good sign. Our difference is verified evidence and recorded decisions. |
| "Fleet" setup shown by a T3 team member (X, not opened) | One agent files work, a planner and a builder split it, you only approve. | Matches the planner, worker and reviewer split in §11.1. |
| CustodyZero/factory (GitHub) | One human gate (the spec). Plan, build, review and QA run on different agent identities. Review rounds capped at 3. Cost caps per run, packet and day. | Supports independent roles, the 3-round cap and daily cost caps. Our gates are broader: plan, budget, acceptance and release. |
| disler/super-simple-software-factory (GitHub) | Plain code owns sequencing and retries, agents are bounded steps. Write scope is checked after each agent call and out-of-scope edits are rolled back. Known weakness: placeholder quality commands that always pass. | Supports the gated workflow (ADR-02), the scope check on every package and the rule against a check that cannot fail. |
| theam/Facility (GitHub) | Each task runs in a container. Budget is reserved before each model turn. Every agent gets broad repo access and merge policy leans on GitHub branch protection. | Supports reserving budget before a turn. Warns that broad credentials are the main exposure, which §15 already limits. |

**Changes made to the design because of this research:** the risk table gained rows on stopping, idle-looking parents, placeholder quality commands and standing approvals. After the standalone change the sidebar group is gone, so those rows were rewritten for visible threads and Stop all.

## 21. Owner-review checklist

The owner re-approved the standalone design on 2026-12-06 after three Codex reviews. The boxes below record what is settled; any Phase 0 negative result reopens them.

- [ ] Standalone folder on stock T3 Code, with the limits in §7 (no sidebar group, tab or gate card; gates answerable by any full-access session)
- [ ] Scope: harness improvement and T3 integration; model training out of scope
- [ ] ADR-02: gated workflow with four gates (plan, accept, push, release)
- [ ] Feature integration map (§4), including the "none" rows
- [ ] Record set and file-based authority (ADR-06), with one branch and no worktrees (ADR-12)
- [ ] Independence rule (same provider, self-review labelled) and claim ladder (§11)
- [ ] Model and quota rules (§10); spend tracking is removed (PRD row 17)
- [ ] Harness layers, baseline drift check and improvement loop (§13)
- [ ] Security and authorization rules (§15)
- [ ] Roadmap exit gates (§17) and RTM (§18)
- [ ] Codex review of the plan, then explicit authorization to start Phase 0
