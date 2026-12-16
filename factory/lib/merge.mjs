// Merge, push, draft pull request (F-705, F-703, F-704). Real git, in place on one branch; the forge is injected. Never deletes a branch or commit.
import { git, currentBranch } from "./git.mjs";

/** Files a package branch changed relative to the goal branch. */
export const changedFiles = (repo, goalBranch, pkgRef) => git(repo, "diff", "--no-renames", "--name-only", `${goalBranch}...${pkgRef}`).split(/\r?\n/).filter(Boolean);

/** F-205: true when the commit changes, adds, removes or renames the settings file relative to the base commit. */
export function changedSettings(repo, baseSha, commitSha, settingsPath = ".factory.json") {
  const entry = (ref) => { try { return git(repo, "rev-parse", `${ref}:${settingsPath}`); } catch { return ""; } };
  return entry(baseSha) !== entry(commitSha) || changedFiles(repo, baseSha, commitSha).includes(settingsPath);
}

/**
 * F-705: merge the accepted goal commit into the base branch, in the repository's own checkout (no worktree).
 * Replay-safe. It pauses (returns merged:false with the reason, which becomes the merge gate) when
 * git cannot switch or merge (for example uncommitted work in the way); the base branch and the owner's work are left as they were.
 */
export function mergeIntoBase({ repo, baseBranch, goalBranch, expectedTip }) {
  const has = (...args) => { try { git(repo, ...args); return true; } catch { return false; } };
  if (git(repo, "rev-parse", goalBranch) !== expectedTip) return { merged: false, reason: "the goal branch moved after acceptance" };
  if (has("merge-base", "--is-ancestor", expectedTip, `refs/heads/${baseBranch}`)) return { merged: true, reason: "" };
  if (has("rev-parse", "--verify", "--quiet", "MERGE_HEAD")) return { merged: false, reason: `another merge is in progress in the checkout` };
  // Uncommitted work is kept: git itself refuses a switch or merge that would overwrite it, and that refusal is the reason reported.
  const start = currentBranch(repo);
  let ok = false;
  try {
    if (start !== baseBranch) {
      try { git(repo, "checkout", "--quiet", baseBranch); }
      catch (e) { return { merged: false, reason: `git could not switch to ${baseBranch}: ${String(e.stderr || e.stdout || e.message).trim()}` }; }
    }
    try { git(repo, "-c", "user.email=factory@local", "-c", "user.name=Factory", "merge", "--no-ff", "-m", `factory: merge ${goalBranch}`, expectedTip); }
    catch (e) {
      if (has("rev-parse", "--verify", "--quiet", "MERGE_HEAD")) git(repo, "merge", "--abort");
      return { merged: false, reason: `git could not merge: ${String(e.stderr || e.stdout || e.message).trim()}` };
    }
    ok = true;
    return { merged: true, reason: "" };
  } finally { if (!ok && start && currentBranch(repo) !== start) { try { git(repo, "checkout", "--quiet", start); } catch { /* stays on the base branch */ } } }
}

/** F-703.S2: push only the goal branch, only after the push gate was approved. Returns the ref pushed. */
export function pushGoalBranch({ repo, remote, branch, pushApproved, expectedTip }) {
  if (pushApproved !== true) throw new Error("factory.push has not been approved; nothing was pushed");
  const tip = git(repo, "rev-parse", branch);
  if (!expectedTip) throw new Error("push needs the reviewed commit; nothing was pushed");
  if (tip !== expectedTip) throw new Error(`the goal branch moved after review (${expectedTip.slice(0, 8)} -> ${tip.slice(0, 8)}); nothing was pushed`);
  git(repo, "push", "--", remote, `${expectedTip}:refs/heads/${branch}`);
  return { ref: `refs/heads/${branch}`, tip: expectedTip };
}

/** F-704.S1: open a DRAFT pull request, only after push approval. The forge is injected (a real client or a recorded fake). */
export async function openDraftPullRequest({ forge, pushApproved, pushed, base, title, body, marker, repository, reserveDraft }) {
  if (pushApproved !== true || !pushed) throw new Error("a pull request opens only after factory.push is approved and the branch is pushed");
  const head = pushed.ref.replace("refs/heads/", "");
  const lookup = () => forge.findPullRequest({ head, base, tip: pushed.tip, marker, repository });
  const existing = forge.findPullRequest ? await lookup() : null;
  const intent = reserveDraft?.();
  if (existing) {
    if (existing.draft !== true) throw new Error("an open pull request for this branch already exists and is not a draft; not touching it");
    return existing;
  }
  const missing = () => new Error("No matching draft confirmed. Check the operation marker " + intent.id);
  if (intent?.replay) throw missing();
  let pr;
  try {
    pr = await forge.createPullRequest({ head, base, title, body, draft: true, ...(repository ? { repository } : {}) });
  } catch (error) {
    if (!intent) throw error;
    pr = await lookup();
    if (!pr) throw error;
    if (pr.draft !== true) throw new Error("The matching pull request is no longer a draft.");
    return pr;
  }
  if (intent) {
    pr = await lookup();
    if (!pr) throw missing();
  }
  if (pr.draft !== true) throw new Error("the forge did not create a draft pull request");
  return pr;
}

/** F-704.S2: factory.release is the owner's decision to ship. It authorizes nothing: no ready-marking, no merge. */
export function recordRelease({ choice, reason, answeredBy }) {
  return { gateKind: "factory.release", choice, reason: reason ?? "", answeredBy, actionsTaken: [], note: "The Factory never marks the pull request ready or merges it." };
}

/** Format refused packages and their reasons for gate-accept and logs. */
export function formatRefused(refused = []) {
  if (!refused.length) return "";
  return `Refused: ${refused.map((r) => `${r.id} (${r.reason})`).join("; ")}.`;
}

/** F-703.S1: the summary a factory.accept question carries. */
export function acceptSummary({ repo, baseBranch, goalBranch, evidenceCount, verdicts, refused = [] }) {
  const stat = git(repo, "diff", "--shortstat", `${baseBranch}...${goalBranch}`) || "no changes";
  const names = changedFiles(repo, baseBranch, goalBranch);
  const ref = formatRefused(refused);
  return `Diff ${baseBranch}..${goalBranch}: ${stat}. Files: ${names.slice(0, 8).join(", ")}${names.length > 8 ? `, +${names.length - 8} more` : ""}. Evidence entries: ${evidenceCount}. Verdicts: ${verdicts.map((v) => `${v.criterion}=${v.verdict}`).join(", ")}.${ref ? ` ${ref}` : ""}`;
}
