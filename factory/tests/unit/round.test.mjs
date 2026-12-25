// One package round on a real repository with a stand-in `t3` CLI: what is launched, kept, refused and undone.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureGoalBranch, pinGoalRef } from "../../lib/git.mjs";
import { goalRounds } from "../../lib/round.mjs";

const skillsDir = fileURLToPath(new URL("../../skills", import.meta.url));

/** `act` maps the kind of agent (author, clean, or a verifier's role) to what it does in the checkout; it returns the reply. */
function fixture(act, { pkg = {}, quality = {} } = {}) {
  const repo = mkdtempSync(join(tmpdir(), "fac-round-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" }).trim();
  const commit = (file, text = "1") => { writeFileSync(join(repo, file), text); g("add", file); g("commit", "-qm", file); };
  g("init", "-q", "-b", "main"); commit("a.txt");
  const start = ensureGoalBranch(repo, "g1", "main").tip;
  pinGoalRef(repo, "g1", "tip", start);
  const threads = [];
  const runCli = async (args) => {
    if (args[1] === "list") return JSON.stringify(threads);
    if (args[1] === "show") return threads.find((t) => t.threadId === args[2]).shown;
    const title = args[args.indexOf("--title") + 1];
    const kind = /:pkg-1-ver-([a-z-]+):/.exec(title)?.[1] ?? (title.includes(":pkg-1-clean:") ? "clean" : "author");
    const reply = (act[kind] ?? (() => "Checked.\nVERDICT: pass"))({ repo, g, commit });
    threads.push({ threadId: `t-${kind}`, title, status: "completed", runtimeMode: "auto", message: args[3], shown: `[user]\n${args[3]}\n[assistant]\n${reply}` });
    return "";
  };
  const agent = { provider: "p", model: "m", modelOptions: [] };
  const rounds = goalRounds({
    goal: { projectPath: repo, projectId: "P", goalId: "g1", goal: "Add b", criteria: ["b exists"] },
    plan: { folder: "factory", mode: "auto", lanes: 2, maxFileMB: 25, maxGoalMB: 250 },
    cfg: { quality: { adversary: false, ...quality } }, author: agent, verifier: { ...agent, provider: "other" }, runCli, skillsDir, settleMs: 0,
  });
  const round = rounds({ id: "pkg-1", title: "Add b", message: "write b", fileScope: ["b.txt"], ...pkg }, { round: 1, cycle: 1, start, criterion: "AC-1" });
  const record = (file) => JSON.parse(readFileSync(join(repo, "factory", "g1", file), "utf8")).record;
  return { repo, g, start, round, threads, record, launched: () => threads.map((t) => t.threadId), tip: () => g("rev-parse", "factory/g1/main") };
}
const run = async (f) => { const written = await f.round.write(f.start, {}); return { written, checked: await f.round.verify(written, { commit: written.commit, threadId: "" }) }; };

test("a round that every signal passes becomes the goal's tip, with its records", async () => {
  const f = fixture({ author: ({ commit }) => { commit("b.txt"); return "Done.\nOpen items: none"; } });
  const { written, checked } = await run(f);
  assert.equal(checked.verdict, "pass"); assert.equal(checked.entries, 2);
  assert.equal(f.round.settle(written, written), "");
  assert.equal(f.g("rev-parse", "refs/factory/g1/tip"), written.commit);
  assert.equal(f.record("pkg-1-r1.json").status, "verified");
  assert.equal(f.record("pkg-1-r1-candidate.json").candidateCommit, written.commit);
  assert.equal(f.record("pkg-1-r1-verification-rerun-gates.json").outcome, "pass");
  assert.equal(f.g("rev-parse", "main"), f.start, "the base branch is untouched");
});

test("F-209 verified work outside its scope is refused and undone", async () => {
  const f = fixture({ author: ({ commit }) => { commit("b.txt"); commit("other.txt"); return "Done."; } });
  const { written } = await run(f);
  assert.match(f.round.settle(written, written), /out of scope: other\.txt/);
  assert.equal(f.tip(), f.start);
  assert.equal(f.record("pkg-1-r1.json").status, "incomplete");
});

