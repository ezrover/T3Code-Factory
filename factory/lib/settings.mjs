// Strict settings reader (F-103). Plain Node: no Effect globals, so it also runs outside T3 Code.
/** T3 Code's permission modes, from least to most access. */
export const RUNTIME_MODES = ["approval-required", "auto-accept-edits", "auto", "full-access"];

export const DEFAULTS = Object.freeze({
  schemaVersion: 1,
  factoryFolder: "factory",
  // An empty provider, model or options list means: use the starting thread's (or the start payload's).
  agents: { permissionMode: "auto", provider: "", model: "", options: [] },
  verifiers: { provider: "", model: "", options: [] },
  improvement: {
    enabled: true,
    testCommand: ["node", "factory/tests/gate.mjs"],
    // Keyed by the authors' provider. A provider not listed here reviews itself.
    reviewers: {
      claudeAgent: { provider: "codex", model: "gpt-6.3-astra", options: ["reasoningEffort=medium"] },
      codex: { provider: "claudeAgent", model: "claude-sonnet-5-6", options: ["effort=medium"] },
      antigravity: { provider: "codex", model: "gpt-6.3-astra", options: ["reasoningEffort=medium"] },
    },
  },
  // quotaReservePercent and ownerIdleMinutes hold back recurring, webhook and intake starts (0 turns each off).
  limits: { packageTimeoutMinutes: 60, reminderMinutes: 1440, acceptCycles: 3, approvalDays: 30, quotaReservePercent: 10, quotaMaxAgeMinutes: 60, ownerIdleMinutes: 30 },
  merge: { intoBase: true, removeBranches: true },
  gates: { approvalThread: true },
  // planners: how many competing plans when the goal names no packages (more than one adds a judge).
  quality: { cleanup: false, adversary: false, planners: 1 },
  workingWindow: { enabled: false, start: "22:00", end: "06:00" },
  verification: { maxRounds: 3, swarmLanes: 2, crossFamily: "off" },
  evidence: { maxFileMB: 25, maxGoalMB: 250 },
  harness: { agentsRepoPath: "" },
});

