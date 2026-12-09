// Admission before an automatic start (F-809, F-810). Plain Node; T3 Code's files are read, never written.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ACTIVE } from "./agents.mjs";
import { agentChoice, chooseVerifier } from "./settings.mjs";
import { reviewerFor } from "./improve.mjs";
import { checkoutProblem } from "./git.mjs";

/** True for any thread started by the Factory or its monitor: their titles carry a request-id token. */
export const isFactoryOwnedThread = (t) => typeof t?.title === "string" && (t.title.includes("[factory:") || t.title.includes("[factory-monitor:"));

/**
 * The usage reading T3 Code keeps for one provider instance in <T3 home>/caches/*.json (`usageLimits`).
 * Found by the file's `instanceId`, falling back to `<provider>.json`. Missing or unreadable -> null.
 */
export function readUsage(t3Home, provider) {
  const dir = join(t3Home, "caches");
  if (!provider || !existsSync(dir)) return null;
  let fallback = null;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    let d; try { d = JSON.parse(readFileSync(join(dir, f), "utf8")); } catch { continue; }
    // A matching file without a reading does not end the search: another file may hold it.
    if (d?.instanceId === provider && d.usageLimits) return d.usageLimits;
    if (f === `${provider}.json` && d?.usageLimits) fallback = d.usageLimits;
  }
  return fallback;
}

/**
 * F-809: may an automatic start spend this provider's usage? Every window must keep its reserve.
 * The reserve shrinks in step with the time left before the window resets, so quota about to reset is not held back.
 * A missing or unavailable reading is unknown: the start goes ahead and says so (a provider that never reports usage
 * would otherwise never run). A stale reading still holds when it is already short and its window has not reset.
 */
export function quotaDecision(usage, { provider, reservePercent, maxAgeMinutes }, nowMs) {
  if (!reservePercent) return { ok: true, known: false, reason: "quota check off" };
  const windows = Array.isArray(usage?.windows) ? usage.windows.filter((w) => w && typeof w === "object") : [];
  if (!windows.length) {
    const why = usage?.unavailable?.message ?? "T3 Code has no usage reading";
    return { ok: true, known: false, reason: `usage of ${provider} unknown (${why}); started without a quota check` };
  }
  const age = (nowMs - Date.parse(usage.checkedAt)) / 60000;
  const stale = !Number.isFinite(age) || age > maxAgeMinutes;
  const unknown = { ok: true, known: false, reason: `usage of ${provider} was last read ${Number.isFinite(age) ? `${Math.round(age)} minutes` : "at an unknown time"} ago; started without a quota check` };
  let unreadable = false;
  for (const w of windows) {
    // Only a real number is a reading: Number(null) would be 0% used. One unreadable window does not hide the others.
    const used = typeof w.usedPercent === "number" ? w.usedPercent : NaN;
    if (!Number.isFinite(used)) { unreadable = true; continue; }
    const reset = Date.parse(w.resetsAt ?? ""), span = Number(w.windowDurationMins) * 60000;
    // A window that has reset since the reading no longer has that usage.
    if (Number.isFinite(reset) && reset <= nowMs) continue;
    const share = Number.isFinite(reset) && span > 0 ? Math.max(0, Math.min(1, (reset - nowMs) / span)) : 1;
    const reserve = reservePercent * share, left = 100 - used;
    // Usage only grows until a window resets, so an old reading that is already short still holds until that reset.
    if (left < reserve && (!stale || reset > nowMs)) {
      return { ok: false, known: true, reason: `${provider} ${w.label ?? w.id} window has ${left}% left, below its ${Math.ceil(reserve)}% reserve${Number.isFinite(reset) ? ` until it resets at ${new Date(reset).toISOString()}` : ""}${stale ? ` (reading ${Number.isFinite(age) ? `${Math.round(age)} minutes old` : "of unknown age"})` : ""}` };
    }
  }
  if (stale) return unknown;
  if (unreadable) return { ok: true, known: false, reason: `usage of ${provider} has an unreadable window; the others leave room` };
  return { ok: true, known: true, reason: `${provider}: ${windows.map((w) => `${w.label ?? w.id} ${w.usedPercent}% used`).join(", ")}` };
}

/**
 * F-810: is the owner working in this project? Any thread not started by the Factory that is running, or changed
 * within the idle window, counts. idleMinutes 0 turns the check off.
 */
