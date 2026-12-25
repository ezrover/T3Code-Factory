import test from "node:test";
import assert from "node:assert/strict";
import { parseSettings, SettingsError, } from "../../lib/settings.mjs";

const bad = (obj, field) => assert.throws(() => parseSettings(JSON.stringify(obj)), (e) => e instanceof SettingsError && e.field === field && e.message.startsWith(".factory.json: " + field));

test("empty object gets the design defaults", () => {
  const s = parseSettings("{}");
  assert.equal(s.agents.permissionMode, "auto");
  assert.equal(s.verification.maxRounds, 3);
  assert.equal(s.verification.swarmLanes, 2);
  assert.equal(s.verification.crossFamily, "off");
  assert.equal(s.quality.cleanup, false);
  assert.equal(s.gates.approvalThread, true);
  assert.equal(s.merge.removeBranches, true);
  assert.equal(s.merge.singleBranch, undefined);
  assert.equal(s.evidence.maxFileMB, 25);
  assert.equal(s.evidence.maxGoalMB, 250);
  assert.equal(s.factoryFolder, "factory");
  assert.equal(s.improvement.reviewers.antigravity.provider, "codex");
});
test("full-access is rejected and the error names file and field", () => bad({ agents: { permissionMode: "full-access" } }, "agents.permissionMode"));
test("unknown mode, out-of-range and bad types are rejected by field", () => {
  bad({ agents: { permissionMode: "yolo" } }, "agents.permissionMode");
  bad({ verification: { maxRounds: 0 } }, "verification.maxRounds");
  bad({ verification: { maxRounds: 11 } }, "verification.maxRounds");
  bad({ verification: { swarmLanes: 2.5 } }, "verification.swarmLanes");
  bad({ verification: { crossFamily: "maybe" } }, "verification.crossFamily");
  bad({ workingWindow: { start: "25:00" } }, "workingWindow.start");
  bad({ evidence: { maxFileMB: -1 } }, "evidence.maxFileMB");
  bad({ factoryFolder: "../x" }, "factoryFolder");
  bad({ factoryFolder: "/abs" }, "factoryFolder");
  bad({ gates: { approvalThread: "yes" } }, "gates.approvalThread");
  bad({ merge: { removeBranches: "yes" } }, "merge.removeBranches");
  bad({ merge: { singleBranch: false } }, "merge.singleBranch");
  bad({ merge: { removeWorktrees: true } }, "merge.removeWorktrees");
  bad({ schemaVersion: 2 }, "schemaVersion");
  bad({ schemaVersion: null }, "schemaVersion"); bad({ factoryFolder: null }, "factoryFolder");
});
test("invalid JSON (comments, trailing comma) is an error, never a fallback", () => {
  assert.throws(() => parseSettings('{"a":1,}'), SettingsError);
  assert.throws(() => parseSettings('// c\n{}'), SettingsError);
});
