import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, truncateSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { collectEvidence, checkEntry, redact, MB } from "../../lib/evidence.mjs";

const d = () => mkdtempSync(join(tmpdir(), "fac-ev-"));
const bigFile = (dir, name, mb) => { const p = join(dir, name); writeFileSync(p, Buffer.alloc(0)); truncateSync(p, mb * MB); const fd = Buffer.from([1]); writeFileSync(p, Buffer.concat([fd, Buffer.alloc(mb * MB - 1, 1)])); return p; };

test("F-403.S1 copied file hash in the manifest matches the sha256 of the copy", () => {
  const src = d(), goal = d(); const f = join(src, "log.txt"); writeFileSync(f, "all green");
  const r = collectEvidence({ goalDir: goal, files: [f], producedBy: "ver-1" });
  const e = r.entries[0];
  assert.equal(e.sha256, createHash("sha256").update(readFileSync(join(goal, e.path))).digest("hex"));
  assert.deepEqual(checkEntry(goal, e), { ok: true });
});
test("F-404.S1 26 MB is linked, just under 25 MB is copied", () => {
  const src = d(), goal = d();
  const big = bigFile(src, "big.bin", 26), ok = bigFile(src, "ok.bin", 24);
  const r = collectEvidence({ goalDir: goal, files: [big, ok], producedBy: "v" });
  assert.equal(r.entries[0].linked, true); assert.match(r.entries[0].note, /linked, not copied/);
  assert.ok(!r.entries[1].linked && existsSync(join(goal, r.entries[1].path)));
});
test("F-404.S2 a goal over 250 MB stops copying", () => {
  const src = d(), goal = d(); const files = [0, 1, 2].map((i) => bigFile(src, `f${i}.bin`, 24));
  const r = collectEvidence({ goalDir: goal, files, producedBy: "v", maxGoalMB: 50 });
  assert.deepEqual(r.entries.map((e) => !!e.linked), [false, false, true]);
});
test("F-209 secrets are redacted in copied text and noted; token assignments too", () => {
  const src = d(), goal = d(); const f = join(src, "e.log");
  writeFileSync(f, "key ghp_" + "a".repeat(30) + "\napi_key=abcdef123456\nfine"); // gitleaks:allow (fake test value)
  const r = collectEvidence({ goalDir: goal, files: [f], producedBy: "v" });
  const copy = readFileSync(join(goal, r.entries[0].path), "utf8");
  assert.ok(!/ghp_a/.test(copy) && !/abcdef123456/.test(copy) && /fine/.test(copy));
  assert.ok(r.redactionNotes.length === 1);
  assert.equal(redact("nothing here").redactions, 0);
});
test("a tampered or missing copy is not ok", () => {
  const src = d(), goal = d(); const f = join(src, "a.txt"); writeFileSync(f, "x");
  const e = collectEvidence({ goalDir: goal, files: [f], producedBy: "v" }).entries[0];
  writeFileSync(join(goal, e.path), "tampered"); assert.equal(checkEntry(goal, e).reason, "hash mismatch");
  assert.equal(checkEntry(goal, { ...e, path: "evidence/none.txt" }).reason, "file missing");
  assert.match(checkEntry(goal, { ...e, path: "../x" }).reason, /escapes/);
});

test("finding 10: a large text file is still redacted, and the goal cap counts earlier copies", () => {
  const src = d(), goal = d(); const f = join(src, "big.log"); writeFileSync(f, "token=abcdef123456\n" + "x".repeat(2 * MB)); // gitleaks:allow (fake test value)
  const r = collectEvidence({ goalDir: goal, files: [f], producedBy: "v" });
  assert.ok(!/abcdef123456/.test(readFileSync(join(goal, r.entries[0].path), "utf8")));
  const f2 = bigFile(src, "b2.bin", 2); const r2 = collectEvidence({ goalDir: goal, files: [f2], producedBy: "v", maxGoalMB: 3 });
  assert.equal(r2.entries[0].linked, true, "earlier copies count toward the goal total");
});