test("F-213 an author who lists open items costs no verifier, and no cleaner", async () => {
  const f = fixture({ author: ({ commit }) => { commit("b.txt"); return "Open items: the tests"; } });
  const { written, checked } = await run(f);
  assert.equal(checked.verdict, "fail"); assert.match(checked.reason, /the author reported deferred/); assert.match(checked.reports, /the tests/);
  assert.deepEqual(await f.round.clean(written), { threadId: "", commit: written.commit });
  assert.deepEqual(f.launched(), ["t-author"]);
});

test("F-407 a pass without the author's baseline for the checks is a fail", async () => {
  const author = (reply) => ({ author: ({ commit }) => { commit("b.txt"); return reply; } });
  const silent = await run(fixture(author("Done."), { pkg: { checks: ["npm test"] } }));
  assert.equal(silent.checked.verdict, "fail"); assert.match(silent.checked.reason, /no baseline/);
  const told = await run(fixture(author("Baseline: 3 pass.\nDone."), { pkg: { checks: ["npm test"] } }));
  assert.equal(told.checked.verdict, "pass");
});

test("F-705 a verifier that commits, or a thread that opens a second branch, stops the round and loses nothing", async () => {
  const meddler = fixture({ author: ({ commit }) => { commit("b.txt"); return "Done."; }, "live-surface": ({ commit }) => { commit("b.txt", "2"); return "VERDICT: pass"; } });
  await assert.rejects(run(meddler), /checkout changed during read-only verification/);
  assert.equal(meddler.g("show", "factory/g1/main:b.txt"), "2", "the unexpected commit is kept for the owner");
  const brancher = fixture({ author: ({ g }) => { g("branch", "side"); return "Done."; } });
  await assert.rejects(run(brancher), /Another local branch exists \(side\)/);
  const late = fixture({ author: ({ commit }) => { commit("b.txt"); return "Done."; }, "live-surface": ({ g }) => { g("branch", "side"); return "VERDICT: pass"; } });
  await assert.rejects(run(late), /Another local branch exists \(side\)/);
  const untidy = fixture({ author: ({ repo }) => { writeFileSync(join(repo, "a.txt"), "edited"); return "Done."; } });
  await assert.rejects(run(untidy), /left uncommitted changes/);
  assert.equal(readFileSync(join(untidy.repo, "a.txt"), "utf8"), "edited");
});

test("a cleaner builds on the author's commit; one that drops it is stopped", async () => {
  const author = ({ commit }) => { commit("b.txt"); return "Done."; };
  const good = fixture({ author, clean: ({ commit }) => { commit("b.txt", "tidy"); return "Done."; } });
  const written = await good.round.write(good.start, {});
  const cleaned = await good.round.clean(written);
  assert.equal(cleaned.threadId, "t-clean"); assert.equal(cleaned.commit, good.tip()); assert.notEqual(cleaned.commit, written.commit);
  const bad = fixture({ author, clean: ({ g }) => { g("reset", "--hard", "-q", "main"); return "Done."; } });
  await assert.rejects(bad.round.clean(await bad.round.write(bad.start, {})), /dropped the author's commit/);
});

test("retrying a cleaner whose launch reply was lost adopts it and its commit", async () => {
  const f = fixture({ author: ({ commit }) => { commit("b.txt"); return "Done."; }, clean: ({ commit }) => { commit("b.txt", "tidy"); return "Done."; } });
  const written = await f.round.write(f.start, {});
  const first = await f.round.clean(written);
  assert.deepEqual(await f.round.clean(written), first);
  assert.deepEqual(f.launched(), ["t-author", "t-clean"], "no second cleaner");
});

test("a cleaner is not started on a branch that moved after its author finished", async () => {
  const f = fixture({ author: ({ commit }) => { commit("b.txt"); return "Done."; } });
  const written = await f.round.write(f.start, {});
  writeFileSync(join(f.repo, "b.txt"), "owner"); f.g("commit", "-qam", "owner");
  await assert.rejects(f.round.clean(written), /moved unexpectedly/);
  assert.deepEqual(f.launched(), ["t-author"]);
});
