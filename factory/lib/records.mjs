// Record types, IDs and validators (F-105, F-109). Plain Node, no Effect globals.
import { redact } from "./evidence.mjs";
import { RUNTIME_MODES } from "./settings.mjs";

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
// A rule takes a value and returns what is wrong with it, or "".
const rule = (ok, reason) => (v) => (ok(v) ? "" : reason);
const text = rule((v) => typeof v === "string" && v.trim() !== "", "must be non-empty text");
const list = rule(Array.isArray, "must be a list");
const time = rule((v) => typeof v === "string" && !Number.isNaN(Date.parse(v)), "must be an ISO time");
const commit = rule((v) => typeof v === "string" && /^[0-9a-f]{40}$/.test(v), "must be a 40-character commit");
const sha256 = rule((v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v), "must be a sha256");
const oneOf = (...values) => rule((v) => values.includes(v), `must be one of ${values.join(", ")}`);
const id = (kind) => (v) => (isId(kind, v) ? "" : `bad ${kind} ${JSON.stringify(v)}`);
const optional = (inner) => (v) => (v === undefined ? "" : inner(v));
const listOf = (inner) => (v) => list(v) || v.map(inner).find(Boolean) || "";
/** A list of objects, each checked against its own fields. A bad entry throws, naming the entry's field. */
const entries = (type, fields) => (v) => list(v) || (v.every(isObj) ? (v.forEach((e) => checkFields(type, e, fields)), "") : "entries must be objects");
const inside = (v) => text(v) || (/^([a-zA-Z]:|[\\/])/.test(v) || v.split(/[\\/]/).includes("..") ? "must stay inside the Factory folder" : "");
function checkFields(type, record, fields) {
  for (const [field, check] of Object.entries(fields)) {
    const reason = check(record[field]);
    if (reason) throw new RecordError(type, field, reason);
  }
}

/** Records never hold secret values: refuse values that look like a key or token. */
function noSecrets(type, value, path = "") {
  if (typeof value === "string") { if (redact(value).text !== value) throw new RecordError(type, path || "(value)", "looks like a secret; records never hold secrets"); }
  else if (Array.isArray(value)) value.forEach((v, i) => noSecrets(type, v, `${path}[${i}]`));
  else if (isObj(value)) for (const [k, v] of Object.entries(value)) noSecrets(type, v, path ? `${path}.${k}` : k);
}

const requirement = { id: id("requirementId"), kind: oneOf("functional", "nonFunctional"), text, criteria: listOf(id("criterionId")) };

const SCHEMAS = {
  FactoryPlan: {
    planId: id("planId"), revision: id("revision"), projectId: text, goal: text, requirements: entries("FactoryPlan.requirement", requirement),
    state: oneOf("draft", "plan-approved", "candidate-submitted", "evidence-sufficient", "owner-accepted", "superseded"), approvedMode: optional(oneOf(...RUNTIME_MODES)),
  },
  WorkPackage: {
    packageId: id("packageId"), planRevision: id("revision"), criterionIds: listOf(id("criterionId")), dependencies: listOf(id("packageId")), fileScope: list,
    status: oneOf("pending", "running", "candidate", "verified", "incomplete", "stopped", "done"),
  },
  Candidate: { candidateId: id("candidateId"), packageId: id("packageId"), baseCommit: commit, candidateCommit: commit, authorThread: text, settledAt: optional(time) },
  Verification: {
    verificationId: id("verificationId"), candidateId: id("candidateId"), criterionId: id("criterionId"), verifierThread: text, providerFamily: text,
    role: oneOf("rerun-gates", "live-surface", "diff-audit", "adversary", "other"), outcome: oneOf("pass", "fail", "inconclusive"),
    commandsRun: list, limitations: list, timestamp: time,
  },
  EvidenceManifest: { manifestId: id("manifestId"), entries: entries("EvidenceManifest.entry", { path: inside, sha256, kind: text, producedBy: text, capturedAt: time }) },
  Decision: {
    decisionId: id("decisionId"), gateKind: oneOf("factory.plan", "factory.accept", "factory.push", "factory.release"),
    subject: text, revision: id("revision"), choice: text, answeredBy: text, answeredAt: time,
  },
  HarnessBaseline: { baselineId: id("baselineId"), digests: list, capturedAt: time },
  HarnessProposal: { proposalId: id("proposalId"), summary: text, status: oneOf("proposed", "evaluated", "accepted", "rejected") },
  DeliveryReport: {
    reportId: id("reportId"), requirementTrace: list, acceptedCandidates: list, integrationResult: text, limitations: list, rollbackPlan: text, releaseDecision: text,
  },
  Requirement: requirement,
};
export const RECORD_TYPES = Object.freeze(Object.keys(SCHEMAS));

/** Validate one record. Returns the record; throws RecordError naming type and field. */
export function validateRecord(type, record) {
  if (!Object.hasOwn(SCHEMAS, type)) throw new RecordError(String(type), "(type)", `unknown record type; expected one of ${RECORD_TYPES.join(", ")}`);
  if (!isObj(record)) throw new RecordError(type, "(record)", "must be an object");
  noSecrets(type, record);
  checkFields(type, record, SCHEMAS[type]);
  return record;
}
