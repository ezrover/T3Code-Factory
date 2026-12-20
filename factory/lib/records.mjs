// Record types, IDs and validators (F-105, F-109). Plain Node, no Effect globals.
import { redact } from "./evidence.mjs";
export class RecordError extends Error {
  constructor(type, field, reason) { super(`${type}.${field}: ${reason}`); this.type = type; this.field = field; this.reason = reason; }
}

const ID_PATTERNS = {
  planId: /^plan-[a-z0-9][a-z0-9-]{0,62}$/,
  packageId: /^pkg-[a-z0-9][a-z0-9-]{0,30}$/,
  candidateId: /^cand-[a-z0-9][a-z0-9-]{0,62}$/,
  verificationId: /^ver-[a-z0-9][a-z0-9-]{0,62}$/,
  decisionId: /^dec-[a-z0-9][a-z0-9-]{0,40}$/,
  manifestId: /^evm-[a-z0-9][a-z0-9-]{0,62}$/,
  proposalId: /^hp-[a-z0-9][a-z0-9-]{0,40}$/,
  baselineId: /^hb-[a-z0-9][a-z0-9-]{0,40}$/,
  reportId: /^rep-[a-z0-9][a-z0-9-]{0,40}$/,
  requirementId: /^(FR|NFR)-\d{1,3}$/,
  criterionId: /^AC-\d{1,3}(\.\d{1,3})?$/,
  revision: /^R[1-9]\d{0,2}$/,
};
export const isId = (kind, v) => typeof v === "string" && ID_PATTERNS[kind]?.test(v) === true;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (t, o, f) => { if (typeof o[f] !== "string" || o[f].trim() === "") throw new RecordError(t, f, "must be non-empty text"); };
const id = (t, o, f, kind) => { if (!isId(kind, o[f])) throw new RecordError(t, f, `bad ${kind} ${JSON.stringify(o[f])}`); };
const arr = (t, o, f) => { if (!Array.isArray(o[f])) throw new RecordError(t, f, "must be a list"); };
const oneOf = (t, o, f, vals) => { if (!vals.includes(o[f])) throw new RecordError(t, f, `must be one of ${vals.join(", ")}`); };
const time = (t, o, f) => { if (typeof o[f] !== "string" || Number.isNaN(Date.parse(o[f]))) throw new RecordError(t, f, "must be an ISO time"); };
const sha = (t, v, f) => { if (typeof v !== "string" || !/^[0-9a-f]{40}$/.test(v)) throw new RecordError(t, f, "must be a 40-character commit"); };
const hash256 = (t, v, f) => { if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) throw new RecordError(t, f, "must be a sha256"); };

/** Records never hold secret values: refuse values that look like a key or token. */
function hasSecret(value) {
  return redact(value).text !== value;
}
function noSecrets(type, value, path = "") {
  if (typeof value === "string") { if (hasSecret(value)) throw new RecordError(type, path || "(value)", "looks like a secret; records never hold secrets"); }
  else if (Array.isArray(value)) value.forEach((v, i) => noSecrets(type, v, `${path}[${i}]`));
  else if (isObj(value)) for (const [k, v] of Object.entries(value)) noSecrets(type, v, path ? `${path}.${k}` : k);
}

const STATES = ["draft", "plan-approved", "candidate-submitted", "evidence-sufficient", "owner-accepted", "superseded"];

