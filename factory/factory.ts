// The Factory entry workflow. Gated lifecycle: plan -> plan gate -> package threads -> independent verification
// -> merge verified packages -> accept gate -> merge into the base branch -> push gate -> draft pull request -> release gate.
import { join } from "node:path";
import { launchPackage, notifyGateThread, stillRunning, AmbiguousLaunchError, threadText, titled } from "./factory-lib/agents.mjs";
import { selfRunner, settingsPath, t3Home } from "./factory-lib/cli.mjs";
import { acceptanceDecision, saveRecords, deliveryReport, runLog, completionSignals } from "./factory-lib/delivery.mjs";
import { brokenEvidence, redact, sha256File } from "./factory-lib/evidence.mjs";
import { outputPath } from "./factory-lib/files.mjs";
import { ghForge } from "./factory-lib/forge.mjs";
import { assertSingleBranch, ensureGoalBranch, excludeGoalRecords, git, goalBranch as goalBranchOf, pinGoalRef, readSettingsFromDefaultBranch, removeGoalBranches, requireGoalTip, trackedDirty, writeGoalRecord } from "./factory-lib/git.mjs";
import { digestAgentsRepo, harnessRoot, drift } from "./factory-lib/harness.mjs";
import { improveFactory, reviewerChain, reviewerThreadFailed, roomyReviewer } from "./factory-lib/improve.mjs";
import { mergeIntoBase, acceptSummary } from "./factory-lib/merge.mjs";
import { publishReviewed } from "./factory-lib/operations.mjs";
import { layers, checkGoal, nextAction, integrationTestAtCommit, recheckBeforeMerge, acceptanceOutcome } from "./factory-lib/pipeline.mjs";
import { usageNote, quotaDecision, readUsage } from "./factory-lib/quota.mjs";
import { failure, describeFailure } from "./factory-lib/recovery.mjs";
import { kickoff, plannerPrompt, judgePrompt, gateApprovalPrompt, parsePackages, logDecision } from "./factory-lib/roles.mjs";
import { goalRounds } from "./factory-lib/round.mjs";
import { activeGoalReason, checkedLaunch, hostWarnings, modeProblem } from "./factory-lib/schedule.mjs";
import { agentChoice, chooseVerifier } from "./factory-lib/settings.mjs";
import { repo as factoryRepo } from "./factory-lib/source.mjs";

const { workflow, step, ask, stop, title, store } = T3;

const Package = Schema.Struct({ id: Schema.String, title: Schema.String, message: Schema.String, dependencies: Schema.optional(Schema.Array(Schema.String)), checks: Schema.optional(Schema.Array(Schema.String)), criterion: Schema.optional(Schema.String), fileScope: Schema.optional(Schema.Array(Schema.String)) });
const Payload = Schema.Struct({
  projectPath: Schema.String,
  projectId: Schema.String,
  goalId: Schema.String,
  goal: Schema.String,
  criteria: Schema.Array(Schema.String),
  baseBranch: Schema.String,
  // Left out or empty: planning agents write the packages before the plan gate.
  packages: Schema.optional(Schema.Array(Package)),
  provider: Schema.String,
  model: Schema.String,
  remote: Schema.optional(Schema.String),
  forge: Schema.optional(Schema.String),
  integrationCommand: Schema.optional(Schema.String),
  requireChecks: Schema.optional(Schema.Boolean),
  fileScope: Schema.optional(Schema.Array(Schema.String)),
  packageTimeoutMinutes: Schema.optional(Schema.Number),
  reminderMinutes: Schema.optional(Schema.Number),
  // Set by start.mjs from the thread that starts the goal.
  parentThread: Schema.optional(Schema.String),
  parentTitle: Schema.optional(Schema.String),
  modelOptions: Schema.optional(Schema.Array(Schema.String)),
  runtimeMode: Schema.optional(Schema.Literals(["approval-required", "auto-accept-edits", "auto", "full-access"])),
});

const choiceOf = (a: any) => (Option.isSome(a) ? String(a.value.choice) : "Withdrawn");
const byOf = (a: any) => (Option.isSome(a) ? String(a.value.answeredBy ?? "unknown") : "none");
/** The goals running now, as store key factory/active holds them. */
const goalsIn = (stored: any): any[] => (Option.isSome(stored) ? JSON.parse(stored.value) : []);

