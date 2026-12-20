// Branch helper (F-104, F-107, F-108). Real git, no Effect globals. The Factory never creates a worktree: it works on one branch, in place.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parseSettings } from "./settings.mjs";
import { validateRecord } from "./records.mjs";
import { outputPath } from "./files.mjs";

const realPath = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };

/** True when `p` (after resolving links in every existing ancestor) is inside `root`. */
export function insideReal(root, p) {
  const real = (x) => { let cur = resolve(x); const tail = []; while (!existsSync(cur)) { tail.unshift(cur.slice(resolve(cur, "..").length)); const up = resolve(cur, ".."); if (up === cur) break; cur = up; } return resolve(realpathSync(cur) + tail.join("")); };
  const r = real(root); return real(p).startsWith(r + sep) || real(p) === r;
}
/** Git for the Factory. Creating or changing a worktree is refused here, so no Factory code path can add one. */
export const git = (repo, ...args) => {
  if (args.includes("worktree") && args[args.indexOf("worktree") + 1] !== "list") throw new Error("the Factory never creates or changes a worktree; it works on one branch in place");
  return execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
};
const tryGit = (repo, ...args) => { try { return git(repo, ...args); } catch { return null; } };

/** The repository's default branch: origin/HEAD, else main, else master, else the current branch. */
export function defaultBranch(repo) {
  const head = tryGit(repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (head) return head.replace(/^origin\//, "");
  for (const b of ["main", "master"]) if (tryGit(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${b}`)) return b;
  const current = git(repo, "rev-parse", "--abbrev-ref", "HEAD");
  if (!current.startsWith("factory/") && current !== "HEAD") return current;
  const bases = git(repo, "for-each-ref", "--format=%(refname:strip=2)", "refs/heads").split(/\r?\n/).filter(b => b && !b.startsWith("factory/"));
  if (bases.length !== 1) throw new Error("Cannot identify a single base branch. Check the project branches.");
  return bases[0];
}

/** F-104: settings come from the default branch, so a goal branch cannot loosen its own limits. */
export function readSettingsFromDefaultBranch(repo) {
  const ref = defaultBranch(repo);
  const text = tryGit(repo, "show", `${ref}:.factory.json`);
  return parseSettings(text ?? "{}", `${ref}:.factory.json`);
}

/** Warn loudly when a working-copy .factory.json will not take effect because it is not committed on the default branch. */
export function uncommittedSettingsWarning(repo) {
  const file = join(repo, ".factory.json");
  if (!existsSync(file)) return null;
  const ref = defaultBranch(repo);
  const committed = tryGit(repo, "show", `${ref}:.factory.json`);
  if (committed === null) return `.factory.json exists in ${repo} but is not committed on ${ref}; Factory ignores uncommitted settings and uses defaults until you commit it.`;
  const disk = readFileSync(file, "utf8").replaceAll("\r\n", "\n").trim();
  if (disk !== committed.replaceAll("\r\n", "\n").trim()) return `.factory.json in ${repo} has uncommitted edits; Factory reads the version committed on ${ref}.`;
  return null;
}

const SLUG = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const goalBranch = (goal) => { if (!SLUG.test(goal)) throw new Error(`bad goal id ${JSON.stringify(goal)}`); return `factory/${goal}/main`; };

/** Replay-safe: adopt a goal branch this Factory already created (same base), else create it. Any other existing branch is refused. */
export function ensureGoalBranch(repo, goal, baseRef) {
  const name = goalBranch(goal);
  assertSingleBranch(repo, name);
  if (tryGit(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${name}`)) {
    const mb = tryGit(repo, "merge-base", baseRef, name);
    if (mb && mb === tryGit(repo, "rev-parse", baseRef)) return { branch: name, tip: git(repo, "rev-parse", name), adopted: true };
    throw new Error(`branch ${name} exists and does not descend from ${baseRef}; refusing to adopt it`);
  }
  return { ...createGoalBranch(repo, goal, baseRef), adopted: false };
}

/** F-107: create the goal branch from a base ref. Refuses an existing branch or a second Factory branch. */
export function createGoalBranch(repo, goal, baseRef) {
  const name = goalBranch(goal);
  assertSingleBranch(repo, name);
  if (tryGit(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${name}`)) throw new Error(`branch ${name} already exists`);
  git(repo, "branch", name, baseRef);
  return { branch: name, tip: git(repo, "rev-parse", name) };
}

/** Worktrees as git lists them: { path, branch }. Read-only; the Factory never adds or removes one. */
export function listWorktrees(repo, run = git) {
  const out = run(repo, "worktree", "list", "--porcelain");
  return out.split(/\r?\n\r?\n/).filter(Boolean).map((blk) => {
    const w = {};
    for (const line of blk.split(/\r?\n/)) { const [k, ...v] = line.split(" "); w[k] = v.join(" "); }
    return { path: realPath(w.worktree), branch: w.branch?.replace(/^refs\/heads\//, "") ?? null };
  });
}

/** Linked worktrees (never the main checkout, which git lists first). There must be none. */
export const factoryWorktrees = (repo, run = git) => listWorktrees(repo, run).slice(1);

/** Local `factory/*` branches: the single Factory branch lives here. */
export const factoryBranches = (repo) => git(repo, "for-each-ref", "--format=%(refname:strip=2)", "refs/heads/factory/").split(/\r?\n/).map((b) => b.trim()).filter(Boolean);

/** At most one Factory branch exists per repository. Refuse to create or adopt a second one; the owner decides what to do with the first. */
export function assertSingleBranch(repo, name) {
  if (factoryWorktrees(repo).length) throw new Error("A linked worktree exists. Resolve it before starting a goal.");
  const problem = extraBranchProblem(repo);
  if (problem) throw new Error(problem);
  const others = factoryBranches(repo).filter((b) => b !== name);
  if (others.length) throw new Error(`another Factory branch already exists (${others.join(", ")}); only one is allowed at a time. Merge it or ask the owner to remove it, then start again`);
}

/** Throw if any Factory worktree or a second Factory branch exists: a thread broke the one-branch rule. */
export function assertOneBranchState(repo, run = git) {
  const problem = extraBranchProblem(repo);
  if (problem) throw new Error(problem);
  const wts = factoryWorktrees(repo, run);
  if (wts.length) throw new Error(`a worktree exists (${wts.map((w) => w.path).join(", ")}); the Factory allows none. Nothing was changed; ask the owner to remove it`);
  const branches = factoryBranches(repo);
  if (branches.length > 1) throw new Error(`more than one Factory branch exists (${branches.join(", ")}); only one is allowed`);
}

/**
 * Why a new goal cannot take this checkout now, or "": a worktree, an existing Factory branch, or uncommitted tracked
 * changes. An automatic start asks this before it claims or starts anything.
 */
function extraBranchProblem(repo) {
  const base = defaultBranch(repo);
  const extra = git(repo, "for-each-ref", "--format=%(refname:strip=2)", "refs/heads").split(/\r?\n/).filter((b) => b && b !== base && !b.startsWith("factory/"));
  return extra.length ? `Another local branch exists (${extra.join(", ")}). Resolve it before starting a Factory branch alongside ${base}.` : "";
}

export function checkoutProblem(repo) {
  const problem = extraBranchProblem(repo);
  if (problem) return problem;
  const wts = factoryWorktrees(repo);
  if (wts.length) return `a worktree exists (${wts.map((w) => w.path).join(", ")}); the Factory allows none`;
  const branches = factoryBranches(repo);
  if (branches.length) return `a Factory branch already exists (${branches.join(", ")}); only one is allowed at a time`;
  const dirty = trackedDirty(repo);
  return dirty ? `the project checkout has uncommitted changes (${dirty.split(/\r?\n/).length} file(s)); the Factory never stashes or discards them` : "";
}

/** Uncommitted changes to tracked files. Untracked files (the goal's records) do not stop a branch switch. */
export const trackedDirty = (repo) => git(repo, "status", "--porcelain", "--untracked-files=no");
export const currentBranch = (repo) => tryGit(repo, "symbolic-ref", "--quiet", "--short", "HEAD") ?? "";

/**
 * Put the repository's own checkout on a Factory branch, optionally with its tip at `ref`. Never stashes or discards:
 * a tracked change in the checkout stops it so the owner can decide.
 */
export function enterBranch(repo, branch, ref = "") {
  if (!branch.startsWith("factory/")) throw new Error(`${branch} is not a Factory branch`);
  const dirty = trackedDirty(repo);
  if (dirty) throw new Error(`the checkout has uncommitted changes, so the Factory cannot switch to ${branch}; commit or stash them first:\n${dirty.slice(0, 300)}`);
  if (currentBranch(repo) !== branch) git(repo, "checkout", "--quiet", branch);
  if (ref && git(repo, "rev-parse", branch) !== git(repo, "rev-parse", `${ref}^{commit}`)) git(repo, "reset", "--hard", "--quiet", ref);
  return git(repo, "rev-parse", branch);
}

/** Return the checkout to the base branch when it sits on a Factory branch. False when changes stop the switch. */
export function leaveFactoryBranch(repo, base) {
  if (!currentBranch(repo).startsWith("factory/")) return true;
  if (trackedDirty(repo)) return false;
  git(repo, "checkout", "--quiet", base);
  return true;
}

/**
 * Keep the goal's records out of anything an agent stages in the shared checkout: they are untracked files in it.
 * Uses the clone's own exclude file, so no tracked file changes; saveRecords still stores them with a forced add.
 */
export function excludeGoalRecords(repo, folder, goal) {
  const file = resolve(repo, git(repo, "rev-parse", "--git-path", "info/exclude"));
  const line = `/${folder}/${goal}/`;
  const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (cur.split(/\r?\n/).includes(line)) return false;
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, `${cur}${cur === "" || cur.endsWith("\n") ? "" : "\n"}${line}\n`);
  return true;
}

/** F-108: read a goal's records, ignoring any that belong to another project. */
export function readGoalRecords(repoRoot, folder, goal, projectId) {
  const dir = resolve(repoRoot, folder, goal);
  if (!dir.startsWith(resolve(repoRoot) + sep) || !insideReal(repoRoot, dir)) throw new Error("goal folder escapes the repository");
  if (!existsSync(dir)) return [];
  const rows = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
    const rec = JSON.parse(readFileSync(join(dir, f), "utf8"));
    if (rec.record?.projectId !== undefined && rec.record.projectId !== projectId) continue;
    if (rec.installationId !== undefined && rec.installationId !== projectId) continue;
    rows.push({ file: f, type: rec.type, record: validateRecord(rec.type, rec.record) });
  }
  return rows;
}

export function writeGoalRecord(repoRoot, folder, goal, name, type, record, projectId) {
  validateRecord(type, record);
  const dir = resolve(repoRoot, folder, goal);
  if (!dir.startsWith(resolve(repoRoot) + sep) || !insideReal(repoRoot, dir)) throw new Error("goal folder escapes the repository");
  outputPath(repoRoot, folder, goal);
  const target = outputPath(dir, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(target, JSON.stringify({ type, installationId: projectId, record }, null, 2) + "\n");
}

/** Pin a commit SHA in a hidden internal ref (never shown in `git branch`) so it is never garbage-collected. */
export function pinGoalRef(repo, goal, name, ref) {
  goalBranch(goal);
  const sha = git(repo, "rev-parse", ref);
  git(repo, "update-ref", `refs/factory/${goal}/${name}`, sha);
  return sha;
}

/** Check the expected commit before switching, retrying or rolling back a package. */
export function requireGoalTip(repo, goal, expected) {
  const tip = git(repo, "rev-parse", goalBranch(goal));
  if (tip !== git(repo, "rev-parse", expected)) throw new Error("The goal branch moved unexpectedly. Inspect the checkout before resuming. No commits were discarded.");
  return tip;
}

/** Roll the goal branch back to `sha` (a failed or refused package). The discarded commits stay reachable through the pinned refs. */
export function restoreGoalBranch(repo, goal, sha) {
  return enterBranch(repo, goalBranch(goal), sha);
}

/** Retire temporary pins while preserving the audit history. */
export function removeGoalRefs(repo, goal) {
  const prefix = `refs/factory/${goalBranch(goal).split("/")[1]}/`;
  const refs = git(repo, "for-each-ref", "--format=%(refname)", prefix)
    .split(/\r?\n/)
    .map((r) => r.trim())
    .filter((r) => r && r !== `${prefix}records`);
  for (const r of refs) git(repo, "update-ref", "-d", r);
  return refs;
}

/**
 * Remove the goal's `factory/<goal>/*` branch after the goal finished. Safe delete (`-d`) unless forced; branches listed in
 * `keep` stay. If the checkout sits on a branch to delete, it first returns to `base`; when changes stop that the branch stays.
 */
export function removeGoalBranches(repo, goal, { keep = [], force = false, base = "" } = {}) {
  const prefix = `${goalBranch(goal).replace(/\/main$/, "")}/`;
  const keepSet = new Set(keep);
  const removed = [], kept = [];
  for (const branch of factoryBranches(repo).filter((b) => b.startsWith(prefix))) {
    if (keepSet.has(branch)) { kept.push(branch); continue; }
    try {
      if (currentBranch(repo) === branch && !(base && leaveFactoryBranch(repo, base))) { kept.push(branch); continue; }
      git(repo, "branch", force ? "-D" : "-d", branch);
      removed.push(branch);
    } catch { kept.push(branch); }
  }
  if (kept.length === 0) removeGoalRefs(repo, goal);
  return { removed, kept };
}
