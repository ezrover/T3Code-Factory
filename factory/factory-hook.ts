// Webhook trigger for the Factory (F-807). POST {"template":"<name>"} to the hook URL from `t3 workflow hooks`.
import { execFile } from "node:child_process";
import { selfCli } from "./factory-lib/cli.mjs";
import { resolveTemplate, standingApprovalState, blockOverlap, inWorkingWindow, templateHashOf, baseChangedSince, approvalAfterInvalid, goalIdFor } from "./factory-lib/schedule.mjs";
import { readSettingsFromDefaultBranch } from "./factory-lib/git.mjs";
import { admitStart } from "./factory-lib/quota.mjs";

const { workflow, step, skip, webhook, WebhookRequest, store } = T3;

export default workflow(
  "factory-hook",
  { version: 1, payload: WebhookRequest, triggers: [webhook("factory")] },
  Effect.fn(function* (req) {
    const body = yield* step("parse", { returns: Schema.String }, Effect.sync(() => String(req.body ?? "")));
    const plan = yield* step("resolve", { returns: Schema.Struct({ ok: Schema.Boolean, reason: Schema.String, payload: Schema.String }) },
      Effect.gen(function* () {
        let parsed: any; try { parsed = JSON.parse(body); } catch { return { ok: false, reason: "body is not JSON", payload: "" }; }
        if (typeof parsed?.template !== "string") return { ok: false, reason: "the body names no template", payload: "" };
        const tpl = yield* store.entry(`factory/templates/${parsed.template}`, Schema.String).get;
        if (Option.isNone(tpl)) return { ok: false, reason: `unknown template ${parsed.template}`, payload: "" };
        const template = JSON.parse(tpl.value);
        const merged = resolveTemplate({ kind: "webhook", template: parsed.template }, { [parsed.template]: template });
        const settings = readSettingsFromDefaultBranch(merged.projectPath);
        if (!inWorkingWindow(settings, new Date())) return { ok: false, reason: "outside the working window", payload: "" };
        const ap = yield* store.entry(`factory/approvals/${parsed.template}`, Schema.String).get;
        const state = standingApprovalState(Option.isSome(ap) ? JSON.parse(ap.value) : null, { templateHash: templateHashOf(merged), baseChangedFiles: baseChangedSince(merged.projectPath, Option.isSome(ap) ? JSON.parse(ap.value).approvedBase : undefined, merged.baseBranch), now: new Date(), maxDays: settings.limits.approvalDays });
        if (!state.valid && Option.isSome(ap)) yield* store.entry(`factory/approvals/${parsed.template}`, Schema.String).update((cur) => approvalAfterInvalid(Option.isSome(cur) ? cur.value : undefined, ap.value));
        if (!state.valid) return { ok: false, reason: `needs approval: ${state.reason}`, payload: "" };
        const active = yield* store.entry("factory/active", Schema.String).get;
        const scope = [...(merged.fileScope ?? []), ...(merged.packages ?? []).flatMap((k: any) => k.fileScope ?? [])];
        const clash = blockOverlap(scope, (Option.isSome(active) ? JSON.parse(active.value) : []).filter((f: any) => f.projectPath === merged.projectPath));
        if (clash.blocked) return { ok: false, reason: String(clash.reason), payload: "" };
        return { ok: true, reason: "", payload: JSON.stringify({ ...merged, goalId: goalIdFor(parsed.template, Date.now()) }) };
      }),
    );
    if (!plan.ok) return yield* skip(plan.reason);
    const payload = JSON.parse(plan.payload);
    // F-809, F-810: hold the start while the owner is working in the project or a provider is short of usage.
    const admitted = yield* step("admit", { returns: Schema.Struct({ ok: Schema.Boolean, reason: Schema.String }) }, Effect.promise(() =>
      admitStart({ payload, settings: () => readSettingsFromDefaultBranch(payload.projectPath), runCli: (args: string[]) => new Promise<string>((resolve, reject) => {
        execFile(...selfCli(args), { cwd: payload.projectPath, maxBuffer: 16 * 1024 * 1024, timeout: 60000 }, (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve(String(stdout))));
      }) })));
    if (!admitted.ok) return yield* skip(admitted.reason);
    return yield* step("start-factory", { returns: Schema.String }, Effect.tryPromise(() => new Promise<string>((resolve, reject) => {
      execFile(...selfCli(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId]), (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message))) : resolve(String(stdout).trim())));
    })));
  }),
);
