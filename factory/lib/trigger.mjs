// What the webhook and the daily trigger share (F-801, F-802, F-807, F-809, F-810): a stored template becomes a goal
// only with a valid standing approval, inside the working window, and with nothing else going on in the project.
import { selfRunner } from "./cli.mjs";
import { readSettingsFromDefaultBranch } from "./git.mjs";
import { admitStart } from "./quota.mjs";
import { activeGoalReason, approvalAfterInvalid, baseChangedSince, goalIdFor, inWorkingWindow, resolveTemplate, standingApprovalState, templateHashOf } from "./schedule.mjs";

/** The template a webhook body names: { name, problem }. */
export function templateNamed(body) {
  let parsed;
  try { parsed = JSON.parse(body); } catch { return { name: "", problem: "body is not JSON" }; }
  return typeof parsed?.template === "string" && parsed.template.trim() ? { name: parsed.template, problem: "" } : { name: "", problem: "the body names no template" };
}

/**
 * May this template start a goal now? template, approval and active are the stored JSON texts, undefined when unset.
 * Returns { ok, reason, payload } and, when the stored approval has ended, dropApproval.
 */
export function templateStart({ kind, name, template, approval, active, now }) {
  const no = (reason, more = {}) => ({ ok: false, reason, payload: "", ...more });
  if (template === undefined) return no(`unknown template ${name}`);
  const goal = resolveTemplate({ kind, template: name }, { [name]: JSON.parse(template) });
  const settings = readSettingsFromDefaultBranch(goal.projectPath);
  if (!inWorkingWindow(settings, now)) return no("outside the working window");
  const given = approval === undefined ? null : JSON.parse(approval);
  const state = standingApprovalState(given, {
    templateHash: templateHashOf(goal), now, maxDays: settings.limits.approvalDays,
    baseChangedFiles: baseChangedSince(goal.projectPath, given?.approvedBase, goal.baseBranch),
  });
  if (!state.valid) return no(`needs approval: ${state.reason}`, { dropApproval: given !== null });
  const busy = activeGoalReason(JSON.parse(active ?? "[]"), goal.projectPath);
  if (busy) return no(busy);
  return { ok: true, reason: "", payload: JSON.stringify({ ...goal, goalId: goalIdFor(name, now.getTime()) }) };
}

/**
 * The workflow steps that turn a stored template into a running goal, given the globals T3 Code gives a workflow file.
 * Without `name` it is the template in store key factory/recurring.
 */
export function* startTemplate({ T3, Effect, Schema, Option }, { kind, name: named }) {
  const { step, skip, store } = T3;
  const plan = yield* step("resolve", { returns: Schema.Struct({ ok: Schema.Boolean, reason: Schema.String, payload: Schema.String }) }, Effect.gen(function* () {
    const read = (key) => Effect.map(store.entry(key, Schema.String).get, Option.getOrUndefined);
    const name = named ?? (yield* read("factory/recurring"));
    if (!name) return { ok: false, reason: "no recurring template is set (store key factory/recurring)", payload: "" };
    const approval = yield* read(`factory/approvals/${name}`);
    const { dropApproval, ...start } = templateStart({ kind, name, approval, template: yield* read(`factory/templates/${name}`), active: yield* read("factory/active"), now: new Date() });
    if (dropApproval) yield* store.entry(`factory/approvals/${name}`, Schema.String).update((cur) => approvalAfterInvalid(Option.getOrUndefined(cur), approval));
    return start;
  }));
  if (!plan.ok) return yield* skip(plan.reason);
  const payload = JSON.parse(plan.payload);
  // F-809, F-810: hold the start while the owner is working in the project or a provider is short of usage.
  const admitted = yield* step("admit", { returns: Schema.Struct({ ok: Schema.Boolean, reason: Schema.String }) }, Effect.promise(() =>
    admitStart({ payload, settings: () => readSettingsFromDefaultBranch(payload.projectPath), runCli: selfRunner(payload.projectPath) })));
  if (!admitted.ok) return yield* skip(admitted.reason);
  return yield* step("start-factory", { returns: Schema.String }, Effect.tryPromise(() => startGoal(payload)));
}

/** Start the Factory on a payload. `--key` makes it idempotent, so a replayed step cannot start the goal twice. */
export const startGoal = async (payload) =>
  (await selfRunner(payload.projectPath, 120000)(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId])).trim();
