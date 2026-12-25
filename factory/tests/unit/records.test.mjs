import test from "node:test";
import assert from "node:assert/strict";
import { validateRecord, RecordError, RECORD_TYPES, isId } from "../../lib/records.mjs";

const C = "a".repeat(40), H = "b".repeat(64), T = "2026-12-07T10:00:00Z";
const GOOD = {
  FactoryPlan: { planId: "plan-demo", revision: "R1", projectId: "p", goal: "g", requirements: [{ id: "FR-1", kind: "functional", text: "t", criteria: ["AC-1"] }], state: "draft" },
  WorkPackage: { packageId: "pkg-1", planRevision: "R1", criterionIds: ["AC-1"], dependencies: [], fileScope: ["src/"], status: "pending" },
  Candidate: { candidateId: "cand-1", packageId: "pkg-1", baseCommit: C, candidateCommit: C, authorThread: "t1" },
  Verification: { verificationId: "ver-1", candidateId: "cand-1", criterionId: "AC-1", verifierThread: "t2", providerFamily: "codex", role: "rerun-gates", outcome: "pass", commandsRun: [], limitations: [], timestamp: T },
  EvidenceManifest: { manifestId: "evm-1", entries: [{ path: "ev/a.txt", sha256: H, kind: "log", producedBy: "ver-1", capturedAt: T }] },
  Decision: { decisionId: "dec-1", gateKind: "factory.plan", subject: "plan-demo", revision: "R1", choice: "Approve", answeredBy: "cli", answeredAt: T },
  HarnessBaseline: { baselineId: "hb-1", digests: [], capturedAt: T },
  HarnessProposal: { proposalId: "hp-1", summary: "s", status: "proposed" },
  DeliveryReport: { reportId: "rep-1", requirementTrace: [], acceptedCandidates: [], integrationResult: "ok", limitations: [], rollbackPlan: "revert", releaseDecision: "hold" },
  Requirement: { id: "FR-1", kind: "functional", text: "t", criteria: [] },
};

test("ten record types plus the requirement entry all round trip", () => {
  assert.equal(RECORD_TYPES.length, 10);
  for (const t of RECORD_TYPES) { const r = structuredClone(GOOD[t]); assert.deepEqual(validateRecord(t, JSON.parse(JSON.stringify(r))), r); }
});
test("bad ids and revisions are rejected with the field", () => {
  for (const [t, f, v] of [["FactoryPlan", "planId", "PLAN 1"], ["FactoryPlan", "revision", "R0"], ["FactoryPlan", "revision", "1"], ["WorkPackage", "packageId", "pkg_1"], ["Candidate", "candidateId", ""], ["Decision", "revision", "Rx"]]) {
    const r = structuredClone(GOOD[t]); r[f] = v;
    assert.throws(() => validateRecord(t, r), (e) => e instanceof RecordError && e.field === f, `${t}.${f}=${v}`);
  }
});
test("bad commit, hash, enum and escaping evidence path are rejected", () => {
  assert.throws(() => validateRecord("Candidate", { ...GOOD.Candidate, candidateCommit: "abc" }), /40-character/);
  assert.throws(() => validateRecord("EvidenceManifest", { ...GOOD.EvidenceManifest, entries: [{ ...GOOD.EvidenceManifest.entries[0], sha256: "x" }] }), /sha256/);
  assert.throws(() => validateRecord("EvidenceManifest", { ...GOOD.EvidenceManifest, entries: [{ ...GOOD.EvidenceManifest.entries[0], path: "../secret" }] }), /inside the Factory folder/);
  assert.throws(() => validateRecord("Verification", { ...GOOD.Verification, outcome: "maybe" }), /outcome/);
  assert.throws(() => validateRecord("Decision", { ...GOOD.Decision, gateKind: "factory.deploy" }), /gateKind/);
});
test("secret-looking values are refused, unknown type is refused", () => {
  assert.throws(() => validateRecord("Decision", { ...GOOD.Decision, choice: "ghp_" + "x".repeat(30) }), /secret/);
  validateRecord("Decision", { ...GOOD.Decision, choice: "token=[REDACTED]" });
  assert.throws(() => validateRecord("Nope", {}), /unknown record type/);
});
test("id helper", () => { assert.ok(isId("revision", "R12")); assert.ok(!isId("revision", "R")); assert.ok(isId("criterionId", "AC-1.2")); });
