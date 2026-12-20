import { test } from "node:test";
import assert from "node:assert/strict";
import { formatRunsReport } from "../../lib/runs.mjs";

test("F-304: the status page groups the Factory's runs by what they need, with skip reasons", () => {
  const page = formatRunsReport({
    nowIso: "2026-12-09T18:00:00Z",
    runs: [
      { runId: "aaaaaaaa1", workflow: "factory", title: "Factory g-1", status: "running", startedAt: "2026-12-09T17:00:00Z" },
      { runId: "bbbbbbbb2", workflow: "factory-monitor", title: "tick", status: "paused", detail: "dispatch: bad JSON" },
      { runId: "cccccccc3", workflow: "factory", title: "Factory g-0", status: "completed", endedAt: "2026-12-09T16:00:00Z", result: { accepted: true } },
      { runId: "dddddddd4", workflow: "other-flow", title: "not ours", status: "running" },
    ],
    skipped: [{ runId: "eeeeeeee5", workflow: "factory-recurring", status: "skipped", detail: "codex Weekly window has 1% left", endedAt: "2026-12-09T02:00:00Z" }],
    // Shape recorded from a real server's `t3 workflow questions --json`, 2026-12-09.
    questions: [{ runId: "aaaaaaaa1", name: "gate-plan", request: { title: "Approve plan R1", choices: ["Approve", "Reject"], kind: "factory.plan" }, kind: "factory.plan", askedAt: "2026-12-09T18:28:32.167Z", thread: null }],
  });
  assert.match(page, /## Needs you \(1\)\n\n- `aaaaaaaa` gate-plan \(factory\.plan\): Approve plan R1 \[Approve \/ Reject\]/);
  assert.match(page, /## Running or waiting \(1\)/);
  assert.match(page, /## Paused, needs a resume \(1\)[\s\S]*dispatch: bad JSON/);
  assert.match(page, /## Skipped, and why \(1\)\n\n- 2026-12-09 02:00 factory-recurring: codex Weekly window has 1% left/);
  assert.match(page, /## Ended \(1\)[\s\S]*completed/);
  assert.doesNotMatch(page, /not ours/);
});

test("F-304: a run in a state the page does not name still shows, and a question known only by its request kind is kept", () => {
  const page = formatRunsReport({
    nowIso: "2026-12-09T18:00:00Z",
    runs: [{ runId: "ffffffff6", workflow: "factory", title: "Factory g-2", status: "failed", detail: "step crashed" }],
    questions: [{ runId: "99999999z", name: "gate-merge-1", request: { title: "Retry the merge?", kind: "factory.merge" } }],
  });
  assert.match(page, /## Other states \(1\)\n\n- `ffffffff` factory: Factory g-2: failed \(step crashed\)/);
  assert.match(page, /## Needs you \(1\)\n\n- `99999999` gate-merge-1 \(factory\.merge\): Retry the merge\?/);
});
