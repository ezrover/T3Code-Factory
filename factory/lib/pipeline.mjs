// Pipeline elements (F-208): decomposition, concurrency, bounded correction, diminishing returns, re-verification, integration test.
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { goalBranch } from "./git.mjs";

/** Pure input validation shared by offline checks, CLI launches and workflow admission. */
export function checkGoal(input) {
  const text = (v) => typeof v === "string" && v.trim().length > 0;
  for (const key of ["projectPath", "projectId", "goalId", "baseBranch", "goal"]) {
    if (!text(input?.[key])) throw new Error(`The ${key} field is empty. Supply it before starting.`);
  }
  goalBranch(input.goalId);
  if (input.baseBranch.startsWith("-") || input.baseBranch.startsWith("factory/")) throw new Error("Choose a base branch outside the Factory branches.");
  if (input.remote !== undefined && (!text(input.remote) || input.remote.startsWith("-"))) throw new Error("Supply a remote name or omit remote.");
  if (!Array.isArray(input.criteria) || !input.criteria.length || input.criteria.length > 999 || !input.criteria.every(text)) throw new Error("Provide 1 to 999 nonempty acceptance criteria.");
  if (input.packages === undefined) return new Map();
  if (!Array.isArray(input.packages)) throw new Error("Provide packages as an array.");
  for (const pkg of input.packages) {
    if (!text(pkg?.title) || !text(pkg.message)) throw new Error(`Package ${pkg?.id ?? "(unnamed)"} needs a title and message.`);
    for (const key of ["checks", "dependencies", "fileScope"]) {
      if (pkg[key] !== undefined && (!Array.isArray(pkg[key]) || !pkg[key].every(text))) throw new Error(`Package ${pkg.id} needs a list of nonempty strings for ${key}.`);
    }
    const problem = input.requireChecks && harnessFirstProblem(pkg);
    if (problem) throw new Error(problem);
  }
  return input.packages.length ? packageCriteria(input.packages, input.criteria) : new Map();
}

/** Resolve implicit criteria in execution order, before asking anyone to approve the plan. */
export function packageCriteria(packages, criteria) {
  const byId = new Map(packages.map((p) => [p.id, p]));
  const missing = new Set(criteria.map((_, i) => `AC-${i + 1}`));
  const result = new Map();
  for (const [i, id] of layers(packages).flat().entries()) {
    const criterion = byId.get(id).criterion ?? `AC-${Math.min(i + 1, criteria.length)}`;
    if (typeof criterion !== "string" || !/^AC-[1-9]\d*$/.test(criterion) || Number(criterion.slice(3)) > criteria.length) throw new Error(`package ${id}: bad criterion ${criterion}`);
    missing.delete(criterion);
    result.set(id, criterion);
  }
  if (missing.size) throw new Error(`Assign a package to each missing criterion before starting: ${[...missing].join(", ")}.`);
  return result;
}

/** Dependency-aware decomposition: layers of packages whose dependencies are all in earlier layers. Cycles and unknown deps throw. */
export function layers(packages) {
  const seen = new Set();
  for (const p of packages) { if (typeof p?.id !== "string" || !/^pkg-[a-z0-9][a-z0-9-]{0,30}$/.test(p.id)) throw new Error(`bad package id ${JSON.stringify(p.id)}`); if (seen.has(p.id)) throw new Error(`duplicate package id ${p.id}`); seen.add(p.id); }
  const ids = new Set(packages.map((p) => p.id)); const done = new Set(); const out = []; let left = [...packages];
  for (const p of packages) for (const d of p.dependencies ?? []) if (!ids.has(d)) throw new Error(`package ${p.id} depends on unknown package ${d}`);
  while (left.length) {
    const ready = left.filter((p) => (p.dependencies ?? []).every((d) => done.has(d)));
    if (!ready.length) throw new Error(`dependency cycle among ${left.map((p) => p.id).join(", ")}`);
    out.push(ready.map((p) => p.id)); ready.forEach((p) => done.add(p.id)); left = left.filter((p) => !done.has(p.id));
  }
  return out;
}

/** Verification harness first: a package must name its checks before its author starts. */
export const harnessFirstProblem = (pkg) => (Array.isArray(pkg.checks) && pkg.checks.length > 0 ? null : `package ${pkg.id} names no verification checks; write them before the author starts`);

/**
 * Bounded correction rounds with a diminishing-returns stop.
 * history: failure signatures per round (arrays of strings). Returns { action: "verify"|"correct"|"stop-ask-owner", reason }.
 */
export function nextAction({ history, maxRounds }) {
  const rounds = history.length;
  if (rounds && history[rounds - 1].length === 0) return { action: "verify", reason: "no failures in the last round" };
  if (rounds >= maxRounds) return { action: "stop-ask-owner", reason: `${maxRounds} rounds used` };
  if (rounds >= 2) {
    const a = new Set(history[rounds - 2]), b = history[rounds - 1];
    if (b.length >= a.size && b.every((x) => a.has(x))) return { action: "stop-ask-owner", reason: "diminishing returns: the same failures repeat" };
  }
  return { action: "correct", reason: `round ${rounds + 1} of ${maxRounds}` };
}

/** The acceptance answer. choice is undefined when there is no answer (withdrawn question): neither Accept nor Reject. */
export const acceptanceOutcome = (choice) => (choice === undefined ? "withdrawn" : choice === "Accept" ? "accept" : "reject");

