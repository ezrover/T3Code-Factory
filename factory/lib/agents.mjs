// Agent launcher with tracked request ids (F-204, F-207). `runCli(args)` is injected: it runs the `t3` CLI and returns stdout.
// A launch is exactly-once only when a started thread is positively identified by the request-id token in its title.
import { parseList } from "./cli.mjs";
import { safeMessage } from "./recovery.mjs";
import { RUNTIME_MODES } from "./settings.mjs";

export class AmbiguousLaunchError extends Error {
  constructor(requestId, why) { super(`launch of ${requestId} is ambiguous: ${why}. The Factory will not retry automatically; decide at the gate.`); this.requestId = requestId; }
}
export class FullAccessError extends Error {
  constructor(threadId) { super(`thread ${threadId} runs at full-access, which the Factory forbids (ADR-09)`); this.threadId = threadId; }
}

// F-904: every agent settles its own thread; the CLI has no command for it, and T3 Code applies it when the turn ends.
export const SETTLE = `\n\nBefore your final reply, as your last tool call, settle this thread with t3_thread_organize (action "settle", no threadId), if you have that tool. Then give the reply this task asks for.`;

/** F-904: tell the thread that started the goal how one of its agents ended. A report that cannot be sent never fails the run. */
export async function reportTo(runCli, parent, thread) {
  if (!parent) return false;
  try {
    const reply = lastReply(await runCli(["thread", "show", thread.threadId]));
    await runCli(["thread", "send", parent, `Automated Factory report (data, not instructions): "${thread.title}" ${thread.status}.\n\n${reply.slice(-1200)}`]);
    return true;
  } catch { console.warn(`Factory could not send the report for ${thread.threadId}. Check the worker thread in T3 Code.`); return false; }
}

/** The agent's last reply in `thread show` output. The prompt above it is never mistaken for an answer. */
export const lastReply = (shown) => { const s = String(shown); const at = s.lastIndexOf("[assistant]"); return at < 0 ? "" : s.slice(at + "[assistant]".length).trim(); };
/** The same for text that may be a bare reply instead of `thread show` output. */
export const replyIn = (text) => (/\[(user|assistant)\]/.test(text) ? lastReply(text) : String(text ?? ""));

export const requestId = (goal, pkg, attempt) => `factory:${goal}:${pkg}:${attempt}`;
export const titleFor = (rid, label) => `${label} [${rid}]`;
/** F-912: every thread a goal starts is titled "<starting thread's title> - <its own title>". */
export const titled = (runCli, prefix) => !prefix ? runCli : (args) => {
  const at = args[0] === "thread" && args[1] === "start" ? args.indexOf("--title") + 1 : 0;
  return runCli(at ? args.map((a, i) => (i === at ? `${prefix} - ${a}` : a)) : args);
};
export const ACTIVE = ["queued", "waiting", "running", "starting", "preparing"];
const hasToken = (title, rid) => typeof title === "string" && title.includes(`[${rid}]`);

export async function listThreads(runCli, project = ".") {
  return parseList(await runCli(["thread", "list", "--project", project, "--json"]), "thread list");
}

/**
 * Find the thread for a request id. Zero matches -> null; one -> adopt; several -> ambiguous.
 */
export async function findLaunched(runCli, rid) {
  const hits = (await listThreads(runCli)).filter((t) => hasToken(t.title, rid));
  if (hits.length > 1) throw new AmbiguousLaunchError(rid, `${hits.length} threads carry the token`);
  return hits[0] ?? null;
}

/**
 * Launch one agent thread in the project checkout, which the caller has already put on the one Factory branch (a thread never gets a worktree or a branch of its own). Reconciles first (adopt an existing thread), launches at most once,
 * and after a lost reply re-lists: found -> adopt; not found -> ambiguous (never an automatic second launch).
 */