export class SettingsError extends Error {
  constructor(file, field, reason) {
    super(`${file}: ${field}: ${reason}`);
    this.file = file; this.field = field; this.reason = reason;
  }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string";
const integer = (lo, hi) => [(v) => Number.isInteger(v) && v >= lo && v <= hi, `must be an integer from ${lo} to ${hi}`];
const oneOf = (...names) => [(v) => names.includes(v), `must be one of ${names.join(", ")}`];
const positive = [(v) => typeof v === "number" && Number.isFinite(v) && v > 0, "must be a number above 0"];
const flag = [(v) => typeof v === "boolean", "must be true or false"];
const text = [isText, "must be text"];
const list = [(v) => Array.isArray(v) && v.every(isText), "must be a list of text values"];
const time = [(v) => isText(v) && /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "must be a time like 22:00"];
const choice = { provider: text, model: text, options: list };

/** What each setting must be. A setting without a rule is kept and has no effect. */
const RULES = {
  agents: { permissionMode: oneOf(...RUNTIME_MODES.filter((m) => m !== "full-access")), ...choice },
  verifiers: choice,
  improvement: { enabled: flag, testCommand: list },
  limits: {
    packageTimeoutMinutes: positive, reminderMinutes: positive, acceptCycles: integer(1, 10), approvalDays: integer(1, 365),
    quotaReservePercent: integer(0, 90), quotaMaxAgeMinutes: positive, ownerIdleMinutes: integer(0, 1440),
  },
  merge: { intoBase: flag, removeBranches: flag },
  gates: { approvalThread: flag },
  quality: { cleanup: flag, adversary: flag, planners: integer(1, 3) },
  workingWindow: { enabled: flag, start: time, end: time },
  verification: { maxRounds: integer(1, 10), swarmLanes: integer(2, 3), crossFamily: oneOf("prefer", "require", "off") },
  evidence: { maxFileMB: positive, maxGoalMB: positive },
  harness: { agentsRepoPath: text },
};

/** Parse settings JSON text. Strict JSON, defaults filled in, unknown keys kept. */
export function parseSettings(source, file = ".factory.json") {
  const refuse = (field, reason) => { throw new SettingsError(file, field, reason); };
  const objectAt = (field, v) => (v === undefined ? {} : isObj(v) ? v : refuse(field, "must be an object"));
  const check = (field, values, rules) => { for (const [key, [ok, reason]] of Object.entries(rules)) if (!ok(values[key])) refuse(`${field}.${key}`, reason); };
  let raw;
  try { raw = JSON.parse(source); } catch (e) { refuse("(file)", `not valid JSON (${e.message})`); }
  if (!isObj(raw)) refuse("(file)", "must be a JSON object");

  const out = { schemaVersion: DEFAULTS.schemaVersion, factoryFolder: DEFAULTS.factoryFolder, ...raw };
  if (out.schemaVersion !== 1) refuse("schemaVersion", "must be 1");
  const folder = out.factoryFolder;
  if (!isText(folder) || folder === "" || /^([a-zA-Z]:|[\\/])/.test(folder) || folder.split(/[\\/]/).includes("..")) refuse("factoryFolder", "must be a relative folder name inside the repository");

  if (raw.agents?.permissionMode === "full-access") refuse("agents.permissionMode", "full-access is not accepted (ADR-09)");
  for (const [name, rules] of Object.entries(RULES)) {
    out[name] = { ...structuredClone(DEFAULTS[name]), ...objectAt(name, raw[name]) };
    check(name, out[name], rules);
  }

  const { improvement, merge } = out;
  if (!improvement.testCommand.length) refuse("improvement.testCommand", "must name a command");
  improvement.reviewers = { ...structuredClone(DEFAULTS.improvement.reviewers), ...objectAt("improvement.reviewers", raw.improvement?.reviewers) };
  for (const [name, given] of Object.entries(improvement.reviewers)) {
    const field = `improvement.reviewers.${name}`;
    if (!isObj(given)) refuse(field, "must be an object");
    improvement.reviewers[name] = { options: [], ...given };
    check(field, improvement.reviewers[name], choice);
  }
  // The Factory works on one branch, in place, with no worktrees. The old switches are refused rather than ignored.
  if (merge.singleBranch !== undefined && merge.singleBranch !== true) refuse("merge.singleBranch", "the Factory always works on a single branch; remove this setting");
  if (merge.removeWorktrees !== undefined) refuse("merge.removeWorktrees", "the Factory never creates worktrees; remove this setting");
  delete merge.singleBranch;
  return out;
}

/** Which model and effort an agent runs: the project's setting where given, else what started the goal. */
export const agentChoice = (configured, started) => ({
  provider: configured.provider || started.provider,
  model: configured.model || started.model,
  modelOptions: configured.options.length ? [...configured.options] : [...(started.modelOptions ?? [])],
});

/**
 * The verifiers' model. With verification.crossFamily "prefer" or "require" and no verifiers.provider configured,
 * the reviewer configured for the authors' provider verifies. "require" refuses a same-provider result.
 */
export function chooseVerifier(settings, author) {
  const mode = settings.verification.crossFamily;
  const other = settings.improvement.reviewers[author.provider];
  // The other family's model and options are its own: the author's would not fit its provider.
  const chosen = mode !== "off" && !settings.verifiers.provider && other
    ? { provider: other.provider, model: other.model, modelOptions: [...other.options] }
    : agentChoice(settings.verifiers, author);
  if (mode === "require" && chosen.provider === author.provider) throw new Error(`verification.crossFamily is "require" but the verifiers would use the authors' provider ${author.provider}; set verifiers.provider`);
  return chosen;
}
