import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assertFreshVerifier, judge, outOfScope } from "../../lib/verify.mjs";
import { collectEvidence } from "../../lib/evidence.mjs";

const C = "a".repeat(40), C2 = "b".repeat(40);
const goal = () => { const d = mkdtempSync(join(tmpdir(), "fac-v-")); const f = join(d, "x.txt"); writeFileSync(f, "log"); return { d, e: collectEvidence({ goalDir: d, files: [f], producedBy: "v" }).entries[0] }; };

test("F-401.S1 verifier thread must differ from the author and not be reused", () => {
  assertFreshVerifier({ authorThread: "A", verifierThread: "V1" });
  assert.throws(() => assertFreshVerifier({ authorThread: "A", verifierThread: "A" }), /author's thread/);
  assert.throws(() => assertFreshVerifier({ authorThread: "A", verifierThread: "V1", usedVerifierThreads: ["V1"] }), /already used/);
});
test("F-406 one signal is partial and blocks; two independent signals pass", () => {
  const { d, e } = goal();
  const one = judge({ candidateCommit: C, goalDir: d, results: [{ role: "rerun-gates", outcome: "pass", candidateCommit: C, evidence: [e] }] });
  assert.equal(one.verdict, "partial"); assert.equal(one.blocksMerge, true);
  const two = judge({ candidateCommit: C, goalDir: d, results: [{ role: "rerun-gates", outcome: "pass", candidateCommit: C, evidence: [e] }, { role: "diff-audit", outcome: "pass", candidateCommit: C, evidence: [e] }] });
  assert.equal(two.verdict, "pass"); assert.equal(two.blocksMerge, false);
  const same = judge({ candidateCommit: C, goalDir: d, results: [{ role: "rerun-gates", outcome: "pass", candidateCommit: C, evidence: [e] }, { role: "rerun-gates", outcome: "pass", candidateCommit: C, evidence: [e] }] });
  assert.equal(same.verdict, "partial");
});
test("F-405 a failed verdict blocks; a result for another commit is inconclusive; broken evidence is inconclusive", () => {
  const { d, e } = goal();
  assert.deepEqual(judge({ candidateCommit: C, goalDir: d, results: [{ role: "diff-audit", outcome: "fail", candidateCommit: C }, { role: "rerun-gates", outcome: "pass", candidateCommit: C }] }).blocksMerge, true);
  assert.equal(judge({ candidateCommit: C, goalDir: d, results: [{ role: "diff-audit", outcome: "pass", candidateCommit: C2 }] }).verdict, "inconclusive");
  writeFileSync(join(d, e.path), "changed");
  assert.match(judge({ candidateCommit: C, goalDir: d, results: [{ role: "rerun-gates", outcome: "pass", candidateCommit: C, evidence: [e] }, { role: "diff-audit", outcome: "pass", candidateCommit: C }] }).reason, /hash mismatch/);
});
test("F-209 out-of-scope and settings edits are detected", () => {
  assert.deepEqual(outOfScope(["src/a.ts", "docs/x.md", ".factory.json", "srcx/b.ts"], ["src/"]), ["docs/x.md", ".factory.json", "srcx/b.ts"]);
  assert.deepEqual(outOfScope([".\\.factory.json", "./src/a.ts"], [".factory.json", "src"]), [".factory.json"], "the settings file is outside however it is written");
});

test("finding 6: a pass signal without evidence does not count", () => {
  const { d } = goal();
  assert.equal(judge({ candidateCommit: C, goalDir: d, results: [{ role: "rerun-gates", outcome: "pass", candidateCommit: C }, { role: "diff-audit", outcome: "pass", candidateCommit: C }] }).verdict, "inconclusive");
});

test("F-213: an author's open items stop the package before any verifier is started", async () => {
  const { stopBeforeVerify } = await import("../../lib/verifyflow.mjs");
  assert.equal(stopBeforeVerify("[user]\ntask\n[assistant]\nDone.\nOpen items: none"), "");
  const stopped = stopBeforeVerify("[user]\ntask\n[assistant]\nPartly done.\nOpen items: the export button is not wired");
  assert.match(stopped, /^## author\n[\s\S]*export button is not wired/);
  assert.match(stopBeforeVerify("[assistant]\nOpen items: none", "[assistant]\nCleaned.\nDeferred: comments in b.ts"), /^## cleaner/);
});

test("F-407 correctionReports sends only non-passing reports cut cleanly on whole lines", async () => {
  const { correctionReports } = await import("../../lib/verifyflow.mjs");
  const out = correctionReports([
    { role: "rerun-gates", outcome: "pass", text: "all green\nVERDICT: pass" },
    { role: "diff-audit", outcome: "fail", text: "line 1\nline 2\nmissing edge case\nVERDICT: fail" },
  ], 35);
  assert.doesNotMatch(out, /rerun-gates/);
  assert.match(out, /^## diff-audit: fail\n\[earlier lines omitted\]\nmissing edge case\nVERDICT: fail$/);
  const allPass = correctionReports([{ role: "rerun-gates", outcome: "pass", text: "ok" }]);
  assert.match(allPass, /^## rerun-gates: pass\nok$/);
});
