import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { outputPath } from "./files.mjs";
import { git } from "./git.mjs";
import { pushGoalBranch, openDraftPullRequest } from "./merge.mjs";
import { failure, describeFailure } from "./recovery.mjs";

const digest = (data) => createHash("sha256").update(JSON.stringify(data)).digest("hex");

const operationId = (run, operation, identity) => digest([digest([run, operation]), identity]);

// One immutable intent per run and operation. A crash after creation requires reconciliation.
export function reserve(home, run, operation, identity) {
  const key = digest([run, operation]);
  const id = operationId(run, operation, identity);
  const path = outputPath(home, "factory-operations", key + ".json");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(path, JSON.stringify({ operation, id }), { flag: "wx", mode: 0o600, flush: true });
    return { id, replay: false };
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (JSON.parse(readFileSync(path, "utf8")).id !== id) throw new Error("Operation target changed. Check the original destination before continuing.");
    return { id, replay: true };
  }
}

export async function publishReviewed({ home, run, repo, remote, branch, base, tip, forge, title, body, note = () => {} }) {
  const ref = "refs/heads/" + branch;
  let operation = "push", last = "Push approved";
  try {
    const target = git(repo, "remote", "get-url", "--push", "--all", remote);
    if (!target || /[\r\n]/.test(target)) throw new Error("Expected one push destination.");
    const identity = [target, ref, base, tip];
    const lookup = () => git(repo, "ls-remote", "--refs", "--", target, ref)
      .split(/\r?\n/).map(row => row.split("\t")).find(([, name]) => name === ref)?.[0];
    if (git(repo, "rev-parse", ref) !== tip) throw new Error("The reviewed branch moved.");
    const before = lookup();
    const push = reserve(home, run, operation, identity);
    if (before !== tip) {
      if (push.replay || before) throw new Error("Cannot confirm the approved remote branch. No further push attempted.");
      try { pushGoalBranch({ repo, remote: target, branch, pushApproved: true, expectedTip: tip }); }
      catch (error) { if (lookup() !== tip) throw error; }
      if (lookup() !== tip) throw new Error("Push could not be confirmed.");
    }
    last = "Remote branch confirmed at " + tip;
    note("push", push.id, last);
    if (!forge) return { ref, pr: "no forge configured; branch pushed only" };
    operation = "draft";
    const draftId = operationId(run, operation, identity);
    const marker = "<!-- factory-operation:" + draftId + " -->";
    const repository = target.replace(/^ssh:\/\/git@/, "").replace(/^https?:\/\/[^/@]+@/, "").replace(/^git@([^:]+):/, "$1/").replace(/^https?:\/\//, "").replace(/\.git$/, "");
    const confirmed = await openDraftPullRequest({
      forge, pushApproved: true, pushed: { ref, tip }, base, title,
      body: body + "\n\n" + marker, marker, repository,
      reserveDraft: () => reserve(home, run, operation, identity),
    });
    note("draft", draftId, "Draft confirmed");
    return { ref, pr: confirmed.url };
  } catch (error) {
    const record = failure({ step: "push-and-draft-pr", operation, last, message: error.cmd ? "Git could not verify the destination. Check remote access and the approved commit." : error.message });
    note(operation + "-failure", run, JSON.stringify(record));
    throw new Error(describeFailure(record));
  }
}
