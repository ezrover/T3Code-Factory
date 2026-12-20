import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, defaultBranch, requireGoalTip } from "../../lib/git.mjs";
import { publishReviewed, reserve } from "../../lib/operations.mjs";
import { claimIssue } from "../../lib/intake.mjs";
import { settleCandidate, acceptanceDecision } from "../../lib/delivery.mjs";
import { formatRunsReport } from "../../lib/runs.mjs";
import { describeFailure, failure } from "../../lib/recovery.mjs";

const directory = join(tmpdir(), "agents", "Factory");
mkdirSync(directory, { recursive: true });
const root = mkdtempSync(join(directory, "operations-"));
test.after(() => rmSync(root, { recursive: true, force: true }));
const tmp = () => mkdtempSync(join(root, "case-"));
function fixture() {
  const repo = tmp(), bare = tmp(), branch = "factory/demo/main";
  git(repo, "init", "-q", "-b", "main");
  git(repo, "-c", "user.email=test@users.noreply.github.com", "-c", "user.name=Factory", "commit", "--allow-empty", "-qm", "base");
  git(repo, "branch", branch);
  git(bare, "init", "--bare", "-q");
  git(repo, "remote", "add", "origin", bare);
  return { repo, home: tmp(), run: "demo", branch, base: "main", tip: git(repo, "rev-parse", branch), remote: "origin", title: "test", body: "test" };
}

test("F-704 durable intents distinguish a lost push reply from a missing branch", async () => {
  const p = fixture();
  const target = git(p.repo, "remote", "get-url", "--push", "origin");
  const ref = "refs/heads/" + p.branch;
  reserve(p.home, p.run, "push", [target, ref, p.base, p.tip]);
  await assert.rejects(publishReviewed(p), /No further push/);
  assert.equal(git(p.repo, "ls-remote", "origin", ref), "");
  git(p.repo, "push", "origin", p.tip + ":" + ref);
  assert.equal((await publishReviewed(p)).ref, ref);
  await assert.rejects(publishReviewed({ ...p, base: "other" }), /target changed/);
});

test("F-704 a draft with an uncertain outcome is never created twice", async () => {
  const p = fixture();
  let attempts = 0, body, visible = false;
  p.forge = {
    findPullRequest: async ({ marker }) => visible && body.includes(marker) ? { draft: true, url: "confirmed" } : null,
    createPullRequest: async (request) => { attempts++; body = request.body; throw new Error("lost response"); },
  };
  await assert.rejects(publishReviewed(p), /lost response/);
  await assert.rejects(publishReviewed(p), /No matching draft/);
  visible = true;
  assert.equal((await publishReviewed(p)).pr, "confirmed");
  assert.equal(attempts, 1);
});

test("F-811 interrupted claims reconcile the trusted comment and label independently", async () => {
  const cfg = { name: "demo", repo: "example/demo", instructors: ["bot"], claimants: [], label: "ready" };
  for (const interrupted of ["comment", "edit", "confirmed"]) {
    let labels = ["ready"], comments = [], posts = 0, edits = 0;
    const gh = async (args) => {
      if (args[1] === "user") return '{"login":"bot"}';
      if (args[1] === "--paginate") return JSON.stringify([comments]);
      if (args[0] === "api") return JSON.stringify({ state: "open", labels: labels.map((name) => ({ name })) });
      if (args[1] === "comment") {
        posts++;
        if (interrupted !== "comment") comments.push({ user: { login: "bot" }, body: args.at(-1) });
      } else {
        edits++;
        if (interrupted === "confirmed") labels = ["factory:claimed"];
      }
      throw new Error("disconnected");
    };
    const journal = { home: tmp(), run: "r" };
    const attempt = () => claimIssue({ journal, cfg, gh, issue: 7, goalId: "g", claimant: "owner" });
    for (let n = 0; n < 2; n++) {
      if (interrupted === "confirmed") assert.equal((await attempt()).won, true);
      else await assert.rejects(attempt(), /disconnected|unconfirmed/);
    }
    assert.equal(posts, 1);
    assert.equal(edits, interrupted === "comment" ? 0 : 1);
  }
});

