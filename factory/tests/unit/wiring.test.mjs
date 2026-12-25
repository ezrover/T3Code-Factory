import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hostWarnings } from "../../lib/schedule.mjs";
import { assertSingleBranch, git } from "../../lib/git.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "fac-w-"));

test("F-805b, F-806: the plan gate warns about sleep, and about usage limits unless recovery is on", () => {
  const file = join(tmp(), "settings.json");
  writeFileSync(file, '{"autoResumeLimitedThreads": true}');
  assert.match(hostWarnings(file), /awake/);
  assert.doesNotMatch(hostWarnings(file), /Quota recovery is off/);
  writeFileSync(file, "{}");
  assert.match(hostWarnings(file), /Quota recovery is off/);
});

test("F-107: the Factory refuses to create or change a worktree, and reports any that a thread left", () => {
  const repo = tmp();
  const g = (cwd, ...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" }).trim();
  g(repo, "init", "-q", "-b", "main"); writeFileSync(join(repo, "a"), "1"); g(repo, "add", "."); g(repo, "commit", "-qm", "i");
  assert.throws(() => git(repo, "worktree", "add", join(tmp(), "w"), "-b", "factory/g/pkg-1"), /never creates or changes a worktree/);
  assert.throws(() => git(repo, "worktree", "remove", "--force", join(tmp(), "w")), /never creates or changes a worktree/);
  assert.equal(git(repo, "branch", "--list", "factory/*"), "", "the refused call made no branch");
  assertSingleBranch(repo, "");
  // Recorded porcelain format including a detached checkout without a Factory name.
  const listing = (cwd, ...args) => {
    assert.deepEqual(args, ["worktree", "list", "--porcelain"]);
    return `worktree ${cwd}\nbranch refs/heads/main\n\nworktree /example/other\ndetached\n`;
  };
  assert.throws(() => assertSingleBranch(repo, "", listing), /a worktree exists/);
});

test("F-603, F-605: the proposal command writes in the goal folder and refuses the harness repository", () => {
  const dir = tmp(), cases = join(dir, "p.mjs");
  writeFileSync(cases, 'export const cases = [{ name: "c", run: (v) => (v === "new" ? "pass" : "fail") }]; export const compatible = { ok: true }; export const loads = { ok: true };');
  const cli = fileURLToPath(new URL("../../evaluate-proposal.mjs", import.meta.url));
  const run = (goal, agents) => spawnSync(process.execPath, [cli, cases, "--goal-dir", goal, "--agents", agents], { encoding: "utf8" });
  const goal = join(dir, "goal");
  assert.equal(run(goal, join(dir, "agents")).status, 0);
  assert.ok(existsSync(join(goal, "proposals", "p.json")));
  assert.notEqual(run(join(dir, "agents", "x"), join(dir, "agents")).status, 0);
  assert.ok(!existsSync(join(dir, "agents")));
});

test("a finished goal's cleanup never force-deletes its branch, so unmerged work survives a rejected or withdrawn goal", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(fileURLToPath(new URL("../../factory.ts", import.meta.url)), "utf8");
  const calls = src.match(/removeGoalBranches\([^)]*\)/g) ?? [];
  assert.ok(calls.length >= 1, "factory.ts removes finished goal branches");
  for (const c of calls) assert.doesNotMatch(c, /force:\s*true/, c);
});
