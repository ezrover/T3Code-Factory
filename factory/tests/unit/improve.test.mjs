import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { improveFactory, roomyReviewer, reviewerChain, reviewerFor, reviewerThreadFailed, reviewPrompt } from "../../lib/improve.mjs";
import { agentChoice, parseSettings } from "../../lib/settings.mjs";

const g = (cwd, ...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" }).trim();

function setup({ reply, change = true, testsPass = true }) {
  const repo = mkdtempSync(join(tmpdir(), "fac-i-"));
  g(repo, "init", "-q", "-b", "main"); mkdirSync(join(repo, "factory")); writeFileSync(join(repo, "factory", "factory.ts"), "1");
  g(repo, "add", "."); g(repo, "commit", "-qm", "i");
  const started = [], installed = [];
  const project = async (args) => (args[1] === "list" ? JSON.stringify([
    { threadId: "old", title: "A [factory:g:pkg-1:1]", createdAt: new Date(0).toISOString(), status: "completed" },
    { threadId: "now", title: "B [factory:g:pkg-1:2]", createdAt: new Date(2000).toISOString(), status: "completed" }]) : `log of ${args[2]}`);
  const factory = async (args) => {
    if (args[1] === "start") {
      started.push(args);
      assert.ok(!args.includes("--worktree") && !args.includes("--branch"), "the reviewer gets no worktree and no branch of its own");
      assert.equal(g(repo, "rev-parse", "--abbrev-ref", "HEAD"), `factory/improve/g-1000`, "the reviewer runs in the checkout, on the one improvement branch");
      if (change) { writeFileSync(join(repo, "fix.txt"), "x"); g(repo, "add", "fix.txt"); g(repo, "commit", "-qm", "fix"); }
    }
    if (args[1] === "list") return JSON.stringify(started.map((a) => ({ threadId: "r", title: a[a.indexOf("--title") + 1], runtimeMode: "auto", status: "completed" })));
    return `[user]
Findings: none
Open items: none
[assistant]
${reply}`;
  };
  const run = () => improveFactory({ repo, project, factory, goal: "g", outcome: "accepted", since: 1000, attempt: 1, reviewer: reviewerFor(parseSettings("{}").improvement.reviewers, { provider: "claudeAgent", model: "m" }), approvedMode: "auto", settleMs: 0,
    test: () => ({ ok: testsPass, reason: "exit 1" }), install: () => installed.push(1) });
  return { repo, run, started, installed };
}
const fixed = "Fixed the slow step.\nOpen items: none";

test("F-902 a second model fixes the findings, the tests pass, and the fix is merged and installed", async () => {
  const s = setup({ reply: fixed });
  assert.equal((await s.run()).status, "improved");
  assert.equal(g(s.repo, "show", "main:fix.txt"), "x");
  assert.equal(s.installed.length, 1);
  assert.equal(g(s.repo, "rev-parse", "--abbrev-ref", "HEAD"), "main");
  assert.equal(g(s.repo, "branch", "--list", "factory/*"), "", "the improvement branch is gone once merged");
  const args = s.started[0];
  assert.equal(args[args.indexOf("--provider") + 1], "codex");
  assert.equal(args[args.indexOf("--option") + 1], "reasoningEffort=medium");
});

test("F-902 the review request states its defensive scope", () => {
  assert.match(reviewPrompt({ goal: "g", outcome: "o", logFile: "l", failure: "" }), /defensive, non-offensive maintenance only/);
});

test("F-902 failing tests or unfixed findings leave the Factory unchanged", async () => {
  for (const opts of [{ reply: fixed, testsPass: false }, { reply: "Open items: the slow step" }, { reply: fixed, change: false }]) {
    const s = setup(opts);
    const before = g(s.repo, "rev-parse", "main");
    assert.equal((await s.run()).status, "failed");
    assert.equal(g(s.repo, "rev-parse", "main"), before);
    assert.equal(s.installed.length, 0);
    assert.equal(g(s.repo, "rev-parse", "--abbrev-ref", "HEAD"), "main", "a failed review does not leave the checkout on its branch");
    // The reviewer's unmerged commit stays for the owner; a branch with nothing on it is removed.
    assert.equal(g(s.repo, "branch", "--list", "factory/*") !== "", opts.change !== false);
  }
});

test("F-902 a run with nothing to fix changes nothing", async () => {
  assert.equal((await setup({ reply: "Findings: none\nOpen items: none", change: false }).run()).status, "clean");
});

test("F-903 .factory.json chooses model and effort; what it leaves empty comes from the starting thread", () => {
  const started = { provider: "claudeAgent", model: "claude-sonnet-5-6", modelOptions: ["effort=low"] };
  assert.deepEqual(agentChoice(parseSettings("{}").agents, started), started);
  const s = parseSettings('{"agents":{"model":"claude-opus-5-6","options":["effort=high"]},"improvement":{"reviewers":{"claudeAgent":{"provider":"codex","model":"x","options":["reasoningEffort=low"]}}}}');
  assert.deepEqual(agentChoice(s.agents, started), { provider: "claudeAgent", model: "claude-opus-5-6", modelOptions: ["effort=high"] });
  assert.deepEqual(reviewerFor(s.improvement.reviewers, started), { provider: "codex", model: "x", modelOptions: ["reasoningEffort=low"] });
  assert.throws(() => parseSettings('{"agents":{"options":"high"}}'), /agents.options/);
});

test("F-902 reviewerChain orders fallback reviewers and reviewerThreadFailed detects dead reviewer threads", () => {
  const author = { provider: "antigravity", model: "gemini-4-neon", modelOptions: ["thought_level=high"] };
  const chain = reviewerChain(parseSettings("{}").improvement.reviewers, author);
  assert.equal(chain[0].provider, "codex");
  assert.equal(chain.at(-1).provider, "antigravity");
  assert.equal(chain.at(-1).model, "gemini-4-neon");
  assert.equal(new Set(chain.map((r) => `${r.provider}/${r.model}`)).size, chain.length);
  assert.equal(reviewerChain({ x: { provider: "p", model: "m", options: [] } }, { provider: "p", model: "m" }).length, 1);
  assert.ok(reviewerThreadFailed("thread t ended as failed; its work is not taken"));
  assert.ok(reviewerThreadFailed("thread t ended as failed; its work is not taken (codex/m; usage limit)"));
  assert.ok(!reviewerThreadFailed("the reviewer left findings unfixed"));
  assert.ok(!reviewerThreadFailed("the unit tests failed on abc: job ended as failed; its work is not taken"));
});

test("F-902 a reviewer thread that dies leaves the checkout on the base branch with no empty branch behind", async () => {
  const s = setup({ reply: fixed, change: false });
  const dead = async (args) => (args[1] === "list" ? JSON.stringify([{ threadId: "r", title: "Improve Factory after g [factory:g:improve:1000-1]", runtimeMode: "auto", status: "failed" }]) : "");
  await assert.rejects(improveFactory({ repo: s.repo, project: async (a) => (a[1] === "list" ? JSON.stringify([{ threadId: "now", title: "B [factory:g:pkg-1:2]", createdAt: new Date(2000).toISOString(), status: "completed" }]) : "log"), factory: dead, goal: "g", outcome: "accepted", since: 1000, attempt: 1, reviewer: { provider: "codex", model: "m", modelOptions: [] }, approvedMode: "auto", settleMs: 0 }), /ended as failed/);
  assert.equal(g(s.repo, "rev-parse", "--abbrev-ref", "HEAD"), "main");
  assert.equal(g(s.repo, "branch", "--list", "factory/*"), "");
});

test("F-902 a dead reviewer whose own error says 'ambiguous' still leaves the checkout on the base branch", async () => {
  const s = setup({ reply: fixed, change: false });
  const dead = async (args) => (args[1] === "list" ? JSON.stringify([{ threadId: "r", title: "Improve [factory:g:improve:1000-1]", runtimeMode: "auto", status: "failed" }]) : JSON.stringify({ error: "ambiguous model name" }));
  await assert.rejects(improveFactory({ repo: s.repo, project: async (a) => (a[1] === "list" ? JSON.stringify([{ threadId: "now", title: "B [factory:g:pkg-1:2]", createdAt: new Date(2000).toISOString(), status: "completed" }]) : "log"), factory: dead, goal: "g", outcome: "accepted", since: 1000, attempt: 1, reviewer: { provider: "codex", model: "m", modelOptions: [] }, approvedMode: "auto", settleMs: 0 }), /ambiguous model name/);
  assert.equal(g(s.repo, "rev-parse", "--abbrev-ref", "HEAD"), "main");
});

test("F-809 a reviewer whose provider is short of usage is passed over for the next in the chain", () => {
  const chain = [{ provider: "codex" }, { provider: "claudeAgent" }, { provider: "antigravity" }];
  assert.equal(roomyReviewer(chain, 0, (p) => p !== "codex"), 1);
  assert.equal(roomyReviewer(chain, 0, () => true), 0);
  assert.equal(roomyReviewer(chain, 1, (p) => p === "codex"), 1, "an earlier reviewer is not gone back to; with none roomy the next in line runs");
});