test("F-705 settlement preserves unexpected branch changes and acceptance blocks missing verdicts", () => {
  const facts = { candidate: "a", tip: "a", outside: [], evidence: "", settingsChanged: false };
  assert.equal(settleCandidate(facts).status, "verified");
  const moved = settleCandidate({ ...facts, tip: "b" });
  assert.equal(moved.status, "incomplete");
  assert.match(moved.reason, /branch moved/);
  assert.equal(moved.rollback, false);
  for (const refusal of [{ outside: ["elsewhere"] }, { settingsChanged: true }, { evidence: "missing" }]) {
    assert.equal(settleCandidate({ ...facts, ...refusal }).status, "incomplete");
  }
  const decision = acceptanceDecision({ candidates: [{verified:true}], packageCount: 1, criteriaCount: 2,
    verdicts: [{criterion:"AC-1", verdict:"pass"}], mergedIds:["pkg-a"], integration:"passed" }, true);
  assert.equal(decision.publish, false);
  assert.equal(decision.merge, false);
});

test("F-304 recovery retains every stopped run and shows the last confirmed step without credentials", () => {
  const runs = Array.from({length:17}, (_, i) => ({ runId: "demo" + i, workflow: "factory", status: "stopped", detail: "draft failed",
    steps: [{name:"verified",status:"completed"},{name:"onEnd",status:"completed"}] }));
  const report = formatRunsReport({ runs, nowIso: "today" });
  assert.match(report, /Stopped \(17\)/);
  assert.match(report, /Last confirmed action: verified.*Check GitHub/);
  for (const operation of ["server", "notification", "draft"]) {
    const record = failure({ step:"check", operation, message:"Bearer " + "synthetic-example" });
    assert.doesNotMatch(describeFailure(record), /synthetic-example/);
    assert.equal(record.retrySafe, operation === "server");
    assert.match(record.next, { server: /server/, notification: /Needs you/, draft: /operation marker/ }[operation]);
  }
});

test("F-704 a ref ending with the approved name cannot stand in for it", async () => {
  const p = fixture();
  const ref = "refs/heads/" + p.branch;
  git(p.repo, "push", "origin", p.tip + ":refs/heads/archive/" + ref);
  await publishReviewed(p);
  const target = git(p.repo, "remote", "get-url", "--push", "origin");
  assert.equal(git(target, "rev-parse", "--verify", ref), p.tip);
});

test("F-704 failed draft lookup can retry, interrupted draft write cannot", async () => {
  const p = fixture();
  let reads = 0, writes = 0;
  p.forge = {
    findPullRequest: async () => { if (++reads === 1) throw new Error("offline"); return null; },
    createPullRequest: async () => { writes++; throw new Error("disconnected"); }
  };
  await assert.rejects(publishReviewed(p), /offline/);
  await assert.rejects(publishReviewed(p), /disconnected/);
  await assert.rejects(publishReviewed(p), /No matching draft/);
  assert.equal(writes, 1);
});

test("F-104 F-705 the branch between packages cannot redefine the base or absorb unreviewed work", () => {
  const p = fixture();
  git(p.repo, "branch", "-m", "main", "trunk");
  git(p.repo, "checkout", "-q", p.branch);
  assert.equal(defaultBranch(p.repo), "trunk");
  git(p.repo, "-c", "user.email=test@users.noreply.github.com", "-c", "user.name=Factory", "commit", "--allow-empty", "-qm", "unexpected");
  const before = git(p.repo, "rev-parse", "HEAD");
  assert.throws(() => requireGoalTip(p.repo, "demo", p.tip), /moved unexpectedly/);
  assert.equal(git(p.repo, "rev-parse", "HEAD"), before);
});

test("F-811 reapplying a ready label invalidates a stale issue pick", async () => {
  const cfg = { name: "demo", repo: "example/demo", instructors: ["bot"], claimants: [], label: "ready" };
  const gh = async args => {
    if (args[1] === "user") return '{"login":"bot"}';
    if (args[1] === "--paginate") return "[[]]";
    assert.equal(args[1], "graphql");
    const label = { __typename: "LabeledEvent", label: {name:"ready"}, actor:{login:"bot"}, createdAt:"2026-01-03T00:00:00Z" };
    return JSON.stringify({data:{repository:{issues:{nodes:[{number:7,timelineItems:{nodes:[label]}}]}}}});
  };
  await assert.rejects(claimIssue({ journal:{home:tmp(),run:"r"}, cfg, gh, issue:7, goalId:"g", claimant:"owner", since:"2026-01-02T00:00:00Z" }), /approval changed/);
});