export function ownerActivity(threads, { idleMinutes, nowMs }) {
  if (!idleMinutes) return { active: false, reason: "owner-idle check off" };
  const since = nowMs - idleMinutes * 60000;
  // A thread waiting for an answer says the owner is away, and a settled thread's updatedAt moves on metadata sweeps,
  // so those count by when they last changed in earnest.
  const working = ACTIVE.filter((x) => x !== "waiting");
  const hit = (Array.isArray(threads) ? threads : []).find((t) => t && !isFactoryOwnedThread(t) &&
    (working.includes(t.status) || (t.settled ? Date.parse(t.settledAt) >= since : Date.parse(t.updatedAt) >= since)));
  return hit
    ? { active: true, reason: `you were active in this project less than ${idleMinutes} minutes ago (thread "${String(hit.title ?? hit.threadId).slice(0, 60)}")` }
    : { active: false, reason: `no activity for ${idleMinutes} minutes` };
}

/**
 * F-809, F-810: one decision for a recurring, webhook or intake start. providers: the authors' and verifiers'.
 * readUsageFor(provider) and threads are injected so the rule is tested without T3 Code.
 */
export function admit({ settings, providers, readUsageFor, threads, nowMs }) {
  const owner = ownerActivity(threads, { idleMinutes: settings.limits.ownerIdleMinutes, nowMs });
  if (owner.active) return { ok: false, reason: owner.reason, notes: [] };
  const notes = [];
  for (const provider of [...new Set(providers.filter(Boolean))]) {
    const q = quotaDecision(readUsageFor(provider), { provider, reservePercent: settings.limits.quotaReservePercent, maxAgeMinutes: settings.limits.quotaMaxAgeMinutes }, nowMs);
    if (!q.ok) return { ok: false, reason: q.reason, notes };
    notes.push(q.reason);
  }
  return { ok: true, reason: "", notes };
}

/** The T3 Code home the server and CLI use. */
export const t3Home = (env = process.env) => env.T3CODE_HOME || join(homedir(), ".t3");

/**
 * F-809, F-810: the admission check a trigger runs on its resolved start payload. Reads the project's threads with
 * `t3 thread list` (runCli) and the usage of the authors', verifiers' and closing reviewer's providers. The thread the
 * goal reports to is left out of the activity check. A checkout a new goal cannot take (a Factory branch already there,
 * a worktree, uncommitted tracked changes) refuses first. Never throws: a failure is a refusal.
 */
export async function admitStart({ payload, settings: read, runCli, nowMs = Date.now(), home = t3Home(), checkout = checkoutProblem }) {
  try {
    // The goal works in the project's own checkout, so one it cannot take is found before anything is claimed or started.
    const blocked = checkout(payload.projectPath);
    if (blocked) return { ok: false, reason: blocked };
    const settings = typeof read === "function" ? read() : read;
    const author = agentChoice(settings.agents, payload);
    const verifier = chooseVerifier(settings, author);
    // The run's closing self-review spends its reviewer's provider too.
    const reviewer = settings.improvement.enabled ? reviewerFor(settings.improvement.reviewers, author).provider : "";
    const threads = JSON.parse((await runCli(["thread", "list", "--project", payload.projectPath, "--json"])) || "[]");
    if (!Array.isArray(threads)) throw new Error("t3 thread list did not return a list");
    // The thread the goal reports to receives the Factory's own messages; those are not the owner working.
    const owners = threads.filter((t) => !payload.parentThread || t?.threadId !== payload.parentThread);
    const r = admit({ settings, providers: [author.provider, verifier.provider, reviewer], readUsageFor: (p) => readUsage(home, p), threads: owners, nowMs });
    return { ok: r.ok, reason: r.ok ? r.notes.join("; ") : r.reason };
  } catch (e) {
    return { ok: false, reason: `admission could not be checked: ${String(e?.message ?? e).slice(0, 300)}` };
  }
}

/** The plan gate's usage line for a manual start: what each provider has used, never a refusal or a reserve. */
export function usageNote(providers, { nowMs = Date.now(), maxAgeMinutes = 60, home = t3Home() } = {}) {
  return [...new Set(providers.filter(Boolean))].map((provider) => {
    const u = readUsage(home, provider);
    const windows = Array.isArray(u?.windows) ? u.windows.filter((w) => w && typeof w === "object") : [];
    if (!windows.length) return `${provider} unknown${u?.unavailable?.message ? ` (${u.unavailable.message})` : ""}`;
    const age = Math.round((nowMs - Date.parse(u.checkedAt)) / 60000);
    return `${provider}: ${windows.map((w) => `${w.label ?? w.id} ${typeof w.usedPercent === "number" ? `${w.usedPercent}%` : "?"} used`).join(", ")}${!(age <= maxAgeMinutes) ? ` (read ${Number.isFinite(age) ? `${age} minutes` : "at an unknown time"} ago)` : ""}`;
  }).join("; ");
}
