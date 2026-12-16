import test from "node:test";
import assert from "node:assert/strict";
import { inWorkingWindow, blockOverlap, standingApprovalState, sleepWarning, recoveryAdvice, resolveTemplate, approvalAfterInvalid } from "../../lib/schedule.mjs";
import { parseSettings } from "../../lib/settings.mjs";

const at = (h, m = 0) => new Date(2026, 11, 7, h, m);
const win = (s, e) => ({ workingWindow: { enabled: true, start: s, end: e } });

test("F-808.S1 working window including midnight wrap; disabled means always", () => {
  assert.ok(inWorkingWindow({ workingWindow: { enabled: false } }, at(12)));
  assert.ok(inWorkingWindow(win("22:00", "06:00"), at(23))); assert.ok(inWorkingWindow(win("22:00", "06:00"), at(5, 59)));
  assert.ok(!inWorkingWindow(win("22:00", "06:00"), at(6))); assert.ok(!inWorkingWindow(win("22:00", "06:00"), at(12)));
  assert.ok(inWorkingWindow(win("09:00", "17:00"), at(9))); assert.ok(!inWorkingWindow(win("09:00", "17:00"), at(17)));
});
test("F-801.S1 overlapping plans are blocked, disjoint ones are not", () => {
  const active = [{ goalId: "g1", fileScope: ["src/api/"] }];
  assert.equal(blockOverlap(["src/api/users"], active).blocked, true); assert.equal(blockOverlap(["src/"], active).blocked, true);
  assert.equal(blockOverlap(["src/web/"], active).blocked, false); assert.equal(blockOverlap(["src/apix/"], active).blocked, false);
});
test("F-802.S1..S4 standing approval ends on template change, base leaving scope, 30 days; otherwise valid", () => {
  const ap = { templateHash: "h1", approvedAt: "2026-12-01T00:00:00Z", scope: ["src/"] }; const now = new Date("2026-12-07T00:00:00Z");
  assert.equal(standingApprovalState(ap, { templateHash: "h1", now }).valid, true);
  assert.match(standingApprovalState(ap, { templateHash: "h2", now }).reason, /template changed/);
  assert.match(standingApprovalState(ap, { templateHash: "h1", now, baseChangedFiles: ["docs/x.md"] }).reason, /outside the approved scope/);
  assert.match(standingApprovalState(ap, { templateHash: "h1", now: new Date("2027-01-15T00:00:00Z") }).reason, /30 days/);
  assert.equal(standingApprovalState(null, { templateHash: "h1", now }).valid, false);
});
test("standing approval uses the configured lifetime, including the exact expiry boundary", () => {
  const ap = { templateHash: "h", approvedAt: "2026-12-01T00:00:00Z", scope: ["src/"] };
  for (const [settings, validAt, expiredAt] of [
    ["{}", "2026-12-31T00:00:00Z", "2026-12-31T00:00:00.001Z"],
    ['{"limits":{"approvalDays":7}}', "2026-12-08T00:00:00Z", "2026-12-08T00:00:00.001Z"],
    ['{"limits":{"approvalDays":90}}', "2027-03-01T00:00:00Z", "2027-03-01T00:00:00.001Z"],
  ]) {
    const maxDays = parseSettings(settings).limits.approvalDays;
    assert.equal(standingApprovalState(ap, { templateHash: "h", now: new Date(validAt), maxDays }).valid, true);
    assert.equal(standingApprovalState(ap, { templateHash: "h", now: new Date(expiredAt), maxDays }).valid, false);
  }
});
test("F-806 sleeping host is warned, F-805b recovery off says so plainly", () => {
  assert.match(sleepWarning(true), /awake/); assert.equal(sleepWarning(false), null);
  assert.match(recoveryAdvice({ recoverySettingOn: false }).message, /off/);
  assert.equal(recoveryAdvice({ recoverySettingOn: true, usageLimitFailure: true, resetKnown: true, threadEligible: true }).recovers, true);
  assert.match(recoveryAdvice({ recoverySettingOn: true, usageLimitFailure: true, resetKnown: false }).message, /No reset time/);
});
test("F-807.S1 tick, webhook and manual starts all resolve to the same template payload", () => {
  const T = { nightly: { goal: "g", criteria: ["c"] } };
  const a = resolveTemplate({ kind: "tick", template: "nightly" }, T), b = resolveTemplate({ kind: "webhook", body: { template: "nightly" } }, T);
  assert.deepEqual({ ...a, source: 0 }, { ...b, source: 0 }); assert.throws(() => resolveTemplate({ template: "x" }, T), /unknown template/);
});
import { templateHashOf, baseChangedSince } from "../../lib/schedule.mjs";
import { mkdtempSync, writeFileSync as wf } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
test("finding 12: the template hash follows the content, not a self-declared field; base changes and bad dates are caught", () => {
  const a = { goal: "g", criteria: ["c"], fileScope: ["src/"] };
  assert.equal(templateHashOf(a), templateHashOf({ fileScope: ["src/"], criteria: ["c"], goal: "g", templateHash: "lie", goalId: "x" }));
  assert.notEqual(templateHashOf(a), templateHashOf({ ...a, goal: "other" }));
  const d = mkdtempSync(join(tmpdir(), "fac-sch-")); const g = (...x) => execFileSync("git", ["-c", "user.email=t@t.t", "-c", "user.name=t", ...x], { cwd: d, encoding: "utf8" }).trim();
  g("init", "-q", "-b", "main"); wf(join(d, "a.txt"), "1"); g("add", "."); g("commit", "-qm", "1"); const base = g("rev-parse", "HEAD");
  wf(join(d, "docs.md"), "x"); g("add", "."); g("commit", "-qm", "2");
  assert.deepEqual(baseChangedSince(d, base, "main"), ["docs.md"]); assert.equal(baseChangedSince(d, undefined, "main"), null); assert.equal(baseChangedSince(d, "deadbeef", "main"), null);
  const now = new Date("2026-12-07T00:00:00Z"), ap = { templateHash: "h", approvedAt: "not a date", scope: ["src/"] };
  assert.match(standingApprovalState(ap, { templateHash: "h", now }).reason, /date is not valid/);
  assert.match(standingApprovalState({ ...ap, approvedAt: "2026-12-06T00:00:00Z" }, { templateHash: "h", baseChangedFiles: null, now }).reason, /could not be compared/);
  assert.match(standingApprovalState({ ...ap, approvedAt: "2026-12-06T00:00:00Z" }, { templateHash: "h", baseChangedFiles: ["docs.md"], now }).reason, /outside the approved scope/);
});
test("an invalid standing approval is deleted only if the stored value is still the judged one", () => {
  assert.equal(approvalAfterInvalid("judged", "judged"), undefined);
  assert.equal(approvalAfterInvalid("renewed", "judged"), "renewed");
  assert.equal(approvalAfterInvalid(undefined, "judged"), undefined);
});
