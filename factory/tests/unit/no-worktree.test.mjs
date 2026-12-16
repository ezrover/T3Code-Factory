// The Factory never uses git worktrees and never makes a second branch. This reads the shipped code and skills so a
// reintroduced worktree call, flag or instruction fails here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return ["tests", "vendor", "node_modules", "factory-lib"].includes(n) ? [] : files(p);
  return /\.(mjs|ts|md|json)$/.test(n) ? [p] : [];
});

test("no shipped Factory source or skill creates, removes or asks for a worktree", () => {
  // The only allowed mention is the guard in lib/git.mjs and the rule in skills/FACTORY.md that forbids it.
  const call = /["'`]worktree["'`]\s*,\s*["'`](add|remove|move|prune|lock|repair)|git worktree (add|remove|move|prune)|--worktree\b|EnterWorktree|isolation\s*:\s*["']worktree/;
  const bad = files(root).filter((f) => call.test(readFileSync(f, "utf8"))).map((f) => relative(root, f));
  assert.deepEqual(bad, []);
});

test("the shared agent rules forbid worktrees and extra branches", () => {
  const rules = readFileSync(join(root, "skills", "FACTORY.md"), "utf8");
  assert.match(rules, /Never create or use a git worktree, and never create a branch/);
});

test("the single-branch settings cannot be turned back off", async () => {
  const { parseSettings } = await import("../../lib/settings.mjs");
  assert.throws(() => parseSettings('{"merge":{"singleBranch":false}}'), /single branch/);
  assert.throws(() => parseSettings('{"merge":{"removeWorktrees":false}}'), /never creates worktrees/);
});
