import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, statSync, utimesSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { statusDocument, writeStatus } from "../status.mjs";
import { parseSettings } from "../../lib/settings.mjs";

test("plan/STATUS.md matches SPEC.md and the tests (run: node factory/tests/status.mjs)", () => {
  const now = readFileSync(new URL("../../../plan/STATUS.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  assert.equal(now, statusDocument());
  assert.doesNotMatch(now, /\| No test \|/);
});

test("F-908 a self-improvement is checked by the full gate", () => {
  assert.deepEqual(parseSettings("{}").improvement.testCommand, ["node", "factory/tests/gate.mjs"]);
});

test("status generation creates or updates stale files but preserves current LF and CRLF files", () => {
  const dir = mkdtempSync(join(tmpdir(), "factory-status-"));
  try {
    const path = join(dir, "STATUS.md");
    const expected = statusDocument();
    writeStatus(path);
    assert.equal(readFileSync(path, "utf8"), expected);
    writeFileSync(path, "stale\n");
    writeStatus(path);
    assert.equal(readFileSync(path, "utf8"), expected);
    for (const current of [expected, expected.replaceAll("\n", "\r\n")]) {
      writeFileSync(path, current);
      utimesSync(path, 1000, 1000);
      const before = statSync(path).mtimeMs;
      writeStatus(path);
      assert.equal(readFileSync(path, "utf8"), current);
      assert.equal(statSync(path).mtimeMs, before);
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});
