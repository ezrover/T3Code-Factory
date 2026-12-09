import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { digestAgentsRepo, harnessRoot, drift, assertProposalPath } from "../../lib/harness.mjs";

const repo = () => { const d = mkdtempSync(join(tmpdir(), "fac-h-")); mkdirSync(join(d, "skills", "a"), { recursive: true }); writeFileSync(join(d, "CLAUDE.md"), "rules"); writeFileSync(join(d, "skills", "a", "SKILL.md"), "skill"); return d; };

test("F-601 digest is deterministic, ignores mtimes, changes with content, states its coverage", () => {
  const d = repo(); const a = digestAgentsRepo(d);
  utimesSync(join(d, "CLAUDE.md"), new Date(2000, 1, 1), new Date(2000, 1, 1));
  assert.equal(digestAgentsRepo(d).digest, a.digest); assert.equal(a.fileCount, 2); assert.match(a.coverage, /plugin copies are not covered/);
  writeFileSync(join(d, "skills", "a", "SKILL.md"), "skill v2"); assert.notEqual(digestAgentsRepo(d).digest, a.digest);
  assert.equal(digestAgentsRepo(repo()).digest, a.digest, "same content in another folder gives the same digest");
});
test("F-602 drift is reported; F-604 an unset path falls back to the project copy", () => {
  const d = repo(); const base = digestAgentsRepo(d); writeFileSync(join(d, "CLAUDE.md"), "new");
  assert.equal(drift(base, digestAgentsRepo(d)).drifted, true); assert.equal(drift(base, base).drifted, false);
  assert.equal(harnessRoot({ harness: { agentsRepoPath: "" } }, "repo"), join("repo", "factory")); assert.equal(harnessRoot({ harness: { agentsRepoPath: "x" } }, "repo"), "x");
  assert.throws(() => digestAgentsRepo(""), /not set/);
});
test("F-603 proposals never go into the harness repository", () => {
  assert.throws(() => assertProposalPath("C:/agents/skills/x.md", "C:/proj/factory/g1", "C:/agents"), /harness repository/);
  assert.throws(() => assertProposalPath("C:/proj/other/x.md", "C:/proj/factory/g1", "C:/agents"), /goal folder/);
  assertProposalPath("C:/proj/factory/g1/proposal-1.json", "C:/proj/factory/g1", "C:/agents");
});