export default workflow(
  "factory",
  {
    version: 1,
    payload: Payload,
    asks: { "factory.plan": "Plan approval", "factory.accept": "Acceptance", "factory.push": "Push", "factory.release": "Release", "factory.launch": "Unclear launch", "factory.merge": "Merge blocked", "factory.improve": "Self-improvement blocked" },
    onEnd: Effect.fn(function* (p: any, end: any) {
      // onEnd is not a run: `step` is unavailable here, and the store is used directly.
      const active = store.entry("factory/active", Schema.String);
      const ownedByThisRun = goalsIn(yield* active.get).some((f) => f.runId === end.id);
      yield* Effect.sync(() => {
        try {
          if (p.goal.trim() === "" || p.criteria.length === 0) return;
          const settings = readSettingsFromDefaultBranch(p.projectPath);
          runLog({ repo: p.projectPath, goal: p.goalId, runId: end.id, key: "end", text: `run ended: ${JSON.stringify(end)}` });
          if (!ownedByThisRun) return;
          saveRecords({ repo: p.projectPath, folder: settings.factoryFolder, goal: p.goalId, baseBranch: p.baseBranch, message: "run ended" });
          // A safe delete removes the goal branch only once its work is in the base branch. Unmerged work (an accepted
          // result that could not merge, or a goal rejected, withdrawn or stopped) stays for the owner to decide.
          if (settings.merge.removeBranches && end?.outcome !== "cancelled") removeGoalBranches(p.projectPath, p.goalId, { base: p.baseBranch });
        } catch (error) {
          const warning = redact(`Factory could not finish saving records or cleaning up the branch. Check the project before restarting. ${String(error)}`).text;
          console.error(warning);
          try { runLog({ repo: p.projectPath, goal: p.goalId, runId: end.id, key: "cleanup-error", text: warning }); }
          catch (logError) { console.error(redact(String(logError)).text); }
        }
      });
      if (ownedByThisRun) {
        yield* active.update((cur) => JSON.stringify(goalsIn(cur).filter((f) => f.runId !== end.id)));
      }
    }),
  },
  Effect.fn(function* (input, run) {
    let criteriaByPackage;
    try { criteriaByPackage = checkGoal(input); }
    catch (error) { return yield* stop(redact(String(error)).text); }
    const skillsDir = join(factoryRepo, "factory", "skills");
    const goalBranch = goalBranchOf(input.goalId);
    // The project's .factory.json, fixed for the run by the plan step (planning agents read it first).
    let cfg: any;
    // One readable log per run: start, every agent step, every question and answer, and the end.
    const note = (key: string, text: string) => step(`log:${key}`, { returns: Schema.String }, Effect.sync(() => input.goal.trim() === "" || input.criteria.length === 0 ? "" : runLog({ repo: input.projectPath, folder: cfg?.factoryFolder, goal: input.goalId, runId: run.id, key, text })));
    yield* note("start", `goal: ${input.goal}; criteria: ${input.criteria.join(" | ")}; base ${input.baseBranch}`);
    /** The `t3` CLI for launching this goal's agents: titled after the starting thread, and refusing a mode above the approved one. */
    const agentCli = (timeoutMs: number, approved: string, project: { projectPath: string; projectId?: string } = input) =>
      titled(checkedLaunch(selfRunner(project.projectPath, timeoutMs), { home: t3Home(), projectPath: project.projectPath, projectId: project.projectId, approved }), input.parentTitle);
    // F-804: a gate left open for limits.reminderMinutes (default 1440, 24 hours) is asked once more, as a reminder, and then waits without limit.
    const notifyGate = (gateName: string, options: any) => step(`${gateName}-notify`, { returns: Schema.String }, Effect.tryPromise(async () => {
      try {
        const gateAgent = cfg ? agentChoice(cfg.agents, input) : { provider: input.provider, model: input.model, modelOptions: input.modelOptions ?? [] };
        const approvedMode = input.runtimeMode ?? cfg?.agents?.permissionMode;
        const res: any = await notifyGateThread({
          runCli: agentCli(60000, approvedMode),
          enabled: cfg?.gates?.approvalThread ?? true,
          goalId: input.goalId,
          gateName,
          message: gateApprovalPrompt({ goalId: input.goalId, runId: run.id, gateName, kind: options.kind, title: options.title, choices: options.choices ?? [], baseBranch: input.baseBranch, goalBranch, packages: options.packages ?? [] }),
          ...gateAgent,
          approvedMode,
        });
        return String(res?.threadId ?? res?.skipped ?? "notified");
      } catch (e) {
        const record = failure({ step: gateName, operation: "notification", message: String(e), last: "Question prepared" });
        const warning = "Approval thread failed. " + describeFailure(record);
        console.error(warning);
        return warning;
      }
    }));
    const gate = (name: string, options: any) => Effect.gen(function* () {
      const minutes = input.reminderMinutes ?? cfg.limits.reminderMinutes;
      const since = yield* step(`${name}-asked`, { returns: Schema.Number }, Effect.sync(() => Date.now()));
      yield* note(`${name}-question`, `waiting for you: ${options.title}`);
      const notice = yield* notifyGate(name, options);
      if (notice.startsWith("Approval thread failed")) yield* note(`${name}-warning`, notice);
      const { packages: _packages, ...askOptions } = options;
      const answered = (a: any) => Effect.gen(function* () {
        const reason = Option.isSome(a) ? String((a.value as any)?.reason ?? "") : "";
        const detail = `answered ${choiceOf(a)} by ${byOf(a)}${reason ? `. ${reason}` : ""}`;
        yield* note(`${name}-answer`, detail);
        if (cfg && !["factory.plan", "factory.accept"].includes(options.kind)) {
          yield* step(`${name}-decision-log`, { returns: Schema.String }, Effect.sync(() => {
            logDecision(outputPath(input.projectPath, cfg.factoryFolder, input.goalId), name, detail, `${run.id}:${name}`);
            return "recorded";
          }));
        }
      });
      const first = yield* ask(name, { ...askOptions, timeout: `${minutes} minutes` });
      if (Option.isSome(first)) { yield* answered(first); return first; }
      // No answer is either the timeout or a withdrawn question; only the timeout earns a reminder.
      const expired = yield* step(`${name}-expired`, { returns: Schema.Boolean }, Effect.sync(() => Date.now() - since >= minutes * 60000));
      if (!expired) { yield* answered(first); return first; }
      const reminderOpts = { ...options, title: `Reminder: ${options.title}` };
      const reminder = yield* notifyGate(`${name}-reminder`, reminderOpts);
      if (reminder.startsWith("Approval thread failed")) yield* note(`${name}-reminder-warning`, reminder);
      const second = yield* ask(`${name}-reminder`, { ...askOptions, title: `Reminder: ${options.title}` });
      yield* answered(second);
      return second;
    });
    // F-204: an ambiguous launch pauses for the owner. A retry looks for the thread first and launches only if there is none.
    const retrying = (name: string, returns: any, work: () => Promise<any>) => Effect.gen(function* () {
      for (let n = 1; ; n++) {
        const id = n === 1 ? name : `${name}-try${n}`;
        const r: any = yield* step(id, { returns: Schema.Struct({ ambiguous: Schema.String, value: Schema.optional(returns) }) }, Effect.tryPromise(async () => {
          try { return { ambiguous: "", value: await work() }; }
          catch (e) { if (e instanceof AmbiguousLaunchError) return { ambiguous: e.message }; throw e; }
        }));
        if (!r.ambiguous) { yield* note(`${id}-done`, `${name}: ${JSON.stringify(r.value, (k, v) => (k === "reports" ? undefined : v))}`); return r.value as any; }
        const a = yield* gate(`gate-launch-${id}`, {
          kind: "factory.launch",
          title: `${r.ambiguous} Look at the thread list before answering.`,
          choices: [{ value: "Retry", description: "Adopt the thread if it exists, otherwise start one" }, { value: "Stop", description: "Start nothing more", requireReason: true }],
        });
        if (choiceOf(a) !== "Retry") return yield* stop("launch left unresolved; nothing was retried");
      }
    });
    // F-801: check for overlap and register in one store action, so two starting goals cannot both pass.
    // Registered before any agent starts, and again once planners have written the file scopes.
    const register = (name: string, packages: readonly any[]) => Effect.gen(function* () {
      const refusal = yield* step(name, { returns: Schema.String }, Effect.gen(function* () {
        const scope = [...new Set([...(input.fileScope ?? []), ...packages.flatMap((pk: any) => pk.fileScope ?? [])])];
        let refused = "";
        yield* store.entry("factory/active", Schema.String).update((cur) => {
          const others = goalsIn(cur).filter((f) => f.runId !== run.id);
          const again = others.some((f) => f.projectPath === input.projectPath && f.goalId === input.goalId);
          refused = again ? `goal id ${input.goalId} is already active in another run` : activeGoalReason(others, input.projectPath);
          return JSON.stringify(refused ? others : [...others, { goalId: input.goalId, projectPath: input.projectPath, runId: run.id, fileScope: scope }]);
        });
        return refused;
      }));
      if (refusal) return yield* stop(refusal);
    });
    yield* register("register-active-scope", input.packages ?? []);
    // F-906: with no packages given, planners (and a judge when there are several) write them. They change nothing.
    let planned: any[] = [];
    if (!input.packages?.length) {
      const design = yield* step("design-started", { returns: Schema.Struct({ id: Schema.Number, settings: Schema.String }) }, Effect.sync(() => {
        const settings = readSettingsFromDefaultBranch(input.projectPath);
        const unsafe = modeProblem(settingsPath(), input.projectId, input.runtimeMode ?? settings.agents.permissionMode);
        if (unsafe) throw new Error(unsafe);
        return { id: Date.now(), settings: JSON.stringify(settings) };
      }));
      cfg = JSON.parse(design.settings);
      const approvedMode = input.runtimeMode ?? cfg.agents.permissionMode;
      const designMs = (input.packageTimeoutMinutes ?? cfg.limits.packageTimeoutMinutes) * 60000;
      const designCli = agentCli(designMs, approvedMode);
      const propose = (pkg: string, label: string, message: string) => retrying(pkg === "judge" ? "design-judge" : `design-${pkg}`, Schema.Array(Package), async () => {
        const out = await launchPackage({ runCli: designCli, goal: input.goalId, pkg, attempt: design.id, label, message, ...agentChoice(cfg.agents, input), wait: true, approvedMode, report: input.parentThread, settleMs: designMs });
        return parsePackages(await threadText(designCli, String(out.threadId)));
      });
      const plans: any[] = [];
      for (let n = 1; n <= cfg.quality.planners; n++) plans.push(yield* propose(`plan-${n}`, `Plan ${n}: ${input.goalId}`, kickoff(skillsDir, "planner") + plannerPrompt(input)));
      planned = plans.length === 1 ? plans[0] : yield* propose("judge", `Judge plans: ${input.goalId}`, kickoff(skillsDir, "judge") + judgePrompt({ goal: input.goal, plans }));
      try { criteriaByPackage = checkGoal({ ...input, packages: planned, requireChecks: true }); }
      catch (error) { return yield* stop(redact(String(error)).text); }
      yield* register("register-planned-scope", planned);
    }
    const p: any = { ...input, packages: planned.length ? planned : input.packages };
    yield* title(`Factory ${p.goalId}`);
    const plan = yield* step("plan", { returns: Schema.Struct({ folder: Schema.String, planFile: Schema.String, planHash: Schema.String, mode: Schema.String, harnessDigest: Schema.String, rounds: Schema.Number, lanes: Schema.Number, maxFileMB: Schema.Number, maxGoalMB: Schema.Number, settings: Schema.String }) },
      Effect.tryPromise(async () => {
        const settings = readSettingsFromDefaultBranch(p.projectPath);
        const mode = p.runtimeMode ?? settings.agents.permissionMode;
        chooseVerifier(settings, agentChoice(settings.agents, p)); // refuses an impossible verifier before anything is made
        const baseline = digestAgentsRepo(harnessRoot(settings, factoryRepo));
        const unsafe = modeProblem(settingsPath(), p.projectId, mode);
        if (unsafe) throw new Error(unsafe);
        // One branch, in place: refuse a second Factory branch, any worktree, and a checkout with uncommitted changes.
        assertSingleBranch(p.projectPath, goalBranch);
        const dirty = trackedDirty(p.projectPath);
        if (dirty) throw new Error(`the project checkout has uncommitted changes; the Factory works in it and never stashes or discards. Commit or stash them, then start again:\n${dirty.slice(0, 300)}`);
        const initial = ensureGoalBranch(p.projectPath, p.goalId, p.baseBranch);
        pinGoalRef(p.projectPath, p.goalId, "tip", initial.tip);
        excludeGoalRecords(p.projectPath, settings.factoryFolder, p.goalId);
        const planFile = join(p.projectPath, settings.factoryFolder, p.goalId, "plan-R1.json");
        writeGoalRecord(p.projectPath, settings.factoryFolder, p.goalId, "plan-R1.json", "FactoryPlan", {
          planId: `plan-${p.goalId}`, revision: "R1", projectId: p.projectId, goal: p.goal,
          requirements: p.criteria.map((c, i) => ({ id: `FR-${i + 1}`, kind: "functional", text: c, criteria: [`AC-${i + 1}`] })),
          state: "draft", approvedMode: mode,
        }, p.projectId);
        writeGoalRecord(p.projectPath, settings.factoryFolder, p.goalId, "baseline.json", "HarnessBaseline", {
          baselineId: "hb-1", digests: [baseline], capturedAt: new Date().toISOString(),
        }, p.projectId);
        return { settings: JSON.stringify(settings), folder: settings.factoryFolder, planFile, planHash: sha256File(planFile), mode, harnessDigest: baseline.digest,
          rounds: settings.verification.maxRounds, lanes: settings.verification.swarmLanes, maxFileMB: settings.evidence.maxFileMB, maxGoalMB: settings.evidence.maxGoalMB };
      }),
    );

    cfg = JSON.parse(plan.settings);
    const author = agentChoice(cfg.agents, p);
    const verifier = chooseVerifier(cfg, author);
    const settleMs = (p.packageTimeoutMinutes ?? cfg.limits.packageTimeoutMinutes) * 60000;
    const goalDir = () => outputPath(p.projectPath, plan.folder, p.goalId);
    const record = (file: string, type: string, data: any) => writeGoalRecord(p.projectPath, plan.folder, p.goalId, file, type, data, p.projectId);
    const keepRecords = (message: string) => saveRecords({ repo: p.projectPath, folder: plan.folder, goal: p.goalId, baseBranch: p.baseBranch, message });
    /** Record the owner's answer at a gate. `at` names the commit they answered about, `cycle` a later acceptance round. */
    const recordDecision = (kind: string, answer: any, { at = "", cycle = 1 } = {}) => {
      const suffix = cycle === 1 ? "" : `-c${cycle}`;
      record(`decision-${kind}-R1${suffix}.json`, "Decision", {
        decisionId: `dec-${kind}-r1${suffix}`, gateKind: `factory.${kind}`, subject: `plan-${p.goalId}`, revision: "R1",
        choice: at ? `${choiceOf(answer)} @${at.slice(0, 12)}` : choiceOf(answer), answeredBy: byOf(answer), answeredAt: new Date().toISOString(),
      });
      return choiceOf(answer);
    };
    const warnings = yield* step("host-warnings", { returns: Schema.String },
      Effect.sync(() => {
        const usage = usageNote([author.provider, verifier.provider, cfg.improvement.enabled ? reviewerChain(cfg.improvement.reviewers, author)[0].provider : ""], { maxAgeMinutes: cfg.limits.quotaMaxAgeMinutes });
        return `${hostWarnings(settingsPath())}${usage ? ` Usage: ${usage}.` : ""}`;
      }));
    const planAnswer = yield* gate("gate-plan", {
      kind: "factory.plan",
      packages: p.packages,
      title: `Approve plan R1: ${p.goal}. ${p.packages.length} package(s)${planned.length ? ` written by the planner: ${p.packages.map((k: any) => `${k.id} ${k.title}`).join("; ")}` : ""}, agents run ${author.model} ${author.modelOptions.join(" ")}, verifiers ${verifier.model} ${verifier.modelOptions.join(" ")}, at ${plan.mode}, base ${p.baseBranch}, ${plan.lanes} verifier signal(s) per criterion. ${warnings}`,
      choices: [{ value: "Approve", description: "Start the agents" }, { value: "Reject", description: "Stop; no agent starts", requireReason: true }],
    });
    yield* step("record-plan-decision", { returns: Schema.String }, Effect.sync(() => {
      const choice = recordDecision("plan", planAnswer);
      logDecision(goalDir(), "plan", `${choice}: ${p.packages.map((k: any) => k.id).join(", ")}`, `${run.id}:plan`);
      keepRecords("plan decision");
      return choice;
    }));
    if (choiceOf(planAnswer) !== "Approve") return yield* stop("plan rejected; no agent started");
    const fresh = yield* step("check-plan-fresh", { returns: Schema.Boolean }, Effect.sync(() => sha256File(plan.planFile) === plan.planHash));
    if (!fresh) return yield* stop("plan changed after the question was raised; approval refused as stale");

    const runCli = agentCli(settleMs, plan.mode);
    const since = yield* step("run-started", { returns: Schema.Number }, Effect.sync(() => Date.now()));
    // F-902: every run that used agents ends with a review of its own session, by a second model.
    const improve = (outcome: string) => Effect.gen(function* () {
      // The merged goal branch is retired first (safe delete: an unmerged one stays), so the improvement can have the one branch.
      yield* step("retire-goal-branch", { returns: Schema.Number }, Effect.sync(() => (cfg.merge.removeBranches ? removeGoalBranches(p.projectPath, p.goalId, { base: p.baseBranch }).removed.length : 0)));
      if (!cfg.improvement.enabled) return "off in .factory.json";
      let previous = "";
      let attempt = 1;
      const chain = reviewerChain(cfg.improvement.reviewers, author);
      let pick = 0;
      // A reviewer whose provider is short of its usage reserve is passed over for the next in the chain.
      const hasRoom = (provider: string) => quotaDecision(readUsage(t3Home(), provider), { provider, reservePercent: cfg.limits.quotaReservePercent, maxAgeMinutes: cfg.limits.quotaMaxAgeMinutes }, Date.now()).ok;
      for (let n = 1; ; n++) {
        const r: any = yield* step(`improve-${n}`, { returns: Schema.Struct({ status: Schema.String, reason: Schema.String }) }, Effect.promise(async () => {
          try {
            return await improveFactory({ repo: factoryRepo, project: runCli, factory: agentCli(settleMs, plan.mode, { projectPath: factoryRepo }), goal: p.goalId, outcome, since, attempt, failure: previous,
              reviewer: chain[roomyReviewer(chain, pick, hasRoom)], approvedMode: plan.mode, report: p.parentThread, settleMs });
          } catch (e) { return { status: "failed", reason: String((e as any)?.message ?? e).slice(0, 500) }; }
        }));
        yield* note(`improve-${n}-done`, `self-improvement ${r.status}: ${r.reason}`);
        if (r.status !== "failed") return `${r.status}: ${r.reason}`;
        // A dead reviewer thread left nothing to fix: advance to the next reviewer in the chain.
        const dead = reviewerThreadFailed(r.reason);
        if (dead && pick + 1 < chain.length) pick++;
        previous = dead ? "" : r.reason;
        // An unclear launch is retried under the same id, so an existing reviewer is adopted, not duplicated.
        if (dead || !/ambiguous/.test(r.reason)) attempt++;
        const a = yield* gate(`gate-improve-${n}`, {
          kind: "factory.improve",
          title: `The Factory was not improved after ${p.goalId}: ${r.reason}. Try again?`,
          choices: [
            { value: "Retry", description: `Run the review again with ${chain[pick].provider}/${chain[pick].model}${dead ? "" : " and this failure"}` },
            ...(pick + 1 < chain.length ? [{ value: "Retry with another reviewer", description: `Use ${chain[pick + 1].provider}/${chain[pick + 1].model}, for when this reviewer is out of quota or keeps failing` }] : []),
            { value: "Skip", description: "Keep the Factory as it is", requireReason: true },
          ],
        });
        const choice = choiceOf(a);
        if (choice === "Retry with another reviewer" && pick + 1 < chain.length) pick++;
        else if (choice !== "Retry") return `skipped: ${r.reason}`;
      }
    });
    const roundOf = goalRounds({ goal: p, plan, cfg, author, verifier, runCli, skillsDir, settleMs });
    const waves = layers(p.packages);
    const [integrationCommand = "", ...integrationArgs] = (p.integrationCommand ?? "").split(" ").filter(Boolean);
    // What the last acceptance cycle produced: per package its result, and per criterion its verdict.
    let verified: Array<{ id: string; verified: boolean; candidateCommit: string; refusalReason: string }> = [];
    let verdicts: Array<{ criterion: string; verdict: string }> = [];
    let merged: any; let integration = ""; let ownerNote = "";
    // The base tip the integration check ran against; empty after a replay, which makes the merge check again.
    let testedBase = "";
    const rebuilds: number = cfg.limits.acceptCycles;
    for (let cycle = 1; ; cycle++) {
      const nm = (base: string) => (cycle === 1 ? base : `${base}-c${cycle}`);
      verified = []; verdicts = [];
      let evidenceCount = 0;
      /** Author, clean and verify one package, in rounds, until it is kept or undone. */
      const onePackage = (pkg: any) => Effect.gen(function* () {
        const criterion = criteriaByPackage.get(pkg.id);
        const kept = (commit: string) => { verified.push({ id: pkg.id, verified: true, candidateCommit: commit, refusalReason: "" }); verdicts.push({ criterion, verdict: "pass" }); };
        const refused = (refusalReason: string, verdict: string) => { verified.push({ id: pkg.id, verified: false, candidateCommit: "", refusalReason }); verdicts.push({ criterion, verdict }); };
        const missing = (pkg.dependencies ?? []).filter((d: string) => !verified.some((v) => v.id === d && v.verified));
        if (missing.length) return refused("not verified", `blocked (dependency ${missing.join(", ")} was not verified)`);

        const start = yield* step(nm(`tip-${pkg.id}`), { returns: Schema.String }, Effect.sync(() => requireGoalTip(p.projectPath, p.goalId, `refs/factory/${p.goalId}/tip`)));
        const history: string[][] = [];
        let tip = start; let last = { reason: "", reports: "" };
        for (let round = 1; ; round++) {
          const r = roundOf(pkg, { round, cycle, start, criterion });
          const id = (name: string) => nm(`${name}-${pkg.id}-r${round}`);
          const Work = Schema.Struct({ threadId: Schema.String, commit: Schema.String });
          const written = yield* retrying(id("launch"), Work, () => r.write(tip, { ownerNote, ...last }));
          const candidate = cfg.quality.cleanup ? yield* retrying(id("clean"), Work, () => r.clean(written)) : { commit: written.commit, threadId: "" };
          const checked = yield* retrying(id("verify"), Schema.Struct({ verdict: Schema.String, reason: Schema.String, entries: Schema.Number, reports: Schema.String }), () => r.verify(written, candidate));
          evidenceCount += checked.entries;
          yield* step(id("log"), { returns: Schema.String }, Effect.sync(() => {
            logDecision(goalDir(), `verify ${pkg.id} r${round}`, `${checked.verdict}: ${checked.reason} @${candidate.commit}${candidate.threadId ? `, cleaned by ${candidate.threadId}` : ""}`, `${run.id}:${id("log")}`);
            return checked.verdict;
          }));
          if (checked.verdict === "pass") {
            const settled = yield* step(id("done"), { returns: Schema.String }, Effect.sync(() => { const why = r.settle(written, candidate); return why ? `refused:${why}` : "verified"; }));
            const why = settled.startsWith("refused:") ? settled.slice("refused:".length) : "";
            return why ? refused(why, `refused: ${why}`) : kept(candidate.commit);
          }
          // The same failure on the same files twice means another round would not help.
          const tree = yield* step(id("tree"), { returns: Schema.String }, Effect.sync(() => git(p.projectPath, "rev-parse", `${candidate.commit}^{tree}`)));
          history.push([`${checked.verdict}: ${checked.reason}: ${tree}`]);
          const next = nextAction({ history, maxRounds: plan.rounds });
          if (next.action !== "correct") {
            yield* step(id("rollback"), { returns: Schema.String }, Effect.sync(() => { r.undo(candidate); return "rolled-back"; }));
            return refused("not verified", `${checked.verdict} (${next.reason})`);
          }
          yield* step(id("retry-prep"), { returns: Schema.String }, Effect.sync(() => { pinGoalRef(p.projectPath, p.goalId, "round", candidate.commit); return "ready"; }));
          last = checked; tip = candidate.commit;
        }
      });
      // Packages run one after another on the single goal branch in the project checkout.
      for (const id of waves.flat()) yield* onePackage(p.packages.find((pk: any) => pk.id === id));

      merged = yield* step(nm("merge"), { returns: Schema.Struct({ merged: Schema.Array(Schema.String), refused: Schema.Number, tip: Schema.String, summary: Schema.String, drift: Schema.String }) },
        Effect.tryPromise(async () => {
          const evidenceBroken = brokenEvidence(goalDir());
          const d = drift({ digest: plan.harnessDigest } as any, digestAgentsRepo(harnessRoot(cfg, factoryRepo)));
          const okIds = verified.filter((v) => v.verified && !evidenceBroken).map((v) => v.id);
          const refusedDetails = verified
            .filter((v) => !v.verified || evidenceBroken)
            .map((v) => ({ id: v.id, reason: evidenceBroken ? `evidence check failed (${evidenceBroken})` : (v.refusalReason || "not verified") }));
          const tip = git(p.projectPath, "rev-parse", goalBranch);
          const reviewed = verified.filter((v) => v.verified).at(-1);
          if (reviewed && reviewed.candidateCommit !== tip) throw new Error("The goal branch changed after verification. Review the changes and verify again before acceptance.");
          return {
            merged: okIds,
            refused: refusedDetails.length,
            tip,
            summary: acceptSummary({ repo: p.projectPath, baseBranch: p.baseBranch, goalBranch, evidenceCount, verdicts, refused: refusedDetails }),
            drift: d.drifted ? String(d.message) : "no harness drift",
          };
        }),
      );
      yield* note(nm("merge-done"), `packages merged into ${goalBranch}: ${merged.merged.join(", ") || "none"}; refused ${merged.refused}${merged.refused ? ` (${merged.summary})` : ""}`);
      integration = yield* step(nm("integration-test"), { returns: Schema.String },
        Effect.tryPromise(async () => {
          // F-409: checked on the goal merged into the base branch as it is now, not as it was when the goal started.
          const r = await integrationTestAtCommit({ repo: p.projectPath, sha: merged.tip, base: p.baseBranch, command: integrationCommand, args: integrationArgs });
          testedBase = r.ok ? String(r.base ?? "") : "";
          if (!r.ok) return `integration test failed at ${merged.tip.slice(0, 8)} (${r.reason})`;
          return integrationCommand ? `integration test passed at ${merged.tip.slice(0, 8)} merged with the current ${p.baseBranch}` : `merges cleanly with the current ${p.baseBranch}; no integration test configured`;
        }),
      );
      const running = yield* step(nm("running-threads"), { returns: Schema.Number }, Effect.tryPromise(async () => (await stillRunning(runCli, p.goalId)).length));

      const acceptAnswer = yield* gate(nm("gate-accept"), {
        kind: "factory.accept",
        title: `Accept ${p.goal}: merged ${merged.merged.length}/${p.packages.length} package(s), ${merged.refused} refused, ${running} thread(s) still running. ${merged.summary} ${String(merged.drift).replace(/\.+$/, "")}. ${integration}. Reviewed commit ${merged.tip.slice(0, 12)}.`,
        choices: [{ value: "Accept", description: `Record acceptance; a complete result is merged into ${p.baseBranch}` }, { value: "Reject", description: cycle <= rebuilds ? `Send it back to building with your reason (${rebuilds - cycle + 1} rebuild(s) left)` : "End the goal; no rebuild is left. Its branch and records are kept", requireReason: true }],
      });
      yield* step(nm("record-accept-decision"), { returns: Schema.String }, Effect.sync(() => {
        const choice = recordDecision("accept", acceptAnswer, { at: merged.tip, cycle });
        logDecision(goalDir(), "accept", `${choice} @${merged.tip}`, `${run.id}:${nm("accept")}`);
        keepRecords("acceptance decision");
        return choice;
      }));
      const outcome = acceptanceOutcome(Option.isSome(acceptAnswer) ? choiceOf(acceptAnswer) : undefined, { cycle, rebuilds });
      if (outcome === "withdrawn") { yield* improve("acceptance question withdrawn"); return yield* stop("the acceptance question was withdrawn; nothing was accepted"); }
      if (outcome === "accept") break;
      if (outcome === "stop") { yield* improve("acceptance rejected too often"); return yield* stop(`acceptance rejected ${cycle} time(s); branches and records kept`); }
      ownerNote = String((acceptAnswer.value as any)?.reason ?? "no reason given");
    }

    // The accepted run ends with its report, whatever happens to the merge, push and release.
    const deliver = (release: string, mergedIntoBase: boolean) => step("delivery-report", { returns: Schema.String }, Effect.sync(() => {
      const mergeCommit = mergedIntoBase ? git(p.projectPath, "log", p.baseBranch, "--merges", "--fixed-strings", `--grep=factory: merge ${goalBranch}`, "-1", "--format=%H") : "";
      const completion = completionSignals({ repo: p.projectPath, baseBranch: p.baseBranch, tip: merged.tip, mergedIntoBase, candidates: verified, verdicts: verdicts, packageCount: p.packages.length, criteriaCount: p.criteria.length, mergedIds: [...merged.merged], refused: merged.refused, integration });
      const limitations = [...(verifier.provider === author.provider ? ["verified by the authors' provider (self-review)"] : []), ...(merged.refused ? [`${merged.refused} package(s) refused`] : []), merged.drift, ...(completion.agree ? [] : [`done signals disagree: ${completion.disagreements.join("; ")}`])];
      record("delivery-report.json", "DeliveryReport", deliveryReport({ goal: p.goalId, criteria: [...p.criteria], verdicts: verdicts, candidates: verified, integration, limitations, mergeCommit, baseBranch: p.baseBranch, goalBranch, release, completion }));
      keepRecords("delivery report");
      return "written";
    }));
    // F-705: only complete work reaches the base branch: every package merged, nothing refused, no failed integration test.
    const ready = acceptanceDecision({ candidates: verified, verdicts: verdicts, packageCount: p.packages.length, criteriaCount: p.criteria.length, mergedIds: merged.merged, refused: merged.refused, integration }, cfg.merge.intoBase);
    const complete = ready.merge;
    for (let n = 1; complete; n++) {
      const r: any = yield* step(`merge-base-branch-${n}`, { returns: Schema.Struct({ merged: Schema.Boolean, reason: Schema.String }) },
        Effect.tryPromise(async () => {
          // F-409: the base may have moved while acceptance waited. Unless it is the tip already tested, or already in
          // the goal, the goal is checked again on the base as it is now before anything reaches it.
          const c = await recheckBeforeMerge({ repo: p.projectPath, sha: merged.tip, base: p.baseBranch, testedBase, command: integrationCommand, args: integrationArgs });
          if (!c.ok) return { merged: false, reason: c.reason };
          testedBase = c.base;
          return mergeIntoBase({ repo: p.projectPath, baseBranch: p.baseBranch, goalBranch, expectedTip: merged.tip });
        }));
      yield* note(`base-${n}-done`, r.merged ? `merged into ${p.baseBranch}` : `not merged into ${p.baseBranch}: ${r.reason}`);
      if (r.merged) break;
      const a = yield* gate(`gate-merge-${n}`, {
        kind: "factory.merge",
        title: `${goalBranch} is not merged into ${p.baseBranch}: ${r.reason}. Resolve the reported cause without discarding local work before choosing Retry.`,
        choices: [{ value: "Retry", description: "Try the merge again" }, { value: "Stop", description: `Leave ${p.baseBranch} unchanged`, requireReason: true }],
      });
      if (choiceOf(a) !== "Retry") {
        yield* deliver("not asked: not merged", false);
        yield* improve("accepted but not merged");
        return yield* stop(`accepted but not merged into ${p.baseBranch}; ${goalBranch} is kept`);
      }
    }
    if (!ready.publish) {
      yield* deliver("not asked: incomplete", false);
      yield* improve("accepted but incomplete");
      return yield* stop(`Accepted but incomplete. Nothing was pushed. ${ready.reasons.join(". ")}`);
    }
    const outcomeText = complete ? "accepted and merged" : "accepted without a base merge";
    if (!p.remote) {
      yield* deliver("not asked: no remote", complete);
      return { improvement: yield* improve(outcomeText), goalId: p.goalId, accepted: true, merged: merged.merged, mergedIntoBase: complete, pushed: false };
    }
    const pushAnswer = yield* gate("gate-push", {
      kind: "factory.push",
      title: `Push ${goalBranch} to ${p.remote} and open a draft pull request into ${p.baseBranch}? Nothing is pushed before you answer.`,
      choices: [{ value: "Push", description: "Push this branch only and open a draft PR" }, { value: "Hold", description: "Push nothing", requireReason: true }],
    });
    yield* step("record-push-decision", { returns: Schema.String }, Effect.sync(() => recordDecision("push", pushAnswer, { at: merged.tip })));
    if (choiceOf(pushAnswer) !== "Push") { yield* deliver("not asked: push held", complete); yield* improve(`${outcomeText}; push held`); return yield* stop("push held; nothing pushed"); }
    const pr = yield* step("push-and-draft-pr", { returns: Schema.Struct({ ref: Schema.String, pr: Schema.String }) },
      Effect.tryPromise(() => publishReviewed({
        home: t3Home(), run: run.id, repo: p.projectPath, remote: p.remote, branch: goalBranch, base: p.baseBranch, tip: merged.tip,
        forge: p.forge === "gh" ? ghForge(p.projectPath) : null, title: `Factory: ${p.goal}`,
        body: `${merged.summary}\n\n## Review guide\nCheck the changes and evidence against each approved criterion.\n${p.criteria.map((text: string, i: number) => `- AC-${i + 1} ${text}`).join("\n")}`,
        note: (key: string, id: string, text: string) => runLog({ repo: p.projectPath, folder: plan.folder, goal: p.goalId, runId: run.id, key: `${key}-${id}`, text }),
      })),
    );
    const releaseAnswer = yield* gate("gate-release", {
      kind: "factory.release",
      title: `Release decision for ${p.goal}. Draft pull request: ${pr.pr}. Answering authorizes nothing automatically; the Factory never marks it ready or merges it.`,
      choices: [{ value: "Ship", description: "Your decision to ship; you do it" }, { value: "Hold", description: "Do not ship", requireReason: true }],
    });
    yield* step("record-release-decision", { returns: Schema.String }, Effect.sync(() => recordDecision("release", releaseAnswer)));
    // F-704: the answer is the owner's own decision to ship. It authorizes nothing here.
    const release = choiceOf(releaseAnswer);
    yield* deliver(release, complete);
    return { improvement: yield* improve(`${outcomeText}; pushed; release ${release}`), goalId: p.goalId, accepted: true, merged: merged.merged, mergedIntoBase: complete, pushed: pr.ref, pr: pr.pr, release };
  }),
);