/**
 * F-409: run the integration command on `sha` in the repository's own checkout, detached, so no worktree and no branch is made.
 * With `base`, the checkout is `sha` merged into the base branch's current tip, so a base that moved since the goal
 * started is tested too; a merge conflict fails without running the command. Without a command only the merge is checked.
 * A checkout with uncommitted tracked changes fails without touching anything. The checkout returns to where it was,
 * unless someone committed or edited a tracked file in it while the check ran: then nothing is reset or switched,
 * the check fails, and the reason says where the checkout was left.
 */
export async function integrationTestAtCommit({ repo, sha, base = "", command, args = [] }) {
  const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const baseTip = base ? git("rev-parse", `refs/heads/${base}`) : "";
  const behind = baseTip !== "" && (() => { try { git("merge-base", "--is-ancestor", baseTip, sha); return false; } catch { return true; } })();
  const dirty = git("status", "--porcelain", "--untracked-files=no");
  if (dirty) return { ok: false, reason: `the checkout has uncommitted changes, so the integration check cannot run:\n${dirty.slice(0, 300)}`, sha, base: baseTip };
  const start = (() => { try { return git("symbolic-ref", "--quiet", "--short", "HEAD"); } catch { return git("rev-parse", "HEAD"); } })();
  // The commit the command runs on. A different HEAD, or a tracked change, afterwards is someone else's work.
  let own = "";
  const result = await (async () => {
    git("checkout", "--quiet", "--detach", behind ? baseTip : sha);
    own = git("rev-parse", "HEAD");
    if (behind) {
      // A committed merge, so the command sees a clean tree whose HEAD holds both the goal and the current base.
      try { git("-c", "user.email=factory@local", "-c", "user.name=Factory", "-c", "commit.gpgsign=false", "merge", "--no-ff", "--no-verify", "-m", `factory: integration check of ${sha.slice(0, 12)} on ${base}`, sha); }
      catch (e) {
        const conflict = (() => { try { return git("diff", "--name-only", "--diff-filter=U") !== ""; } catch { return false; } })();
        try { git("merge", "--abort"); } catch { /* nothing to abort */ }
        own = git("rev-parse", "HEAD");
        return { ok: false, reason: conflict ? `conflicts with the current ${base}` : `could not merge with the current ${base}: ${String(e.stderr || e.message).trim().slice(0, 300)}`, sha, base: baseTip };
      }
      own = git("rev-parse", "HEAD");
    }
    if (!command) return { ok: true, sha, base: baseTip, reason: "" };
    return { ...(await integrationTest({ cwd: repo, command, args })), sha, base: baseTip };
  })().catch((e) => ({ ok: false, reason: `the integration check could not run: ${String(e.stderr || e.message).trim().slice(0, 300)}`, sha, base: baseTip }));
  // Never reset or leave work that appeared during the check: a commit on the detached HEAD or an edited tracked file.
  try {
    const head = git("rev-parse", "HEAD"), changed = git("status", "--porcelain", "--untracked-files=no");
    if (own && (head !== own || changed)) {
      return { ok: false, sha, base: baseTip, reason: `the checkout changed while the integration check ran (${head !== own ? `a commit ${head.slice(0, 8)} was made on its detached HEAD` : `tracked files were changed, by the command or by someone working in it:\n${changed.slice(0, 300)}\nIf integrationCommand rewrote them, use a form that only checks, such as a formatter's --check option`}); nothing was reset, and the checkout is left detached so no work is lost. Save that work, then run "git checkout ${start}"` };
    }
    if (own) git("checkout", "--quiet", start);
  } catch (e) { return { ok: false, sha, base: baseTip, reason: `the checkout could not be returned to ${start}: ${String(e.stderr || e.message).trim().slice(0, 300)}` }; }
  return result;
}

/**
 * F-409: before an accepted goal reaches the base branch, check it again on the base as it is now, unless the base is
 * already in the goal or is the tip the integration check ran on. testedBase is "" when that is not known.
 */
export async function recheckBeforeMerge({ repo, sha, base, testedBase = "", command, args = [] }) {
  const git = (...a) => execFileSync("git", a, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const now = git("rev-parse", `refs/heads/${base}`);
  const contained = (() => { try { git("merge-base", "--is-ancestor", now, sha); return true; } catch { return false; } })();
  if (contained || now === testedBase) return { ok: true, rechecked: false, base: now, reason: "" };
  const t = await integrationTestAtCommit({ repo, sha, base, command, args });
  return t.ok ? { ok: true, rechecked: true, base: String(t.base ?? now), reason: "" }
    : { ok: false, rechecked: true, base: now, reason: `${base} moved to ${now.slice(0, 8)} and the integration check failed on it (${t.reason})` };
}

/** Assembled integration test: run a command in the checkout. Non-zero exit or missing command is a failure. */
export async function integrationTest({ cwd, command, args = [] }) {
  if (!command) return { ok: false, reason: "no integration test command is configured" };
  // Asynchronous: this runs inside the T3 Code server, which a long test must not freeze.
  try { const { stdout } = await promisify(execFile)(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }); return { ok: true, output: stdout.slice(-2000) }; }
  catch (e) { return { ok: false, reason: `exit ${e.code ?? "?"}`, output: String(e.stdout ?? "").slice(-1000) + String(e.stderr ?? "").slice(-1000) }; }
}