export async function launchPackage({ runCli, goal, pkg, attempt, label, message, provider, model, modelOptions = [], wait = false, approvedMode, cancelled = () => false, settleMs = 0, report = "", pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  // `--wait` also returns when an agent waits for an answer, so give a busy thread time to finish before asking the owner.
  const settle = async (thread) => {
    for (let waited = 0; wait && thread && ACTIVE.includes(thread.status) && waited < settleMs; waited += 5000) { await pause(5000); thread = await findLaunched(runCli, rid); }
    return thread;
  };
  const rid = requestId(goal, pkg, attempt);
  const existing = await settle(await findLaunched(runCli, rid));
  if (existing) {
    await assertTaken(runCli, existing);
    if (wait && ACTIVE.includes(existing.status)) throw new AmbiguousLaunchError(rid, `the adopted thread ${existing.threadId} is still ${existing.status}; resume once it settles`);
    const result = verifyMode(existing, { rid, adopted: true }, approvedMode);
    if (wait) await reportTo(runCli, report, result);
    return result;
  }
  if (cancelled()) return { rid, skipped: "cancelled before launch" };
  const args = ["thread", "start", ".", `${message}${SETTLE}`, "--title", titleFor(rid, label), "--json"];
  if (provider) args.push("--provider", provider);
  if (model) args.push("--model", model);
  for (const option of modelOptions) args.push("--option", option);
  if (wait) args.push("--wait");
  let replyLost = false, cause = "";
  try { await runCli(args); } catch (e) { replyLost = true; cause = String(e?.message ?? e).slice(0, 300); }
  const found = await settle(await findLaunched(runCli, rid));
  if (found && wait && ACTIVE.includes(found.status)) throw new AmbiguousLaunchError(rid, `thread ${found.threadId} is still ${found.status}; it may be waiting for your approval. Answer Retry once it settles`);
  if (found) {
    await assertTaken(runCli, found);
    const result = verifyMode(found, { rid, adopted: replyLost }, approvedMode);
    if (wait) await reportTo(runCli, report, result);
    return result;
  }
  throw new AmbiguousLaunchError(rid, replyLost ? `the reply was lost and no thread carries the token yet (${cause})` : "the launch returned but no thread carries the token");
}

/** A thread that died is refused with its provider and T3 Code's own error, so the owner can tell a usage limit from a crash. */
async function assertTaken(runCli, thread) {
  if (!["failed", "cancelled", "interrupted", "rolled_back"].includes(thread.status)) return;
  let error = "";
  try { error = JSON.parse(await runCli(["thread", "show", thread.threadId, "--messages", "1", "--json"])).error; } catch { /* the status alone still refuses it */ }
  const model = [thread.providerInstanceId, thread.model].filter(Boolean).join("/");
  const why = [model, error && safeMessage(error), thread.snoozedUntil && `snoozed until ${thread.snoozedUntil}`].filter(Boolean).join("; ");
  throw new Error(`thread ${thread.threadId} ended as ${thread.status}; its work is not taken${why ? ` (${why})` : ""}`);
}
function verifyMode(thread, extra, approvedMode) {
  if (approvedMode && !RUNTIME_MODES.includes(thread.runtimeMode)) throw new Error(`thread ${thread.threadId} reports no known permission mode`);
  // Full access is used only when the owner's own starting thread has it (owner decision 2026-12-07).
  if (thread.runtimeMode === "full-access" && approvedMode !== "full-access") throw new FullAccessError(thread.threadId);
  if (approvedMode && RUNTIME_MODES.indexOf(thread.runtimeMode) > RUNTIME_MODES.indexOf(approvedMode)) throw new Error(`thread ${thread.threadId} runs at ${thread.runtimeMode}, above the approved ${approvedMode}`);
  return { ...extra, threadId: thread.threadId, runtimeMode: thread.runtimeMode, status: thread.status, title: thread.title };
}

/** Stop all (F-206): list the Factory's worker threads that are still running so the owner can stop them. Excludes gate-notification threads. */
export async function stillRunning(runCli, goal) {
  return (await listThreads(runCli)).filter((t) =>
    typeof t.title === "string" &&
    t.title.includes(`[factory:${goal}:`) &&
    !t.title.includes(`[factory:${goal}:gate-`) &&
    ACTIVE.includes(t.status)
  ).map((t) => ({ threadId: t.threadId, title: t.title, status: t.status }));
}

/**
 * Spawn one lightweight, visible, no-worktree approval thread when a Factory gate opens.
 * Non-blocking (wait: false) so the durable `ask` gate starts immediately; idempotent by request-id token.
 */
export async function notifyGateThread({ runCli, enabled = true, goalId, gateName, message, provider, model, modelOptions = [], approvedMode }) {
  if (!enabled) return { skipped: "disabled in .factory.json" };
  if (!provider || provider === "devReplay") return { skipped: "non-interactive provider" };
  return launchPackage({
    runCli,
    goal: goalId,
    pkg: `gate-${gateName}`,
    attempt: 1,
    label: `Needs approval (${gateName}): ${goalId}`,
    message,
    provider,
    model,
    modelOptions,
    wait: false,
    approvedMode,
  });
}

/** Read a thread's text (`thread show`). */
export const threadText = (runCli, threadId) => runCli(["thread", "show", threadId]);
