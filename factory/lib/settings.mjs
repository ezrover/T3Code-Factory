// Strict settings reader (F-103). Plain Node: no Effect globals, so it also runs outside T3 Code.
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

const MODES = ["approval-required", "auto-accept-edits", "auto"];
const CROSS = ["prefer", "require", "off"];
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const intIn = (file, field, v, lo, hi) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new SettingsError(file, field, `must be an integer from ${lo} to ${hi}`);
  return v;
};
const posNum = (file, field, v) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) throw new SettingsError(file, field, "must be a number above 0");
  return v;
};
const section = (file, root, key) => {
  const v = root[key];
  if (v === undefined) return {};
  if (!isObj(v)) throw new SettingsError(file, key, "must be an object");
  return v;
};

/** Parse settings JSON text. Strict JSON, defaults filled in, unknown keys kept. */
export function parseSettings(text, file = ".factory.json") {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new SettingsError(file, "(file)", `not valid JSON (${e.message})`); }
  if (!isObj(raw)) throw new SettingsError(file, "(file)", "must be a JSON object");
  const out = structuredClone(raw);
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) throw new SettingsError(file, "schemaVersion", "must be 1");
  out.schemaVersion = 1;
  if (raw.factoryFolder !== undefined) {
    const f = raw.factoryFolder;
    if (typeof f !== "string" || f === "" || /^([a-zA-Z]:|[\\/])/.test(f) || f.split(/[\\/]/).includes("..")) {
      throw new SettingsError(file, "factoryFolder", "must be a relative folder name inside the repository");
    }
  }
  out.factoryFolder = raw.factoryFolder ?? DEFAULTS.factoryFolder;

  const agents = section(file, raw, "agents");
  const mode = agents.permissionMode ?? DEFAULTS.agents.permissionMode;
  if (mode === "full-access") throw new SettingsError(file, "agents.permissionMode", "full-access is not accepted (ADR-09)");
  if (!MODES.includes(mode)) throw new SettingsError(file, "agents.permissionMode", `must be one of ${MODES.join(", ")}`);
  out.agents = { ...agents, permissionMode: mode };


  const win = section(file, raw, "workingWindow");
  const w = { ...DEFAULTS.workingWindow, ...win };
  if (typeof w.enabled !== "boolean") throw new SettingsError(file, "workingWindow.enabled", "must be true or false");
  for (const k of ["start", "end"]) if (typeof w[k] !== "string" || !TIME.test(w[k])) throw new SettingsError(file, `workingWindow.${k}`, "must be a time like 22:00");
  out.workingWindow = w;

  const ver = { ...DEFAULTS.verification, ...section(file, raw, "verification") };
  intIn(file, "verification.maxRounds", ver.maxRounds, 1, 10);
  intIn(file, "verification.swarmLanes", ver.swarmLanes, 2, 3);
  if (!CROSS.includes(ver.crossFamily)) throw new SettingsError(file, "verification.crossFamily", `must be one of ${CROSS.join(", ")}`);
  out.verification = ver;

  const ev = { ...DEFAULTS.evidence, ...section(file, raw, "evidence") };
  posNum(file, "evidence.maxFileMB", ev.maxFileMB); posNum(file, "evidence.maxGoalMB", ev.maxGoalMB);
  out.evidence = ev;

  const hr = { ...DEFAULTS.harness, ...section(file, raw, "harness") };
  if (typeof hr.agentsRepoPath !== "string") throw new SettingsError(file, "harness.agentsRepoPath", "must be text");
  out.harness = hr;

  const str = (field, v) => { if (typeof v !== "string") throw new SettingsError(file, field, "must be text"); };
  const list = (field, v) => { if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new SettingsError(file, field, "must be a list of text values"); };
  const flag = (field, v) => { if (typeof v !== "boolean") throw new SettingsError(file, field, "must be true or false"); };
  const choice = (field, v) => { str(`${field}.provider`, v.provider); str(`${field}.model`, v.model); list(`${field}.options`, v.options); return v; };
  out.agents = choice("agents", { ...DEFAULTS.agents, ...out.agents });
  out.verifiers = choice("verifiers", { ...DEFAULTS.verifiers, ...section(file, raw, "verifiers") });

  const imp = { ...DEFAULTS.improvement, ...section(file, raw, "improvement") };
  flag("improvement.enabled", imp.enabled);
  list("improvement.testCommand", imp.testCommand);
  if (imp.testCommand.length === 0) throw new SettingsError(file, "improvement.testCommand", "must name a command");
  imp.reviewers = { ...DEFAULTS.improvement.reviewers, ...section(file, imp, "reviewers") };
  for (const [name, r] of Object.entries(imp.reviewers)) {
    if (!isObj(r)) throw new SettingsError(file, `improvement.reviewers.${name}`, "must be an object");
    imp.reviewers[name] = choice(`improvement.reviewers.${name}`, { options: [], ...r });
  }
  out.improvement = imp;

  const lim = { ...DEFAULTS.limits, ...section(file, raw, "limits") };
  posNum(file, "limits.packageTimeoutMinutes", lim.packageTimeoutMinutes);
  posNum(file, "limits.reminderMinutes", lim.reminderMinutes);
  intIn(file, "limits.acceptCycles", lim.acceptCycles, 1, 10);
  intIn(file, "limits.approvalDays", lim.approvalDays, 1, 365);
  intIn(file, "limits.quotaReservePercent", lim.quotaReservePercent, 0, 90);
  posNum(file, "limits.quotaMaxAgeMinutes", lim.quotaMaxAgeMinutes);
  intIn(file, "limits.ownerIdleMinutes", lim.ownerIdleMinutes, 0, 1440);
  out.limits = lim;

  const mg = { ...DEFAULTS.merge, ...section(file, raw, "merge") };
  flag("merge.intoBase", mg.intoBase); flag("merge.removeBranches", mg.removeBranches);
  // The Factory works on one branch, in place, with no worktrees. The old switches are refused rather than ignored.
  if (mg.singleBranch !== undefined && mg.singleBranch !== true) throw new SettingsError(file, "merge.singleBranch", "the Factory always works on a single branch; remove this setting");
  if (mg.removeWorktrees !== undefined) throw new SettingsError(file, "merge.removeWorktrees", "the Factory never creates worktrees; remove this setting");
  delete mg.singleBranch;
  out.merge = mg;

  const gt = { ...DEFAULTS.gates, ...section(file, raw, "gates") };
  flag("gates.approvalThread", gt.approvalThread);
  out.gates = gt;

  const q = { ...DEFAULTS.quality, ...section(file, raw, "quality") };
  flag("quality.cleanup", q.cleanup); flag("quality.adversary", q.adversary);
  intIn(file, "quality.planners", q.planners, 1, 3);
  out.quality = q;
  return out;
}

/** Which model and effort an agent runs: the project's setting where given, else what started the goal. */
/**
 * The verifiers' model. With verification.crossFamily "prefer" or "require" and no verifiers.provider configured,
 * the reviewer configured for the authors' provider verifies. "require" refuses a same-provider result.
 */
export function chooseVerifier(settings, author) {
  const mode = settings.verification.crossFamily;
  const other = settings.improvement.reviewers[author.provider];
  const chosen = mode !== "off" && !settings.verifiers.provider && other ? { provider: other.provider, model: other.model, modelOptions: [...other.options] } : agentChoice(settings.verifiers, author);
  if (mode === "require" && chosen.provider === author.provider) throw new Error(`verification.crossFamily is "require" but the verifiers would use the authors' provider ${author.provider}; set verifiers.provider`);
  return chosen;
}

export const agentChoice = (configured, started) => ({
  provider: configured.provider || started.provider,
  model: configured.model || started.model,
  modelOptions: configured.options.length ? [...configured.options] : [...(started.modelOptions ?? [])],
});