const SCHEMAS = {
  FactoryPlan(o) {
    id("FactoryPlan", o, "planId", "planId"); id("FactoryPlan", o, "revision", "revision");
    str("FactoryPlan", o, "projectId"); str("FactoryPlan", o, "goal"); arr("FactoryPlan", o, "requirements");
    for (const r of o.requirements) {
      if (!isObj(r)) throw new RecordError("FactoryPlan", "requirements", "entries must be objects");
      id("FactoryPlan.requirement", r, "id", "requirementId"); oneOf("FactoryPlan.requirement", r, "kind", ["functional", "nonFunctional"]);
      str("FactoryPlan.requirement", r, "text"); arr("FactoryPlan.requirement", r, "criteria");
      for (const c of r.criteria) if (!isId("criterionId", c)) throw new RecordError("FactoryPlan.requirement", "criteria", `bad criterion ${JSON.stringify(c)}`);
    }
    oneOf("FactoryPlan", o, "state", STATES);
    if (o.approvedMode !== undefined) oneOf("FactoryPlan", o, "approvedMode", ["approval-required", "auto-accept-edits", "auto", "full-access"]);
  },
  WorkPackage(o) {
    id("WorkPackage", o, "packageId", "packageId"); id("WorkPackage", o, "planRevision", "revision");
    arr("WorkPackage", o, "criterionIds"); arr("WorkPackage", o, "dependencies"); arr("WorkPackage", o, "fileScope");
    for (const c of o.criterionIds) if (!isId("criterionId", c)) throw new RecordError("WorkPackage", "criterionIds", `bad criterion ${JSON.stringify(c)}`);
    for (const d of o.dependencies) if (!isId("packageId", d)) throw new RecordError("WorkPackage", "dependencies", `bad package id ${JSON.stringify(d)}`);
    oneOf("WorkPackage", o, "status", ["pending", "running", "candidate", "verified", "incomplete", "stopped", "done"]);
  },
  Candidate(o) {
    id("Candidate", o, "candidateId", "candidateId"); id("Candidate", o, "packageId", "packageId");
    sha("Candidate", o.baseCommit, "baseCommit"); sha("Candidate", o.candidateCommit, "candidateCommit");
    str("Candidate", o, "authorThread"); if (o.settledAt !== undefined) time("Candidate", o, "settledAt");
  },
  Verification(o) {
    id("Verification", o, "verificationId", "verificationId"); id("Verification", o, "candidateId", "candidateId");
    if (!isId("criterionId", o.criterionId)) throw new RecordError("Verification", "criterionId", "bad criterion id");
    str("Verification", o, "verifierThread"); str("Verification", o, "providerFamily");
    oneOf("Verification", o, "role", ["rerun-gates", "live-surface", "diff-audit", "adversary", "other"]);
    oneOf("Verification", o, "outcome", ["pass", "fail", "inconclusive"]); arr("Verification", o, "commandsRun"); arr("Verification", o, "limitations"); time("Verification", o, "timestamp");
  },
  EvidenceManifest(o) {
    id("EvidenceManifest", o, "manifestId", "manifestId"); arr("EvidenceManifest", o, "entries");
    for (const e of o.entries) {
      if (!isObj(e)) throw new RecordError("EvidenceManifest", "entries", "entries must be objects");
      str("EvidenceManifest.entry", e, "path"); hash256("EvidenceManifest.entry", e.sha256, "sha256");
      if (/^([a-zA-Z]:|[\\/])/.test(e.path) || e.path.split(/[\\/]/).includes("..")) throw new RecordError("EvidenceManifest.entry", "path", "must stay inside the Factory folder");
      str("EvidenceManifest.entry", e, "kind"); str("EvidenceManifest.entry", e, "producedBy"); time("EvidenceManifest.entry", e, "capturedAt");
    }
  },
  Decision(o) {
    id("Decision", o, "decisionId", "decisionId");
    oneOf("Decision", o, "gateKind", ["factory.plan", "factory.accept", "factory.push", "factory.release"]);
    str("Decision", o, "subject"); id("Decision", o, "revision", "revision"); str("Decision", o, "choice"); str("Decision", o, "answeredBy"); time("Decision", o, "answeredAt");
  },
  HarnessBaseline(o) { id("HarnessBaseline", o, "baselineId", "baselineId"); arr("HarnessBaseline", o, "digests"); time("HarnessBaseline", o, "capturedAt"); },
  HarnessProposal(o) { id("HarnessProposal", o, "proposalId", "proposalId"); str("HarnessProposal", o, "summary"); oneOf("HarnessProposal", o, "status", ["proposed", "evaluated", "accepted", "rejected"]); },
  DeliveryReport(o) {
    id("DeliveryReport", o, "reportId", "reportId"); arr("DeliveryReport", o, "requirementTrace"); arr("DeliveryReport", o, "acceptedCandidates");
    str("DeliveryReport", o, "integrationResult"); arr("DeliveryReport", o, "limitations"); str("DeliveryReport", o, "rollbackPlan"); str("DeliveryReport", o, "releaseDecision");
  },
  Requirement(o) {
    id("Requirement", o, "id", "requirementId"); oneOf("Requirement", o, "kind", ["functional", "nonFunctional"]); str("Requirement", o, "text"); arr("Requirement", o, "criteria");
    for (const c of o.criteria) if (!isId("criterionId", c)) throw new RecordError("Requirement", "criteria", "invalid criterion ID");
  },
};
export const RECORD_TYPES = Object.freeze(Object.keys(SCHEMAS));

/** Validate one record. Returns the record; throws RecordError naming type and field. */
export function validateRecord(type, record) {
  const check = Object.hasOwn(SCHEMAS, type) && SCHEMAS[type];
  if (!check) throw new RecordError(String(type), "(type)", `unknown record type; expected one of ${RECORD_TYPES.join(", ")}`);
  if (!isObj(record)) throw new RecordError(type, "(record)", "must be an object");
  noSecrets(type, record);
  check(record);
  return record;
}
