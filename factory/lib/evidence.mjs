// Evidence copy, caps, hashes, redaction (F-403, F-404, F-209). Plain Node.
import { copyFileSync, readdirSync, realpathSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename, join, resolve, sep } from "node:path";

export const MB = 1024 * 1024;
const dirBytes = (d) => { let n = 0; try { for (const f of readdirSync(d)) n += statSync(join(d, f)).size; } catch { /* none yet */ } return n; };
export const sha256File = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

export const WHOLE = [/sk-[A-Za-z0-9_-]{16,}/g, /gh[pousr]_[A-Za-z0-9]{20,}/g, /github_pat_[A-Za-z0-9_]{20,}/g, /xox[abprs]-[A-Za-z0-9-]{10,}/g, /AIza[0-9A-Za-z_-]{30,}/g, /AKIA[0-9A-Z]{16}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g];
const ASSIGN = /(password|passwd|secret|token|api[_-]?key)(["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi;
/** Replace secret-looking text and report what was redacted. */
export function redact(text) {
  let n = 0; let out = text;
  for (const re of WHOLE) out = out.replace(re, () => { n++; return "[REDACTED]"; });
  out = out.replace(ASSIGN, (_m, key, sep) => { n++; return `${key}${sep}[REDACTED]`; });
  return { text: out, redactions: n };
}

/**
 * Copy files into <goalDir>/evidence with hashes. A file over maxFileMB is linked (manifest entry, no copy);
 * once the copied total would pass maxGoalMB, copying stops and later files are linked.
 */
export function collectEvidence({ goalDir, files, maxFileMB = 25, maxGoalMB = 250, producedBy, now = () => new Date().toISOString(), alreadyCopiedBytes = 0 }) {
  const evDir = join(goalDir, "evidence"); mkdirSync(evDir, { recursive: true });
  const entries = []; let copied = alreadyCopiedBytes + dirBytes(evDir); const redactionNotes = [];
  for (const f of files) {
    const size = statSync(f).size; const digest = sha256File(f);
    const base = { sha256: digest, kind: "file", producedBy, capturedAt: now(), size };
    if (size > maxFileMB * MB) { entries.push({ ...base, path: `link:${basename(f)}`, linked: true, source: resolve(f), note: `over ${maxFileMB} MB; linked, not copied` }); continue; }
    if (copied + size > maxGoalMB * MB) { entries.push({ ...base, path: `link:${basename(f)}`, linked: true, source: resolve(f), note: `goal total would pass ${maxGoalMB} MB; copying stopped` }); continue; }
    const buf = readFileSync(f);
    const dest = join(evDir, `${digest.slice(0, 12)}-${basename(f)}`);
    if (!buf.includes(0)) {
      const r = redact(buf.toString("utf8")); writeFileSync(dest, r.text);
      if (r.redactions) redactionNotes.push(`${basename(f)}: ${r.redactions} redaction(s)`);
      entries.push({ ...base, sha256: createHash("sha256").update(r.text).digest("hex"), originalSha256: digest, path: `evidence/${basename(dest)}` });
    } else { copyFileSync(f, dest); entries.push({ ...base, path: `evidence/${basename(dest)}` }); }
    copied += statSync(dest).size;
  }
  return { entries, copiedBytes: copied, redactionNotes };
}

/** Verify a manifest entry still matches its copied file; a missing file or mismatch is inconclusive, never a pass. */
export function checkEntry(goalDir, entry) {
  if (entry.linked) {
    if (!entry.source || !existsSync(entry.source)) return { ok: false, reason: "linked file is missing" };
    return sha256File(entry.source) === entry.sha256 ? { ok: true } : { ok: false, reason: "hash mismatch" };
  }
  const p = resolve(goalDir, entry.path);
  if (!p.startsWith(resolve(goalDir) + sep)) return { ok: false, reason: "path escapes the goal folder" };
  if (!existsSync(p)) return { ok: false, reason: "file missing" };
  try { const rp = realpathSync(p), rd = realpathSync(goalDir); if (!rp.startsWith(rd + sep)) return { ok: false, reason: "path escapes the goal folder through a link" }; } catch { return { ok: false, reason: "file missing" }; }
  return sha256File(p) === entry.sha256 ? { ok: true } : { ok: false, reason: "hash mismatch" };
}
