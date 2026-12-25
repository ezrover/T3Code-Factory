// F-801, F-802, F-807: what a webhook or the daily trigger may start, on a real repository.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { templateHashOf } from "../../lib/schedule.mjs";
import { templateNamed, templateStart } from "../../lib/trigger.mjs";

const now = new Date("2026-12-07T12:00:00Z");
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), "fac-trig-"));
  const g = (...a) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd: repo, encoding: "utf8" }).trim();
  const commit = (file) => { writeFileSync(join(repo, file), "1"); g("add", "."); g("commit", "-qm", file); };
  g("init", "-q", "-b", "main"); commit("src.txt");
  const template = { projectPath: repo, projectId: "p", baseBranch: "main", goal: "g", criteria: ["c"], fileScope: ["src.txt"] };
  const approval = JSON.stringify({ templateHash: templateHashOf(template), approvedAt: "2026-12-06T00:00:00Z", approvedBase: g("rev-parse", "main"), scope: ["src.txt"] });
  const start = (more = {}) => templateStart({ kind: "tick", name: "nightly", template: JSON.stringify(template), approval, now, ...more });
  return { repo, template, approval, commit, start };
}

test("F-807 a webhook body must name a template", () => {
  assert.match(templateNamed("{").problem, /not JSON/);
  for (const body of ["null", "{}", '{"template":1}', '{"template":" "}']) assert.match(templateNamed(body).problem, /names no template/);
  assert.deepEqual(templateNamed('{"template":"nightly"}'), { name: "nightly", problem: "" });
});

test("F-801, F-802 an approved template starts one goal; without a valid approval or a free project it starts none", () => {
  const { repo, commit, start, template } = fixture();
  const ok = start();
  assert.equal(ok.reason, ""); assert.equal(ok.ok, true);
  assert.deepEqual(JSON.parse(ok.payload), { ...template, source: "tick", goalId: `nightly-${now.getTime()}` });

  assert.equal(start({ template: undefined }).reason, "unknown template nightly");
  const never = start({ approval: undefined });
  assert.match(never.reason, /needs approval: no standing approval/);
  assert.equal(never.dropApproval, false, "there is nothing to drop");
  const busy = start({ active: JSON.stringify([{ goalId: "other", projectPath: repo }]) });
  assert.match(busy.reason, /another goal is active in this project \(other\)/);
  assert.ok(!busy.dropApproval, "a busy project does not end the approval");

  commit("outside.txt");
  const ended = start();
  assert.match(ended.reason, /base changed outside the approved scope: outside\.txt/);
  assert.equal(ended.dropApproval, true);
  assert.ok([never, busy, ended].every((r) => !r.ok && r.payload === ""));
});

test("F-808 a template starts nothing outside the project's working window, and keeps its approval", () => {
  const { repo, commit, start } = fixture();
  const at = (h) => `${String((now.getHours() + h + 24) % 24).padStart(2, "0")}:00`;
  writeFileSync(join(repo, ".factory.json"), JSON.stringify({ workingWindow: { enabled: true, start: at(2), end: at(4) } }));
  commit("note.txt");
  const r = start();
  assert.deepEqual([r.ok, r.reason, r.payload], [false, "outside the working window", ""]);
  assert.ok(!r.dropApproval);
});
