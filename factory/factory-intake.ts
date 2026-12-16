import { t3Home } from "./factory-lib/quota.mjs";
import { failure, describeFailure } from "./factory-lib/recovery.mjs";
// GitHub issue intake (F-811). Every 15 minutes, each entry in store key factory/intake may turn one issue that an
// instructor labelled factory:ready into a Factory goal. The goal waits at gate-plan like any other.
import { execFile } from "node:child_process";
import { selfCli } from "./factory-lib/cli.mjs";
import { inWorkingWindow } from "./factory-lib/schedule.mjs";
import { readSettingsFromDefaultBranch } from "./factory-lib/git.mjs";
import { admitStart } from "./factory-lib/quota.mjs";
import { claimIssue, parseIntakeList, pickIssue, releaseIssue } from "./factory-lib/intake.mjs";

const { workflow, step, skip, every, Tick, store } = T3;

// Named apart from the handler's `run` parameter: a shadowed helper would turn every gh call into a TypeError.
const execIn = (file: string, args: string[], cwd: string) => new Promise<string>((resolve, reject) => {
  execFile(file, args, { cwd, maxBuffer: 16 * 1024 * 1024, timeout: 120000 }, (err: any, stdout, stderr) => (err ? reject(Object.assign(new Error(err.killed ? "timed out" : String(stderr || err.message)), { timedOut: Boolean(err.killed) })) : resolve(String(stdout))));
});
const t3In = (cwd: string) => (args: string[]) => { const [file, rest] = selfCli(args) as any; return execIn(file, rest, cwd); };

export default workflow(
  "factory-intake",
  { version: 1, payload: Tick, triggers: [every("15 minutes")] },
  Effect.fn(function* (tick, run) {
    const listJson = yield* step("load-intake", { returns: Schema.String }, Effect.gen(function* () {
      // `t3 workflow store set factory/intake '[...]'` stores the list itself; a JSON string of it is accepted too.
      const raw = yield* store.entry("factory/intake", Schema.Unknown).get;
      if (Option.isNone(raw)) return "[]";
      const value: any = typeof raw.value === "string" ? JSON.parse(raw.value) : raw.value;
      return JSON.stringify(parseIntakeList(typeof value === "string" ? JSON.parse(value) : value).filter((e) => e.enabled));
    }));
    const entries: any[] = JSON.parse(listJson);
    if (entries.length === 0) return yield* skip("no intake configured (store key factory/intake)");
    // The tick's time keeps goal ids the same when a step is replayed, so a claim is never made twice.
    const nowMs = yield* step("clock", { returns: Schema.Number }, Effect.sync(() => {
      const at = Date.parse(String((tick as any)?.scheduledAt ?? ""));
      return Number.isFinite(at) ? at : Date.now();
    }));
    const out: string[] = [];
    let started = 0;
    for (const cfg of entries) {
      const gh = (args: string[]) => execIn("gh", args, cfg.projectPath);
      const pick = yield* step(`pick-${cfg.name}`, { returns: Schema.Struct({ payload: Schema.String, issue: Schema.Number, labelAt: Schema.String, note: Schema.String }) }, Effect.promise(async () => {
        try {
          const settings = readSettingsFromDefaultBranch(cfg.projectPath);
          if (!inWorkingWindow(settings, new Date(nowMs))) return { payload: "", issue: 0, labelAt: "", note: "outside the working window" };
          const admitted = await admitStart({ payload: cfg, settings, runCli: t3In(cfg.projectPath), nowMs });
          if (!admitted.ok) return { payload: "", issue: 0, labelAt: "", note: admitted.reason };
          const r = await pickIssue({ cfg, gh, nowMs });
          return { payload: r.payload ? JSON.stringify(r.payload) : "", issue: r.issue, labelAt: r.labelAt ?? "", note: r.note ?? "" };
        } catch (e) { return { payload: "", issue: 0, labelAt: "", note: `could not read issues: ${String((e as any)?.message ?? e).slice(0, 300)}` }; }
      }));
      if (!pick.payload) { out.push(`${cfg.name}: ${pick.note}`); continue; }
      const payload = JSON.parse(pick.payload);
      const claim = yield* step(`claim-${cfg.name}`, { returns: Schema.Struct({ won: Schema.Boolean, winner: Schema.String, note: Schema.String }) }, Effect.tryPromise(async () => {
        try {
          const r = await claimIssue({ cfg, gh, journal: { home: t3Home(), run: run.id }, issue: pick.issue, goalId: payload.goalId, claimant: String(run.id).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16), since: pick.labelAt });
          return { won: r.won, winner: String(r.winner ?? ""), note: String((r as any).note ?? "") };
        } catch (error) {
          throw new Error(describeFailure(failure({ step: "claim-" + cfg.name, operation: "claim", message: "Issue #" + pick.issue + ". " + String(error), last: "Issue selected" })));
        }
      }));
      if (!claim.won) { out.push(`${cfg.name}: issue #${pick.issue} ${claim.note || `was claimed by another Factory (${claim.winner})`}`); continue; }
      // `--key` makes the start idempotent, so a replayed step cannot start the goal twice.
      // A start that clearly failed hands the issue back to the ready label, so it is not stranded as claimed. A
      // timeout may still have started the goal, so the claim stays and the note says where to look.
      const startNote = yield* step(`start-${cfg.name}`, { returns: Schema.String }, Effect.promise(async () => {
        try { await t3In(cfg.projectPath)(["workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", payload.goalId]); return ""; }
        catch (e: any) {
          if (e?.timedOut) return `starting goal ${payload.goalId} timed out; check Workflows before relabelling issue #${pick.issue}`;
          const why = `goal ${payload.goalId} did not start (${String(e?.message ?? e).slice(0, 200)})`;
          try { await releaseIssue({ cfg, gh, issue: pick.issue }); return `${why}; issue #${pick.issue} is back to ${cfg.label}`; }
          catch (r: any) { return `${why}; issue #${pick.issue} could not be handed back (${String(r?.message ?? r).slice(0, 120)}), so relabel it by hand`; }
        }
      }));
      if (startNote) { out.push(`${cfg.name}: ${startNote}`); continue; }
      started++;
      out.push(`${cfg.name}: issue #${pick.issue} started as goal ${payload.goalId}, waiting at gate-plan`);
    }
    if (!started) return yield* skip(out.join("; "));
    return out.join("\n");
  }),
);
