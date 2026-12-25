// Scheduling and long-run rules (F-801..F-808). Pure functions with an injected clock.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { databasePath, readRows, settingsPath } from "./cli.mjs";
import { inScope } from "./files.mjs";
import { git } from "./git.mjs";
import { RUNTIME_MODES } from "./settings.mjs";

/** Hash of a resolved template (stable key order, without bookkeeping fields), so approval follows the real content. */
export function templateHashOf(template) {
  const clean = Object.fromEntries(Object.entries(template).filter(([k]) => !["templateHash", "goalId", "source"].includes(k)).sort(([a], [b]) => a.localeCompare(b)));
  return createHash("sha256").update(JSON.stringify(clean)).digest("hex");
}
/** Files changed on the base branch since the commit the approval was given at. */
export function baseChangedSince(repo, approvedBase, baseBranch) {
  if (!approvedBase) return null;
  try { return git(repo, "diff", "--no-renames", "--name-only", `${approvedBase}..${baseBranch}`).split("\n").map((x) => x.trim()).filter(Boolean); } catch { return null; }
}

const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

/** F-808: may a new step start now? Window may wrap midnight. now is a Date in local time. */
export function inWorkingWindow(settings, now) {
  const w = settings.workingWindow; if (!w?.enabled) return true;
  const cur = now.getHours() * 60 + now.getMinutes(), s = toMin(w.start), e = toMin(w.end);
  return s <= e ? cur >= s && cur < e : cur >= s || cur < e;
}

/** F-801: one goal at a time per project, so an automatic start is skipped while any goal is active there. Returns the reason, else "". */
export function activeGoalReason(activeFactories, projectPath) {
  const hit = activeFactories.find((f) => f.projectPath === projectPath);
  return hit ? `another goal is active in this project (${hit.goalId})` : "";
}

/**
 * F-802: standing approval for a template. Ends on template change, base leaving scope, or the configured lifetime (default 30 days).
 * approval: { templateHash, approvedAt, scope: [paths] }
 */
export function standingApprovalState(approval, { templateHash, baseChangedFiles = [], now, maxDays = 30 }) {
  if (!approval) return { valid: false, reason: "no standing approval" };
  if (Number.isNaN(Date.parse(approval.approvedAt))) return { valid: false, reason: "approval date is not valid" };
  if (baseChangedFiles === null) return { valid: false, reason: "the base branch could not be compared with the approved commit" };
  if (approval.templateHash !== templateHash) return { valid: false, reason: "template changed" };
  const days = (now.getTime() - new Date(approval.approvedAt).getTime()) / 86400000;
  if (days > maxDays) return { valid: false, reason: `approval older than ${maxDays} days` };
  if (!Array.isArray(approval.scope)) return { valid: false, reason: "approval scope is not valid" };
  const out = baseChangedFiles.filter((f) => !inScope(f, approval.scope));
  if (out.length) return { valid: false, reason: `base changed outside the approved scope: ${out.slice(0, 3).join(", ")}` };
  return { valid: true };
}

/**
 * What the store keeps after a standing approval was judged invalid (undefined deletes it).
 * Only the judged value is deleted, so an approval renewed in the meantime survives.
 */
export const approvalAfterInvalid = (current, judged) => (current !== judged ? current : undefined);

/** F-805b, F-806: what the plan gate says about long runs: warnings, never a block. Reads T3 Code's settings; never writes them. */
export function hostWarnings(settingsFile) {
  let resumes = false;
  try { resumes = JSON.parse(readFileSync(settingsFile, "utf8")).autoResumeLimitedThreads === true; } catch { /* unreadable counts as off */ }
  return [
    !resumes && "Quota recovery is off, so a thread stopped by a usage limit will not resume by itself. Turn it on in T3 Code, or resume it yourself after the reset.",
    "Runs advance only while this computer is awake and T3 Code is running. Turn off sleep for long goals.",
  ].filter(Boolean).join(" ");
}

/** F-204: refuse before launch when the project's override would start agents above the approved mode. */
export function modeProblem(settingsFile, projectId, approved, launching = false) {
  if (!RUNTIME_MODES.includes(approved)) return "The approved permission mode is unknown. Check the goal and project settings.";
  let set;
  try { set = JSON.parse(readFileSync(settingsFile, "utf8")).projectSettingsOverrides?.[projectId]?.defaultRuntimeMode; }
  catch { return "Cannot verify the project permission mode. Check T3 Code settings.json and retry."; }
  if (!set && launching && approved !== "full-access") return `Set this project's default permission mode in T3 Code to ${approved} or lower before launching threads.`;
  if (!set) return null;
  if (RUNTIME_MODES.includes(set) && RUNTIME_MODES.indexOf(set) <= RUNTIME_MODES.indexOf(approved)) return null;
  return `T3 Code starts this project's threads at ${set === "full-access" ? "full access" : set} but the goal allows ${approved}. Change the project's permission mode, then start again.`;
}

/** A gate can wait for days. Check the current override just before starting each thread. */
export function checkedLaunch(runCli, { home, projectId, projectPath, approved }) {
  return async (args) => {
    if (args[0] === "thread" && args[1] === "start") {
      let id = projectId;
      if (projectPath || !id) {
        const rows = await readRows(databasePath(home), "select project_id, workspace_root from projection_projects where deleted_at is null");
        const matches = rows.filter((r) => r.workspace_root && !relative(r.workspace_root, projectPath));
        if (matches.length !== 1) throw new Error("Register this checkout as a single T3 Code project before launching a worker.");
        if (id && id !== matches[0].project_id) throw new Error("The T3 project ID does not match this checkout. Check the registered project before launching.");
        id = matches[0].project_id;
      }
      const problem = modeProblem(settingsPath(home), id, approved, true);
      if (problem) throw new Error(problem);
    }
    return runCli(args);
  };
}

/** A goal id the branch helper accepts: lower case, at most 41 characters. */
export const goalIdFor = (template, now) => `${String(template).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+/, "").slice(0, 27) || "goal"}-${now}`;

/** F-807: trigger payload -> the one entry payload. Tick and webhook both resolve a stored template. */
export function resolveTemplate(trigger, templates) {
  const name = trigger.template ?? trigger.body?.template;
  const t = Object.hasOwn(templates, name) && templates[name];
  if (!t) throw new Error(`unknown template ${JSON.stringify(name)}`);
  return { ...t, source: trigger.kind ?? "manual" };
}

