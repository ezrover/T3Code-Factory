import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { UNDECODABLE } from "../../scripts/pdf-text.mjs";
import {
  extractPdfText,
  installHooks,
  machineTerms,
  scanMessage,
  scanCommitIdentity,
  scanCommits,
  scanPrePushInput,
  scanStaged,
  scanTextForLeaks,
  scanWorkingTree,
} from "../../scripts/privacy-gate.mjs";

const REPO = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

test("privacy scanner catches real user paths, emails, local project roots, private repos, UUIDs, private IPs, secrets, JWTs, URL creds, and blocklist terms", () => {
  assert.ok(scanTextForLeaks("doc.md", 'path: "/Users/' + 'alice/Projects/Secret"').length >= 1);
  assert.ok(scanTextForLeaks("doc.md", 'path: "D:' + '/Projects/Secret"').length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "contact: person@" + "personalmail.org").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "https://github." + "com/acme/private-repo/pull/1").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "id: 9b1deb4d-" + "3b7d-4bad-9bdd-2b0d7b3dcb6d").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "host: 192." + "168.1.42").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "cgnat: 100." + "88.12.34").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "token: ghp_" + "a".repeat(24)).length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "jwt: eyJhbGciOiJIUzI1NiJ9." + "eyJzdWIiOiIxMjM0NTY3OCJ9." + "abc1234567890xyz").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "url: https://admin:" + "SuperSecret99" + "@db.internal/app").length >= 1);
  assert.ok(scanTextForLeaks("doc.md", 'api_key = "' + 'real_prod_key_987654321"').length >= 1);
  assert.ok(scanTextForLeaks("doc.md", "hello SecretName here", { blocklist: ["SecretName"] }).length >= 1);

  assert.deepEqual(
    scanTextForLeaks(
      "doc.md",
      'path: "/path/to/my-project" email: handle@users.noreply.github.com asset: icon@2x.png id: 11111111-2222-3333-4444-555555555555 host: http://127.0.0.1:4173',
    ),
    [],
  );
});

test("commit identity scanner enforces noreply email, allowed authors, blocklist, and message body", () => {
  const badEmail = scanCommitIdentity({
    sha: "abc12345",
    authorName: "Vibe Coder",
    authorEmail: "person@" + "personalmail.org",
    committerName: "Vibe Coder",
    committerEmail: "handle@users.noreply.github.com",
    subject: "feat: clean",
  });
  assert.ok(badEmail.some((h) => /author email/.test(h)));

  const badAuthor = scanCommitIdentity(
    {
      sha: "abc12345",
      authorName: "Real Person",
      authorEmail: "handle@users.noreply.github.com",
      committerName: "Real Person",
      committerEmail: "handle@users.noreply.github.com",
      subject: "feat: clean",
    },
    { allowedAuthors: ["Vibe Coder"], blocklist: ["Real Person"] },
  );
  assert.ok(badAuthor.some((h) => /allowed authors/.test(h)));
  assert.ok(badAuthor.some((h) => /local blocklist/.test(h)));

  const badMsg = scanCommitIdentity({
    sha: "abc12345",
    authorName: "Vibe Coder",
    authorEmail: "handle@users.noreply.github.com",
    committerName: "Vibe Coder",
    committerEmail: "handle@users.noreply.github.com",
    subject: "fix: leak /Users/" + "alice/code",
  });
  assert.ok(badMsg.some((h) => /user home path/.test(h)));

  assert.deepEqual(
    scanCommitIdentity(
      {
        sha: "abc12345",
        authorName: "Vibe Coder",
        authorEmail: "handle@users.noreply.github.com",
        committerName: "Vibe Coder",
        committerEmail: "handle@users.noreply.github.com",
        subject: "docs: update install guide",
      },
      { allowedAuthors: ["Vibe Coder"] },
    ),
    [],
  );
});

test("PDF FlateDecode stream extraction catches leaks inside compressed PDF objects", () => {
  const deflated = deflateSync(Buffer.from("BT (contact: leak@" + "personalmail.org) Tj ET", "utf8"));
  const fakePdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"),
    deflated,
    Buffer.from("\nendstream\nendobj\n", "latin1"),
  ]);
  const extracted = extractPdfText(fakePdf);
  assert.ok(scanTextForLeaks("sample.pdf", extracted).some((h) => /non-noreply email/.test(h)));
});

/** A one-page PDF as Chromium prints it: the page draws glyph codes and the font's ToUnicode map names them. */
function printedPdf(text, { toUnicode = true } = {}) {
  const hex = (n) => n.toString(16).padStart(4, "0");
  const chars = [...new Set(text)];
  const cmap = `1 begincodespacerange <0000> <ffff> endcodespacerange\n${chars.length} beginbfchar\n${chars.map((c, i) => `<${hex(i + 1)}> <${hex(c.charCodeAt(0))}>`).join("\n")}\nendbfchar`;
  const draw = `BT /F1 12 Tf <${[...text].map((c) => hex(chars.indexOf(c) + 1)).join("")}> Tj ET`;
  const object = (n, dict, stream) => Buffer.concat([
    Buffer.from(`${n} 0 obj\n${dict}\n`, "latin1"),
    ...(stream ? [Buffer.from("stream\n", "latin1"), deflateSync(Buffer.from(stream)), Buffer.from("\nendstream\n", "latin1")] : []),
    Buffer.from("endobj\n", "latin1"),
  ]);
  return Buffer.concat([
    Buffer.from("%PDF-1.4\n", "latin1"),
    object(1, "<< /Type /Page /Resources << /Font << /F1 2 0 R >> >> /Contents 3 0 R >>"),
    object(2, `<< /Type /Font /Subtype /Type0${toUnicode ? " /ToUnicode 4 0 R" : ""} >>`),
    object(3, "<< /Filter /FlateDecode >>", draw),
    object(4, "<< /Filter /FlateDecode >>", cmap),
  ]);
}

test("a word planted in a printed PDF's body is found, and unreadable text is refused", () => {
  const found = scanTextForLeaks("a.pdf", extractPdfText(printedPdf("by PlantedName today")), { blocklist: ["PlantedName"] });
  assert.ok(found.some((h) => /local blocklist/.test(h)), found.join("\n"));
  const blind = scanTextForLeaks("a.pdf", extractPdfText(printedPdf("hidden", { toUnicode: false })));
  assert.ok(blind.some((h) => /cannot be decoded/.test(h)));
  assert.ok(extractPdfText(readFileSync(join(REPO, "factory.pdf"))).includes("verifier"), "the shipped PDF's body must be readable");
  assert.ok(!extractPdfText(readFileSync(join(REPO, "factory.pdf"))).includes(UNDECODABLE));
});

test("private repository names, this machine's names, commit messages and internal refs are blocked", () => {
  const owner = "ez" + "rover/";
  assert.ok(scanTextForLeaks("d.md", `see ${owner}Hidden for details`).some((h) => /private repository/.test(h)));
  assert.ok(scanTextForLeaks("d.md", "the private `" + "Hidden` repository").some((h) => /private repository/.test(h)));
  assert.deepEqual(scanTextForLeaks("d.md", `clone ${owner}t3code-factory.`), []);

  assert.deepEqual(machineTerms(["Jdoe42", "root", "ab"]), ["jdoe42"]);
  assert.ok(scanTextForLeaks("d.md", "built on JDOE42's laptop", { machine: ["jdoe42"] }).length === 1);
  assert.deepEqual(scanTextForLeaks("d.md", "jdoe421 is another word", { machine: ["jdoe42"] }), []);

  const dir = mkdtempSync(join(tmpdir(), "fac-msg-"));
  const file = join(dir, "MSG");
  writeFileSync(file, "fix: paths under /Users/" + "alice/code\n");
  assert.ok(scanMessage(dir, file).hits.length >= 1);
  writeFileSync(file, "fix: clean\n# comment naming /Users/" + "alice\n");
  assert.deepEqual(scanMessage(dir, file).hits, []);

  const sha = "1".repeat(40);
  const pushed = scanPrePushInput(dir, `refs/t3/checkpoints/x ${sha} refs/heads/x ${"0".repeat(40)}\n`, { blocklist: [] });
  assert.ok(pushed.hits.some((h) => /only branches and tags/.test(h)));
});

test("git gate scans staged blobs and outgoing push commits end-to-end", () => {
  const dir = mkdtempSync(join(tmpdir(), "fac-priv-"));
  execFileSync("git", ["init", "-q", "-b", "main", dir]);
  execFileSync("git", ["config", "user.name", "Vibe Coder"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "handle@users.noreply.github.com"], { cwd: dir });
  mkdirSync(join(dir, ".githooks"), { recursive: true });
  writeFileSync(join(dir, ".githooks", "pre-commit"), "#!/bin/sh\n");
  writeFileSync(join(dir, ".githooks", "pre-push"), "#!/bin/sh\n");
  writeFileSync(join(dir, ".githooks", "commit-msg"), "#!/bin/sh\n");
  installHooks(dir);
  assert.equal(execFileSync("git", ["config", "--get", "core.hooksPath"], { cwd: dir, encoding: "utf8" }).trim(), ".githooks");

  writeFileSync(join(dir, "leak.txt"), "email: someone@" + "personalmail.org\n");
  execFileSync("git", ["add", "leak.txt"], { cwd: dir });
  const stagedBad = scanStaged(dir);
  assert.ok(stagedBad.hits.some((h) => /leak\.txt:1: non-noreply email/.test(h)));

  writeFileSync(join(dir, "leak.txt"), "email: handle@users.noreply.github.com\n");
  execFileSync("git", ["add", "leak.txt"], { cwd: dir });
  assert.deepEqual(scanStaged(dir).hits, []);

  execFileSync("git", ["commit", "-q", "--no-verify", "-m", "chore: clean commit"], { cwd: dir });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: dir, encoding: "utf8" }).trim();
  const pushClean = scanPrePushInput(dir, `refs/heads/main ${head} refs/heads/main ${"0".repeat(40)}\n`);
  assert.equal(pushClean.commitsScanned, 1);
  assert.deepEqual(pushClean.hits, []);

  // A local blocklist in .git/privacy-blocklist.txt catches personal names without touching tracked files.
  writeFileSync(join(dir, ".git", "privacy-blocklist.txt"), "HiddenRealName\n");
  writeFileSync(join(dir, "note.txt"), "authored by HiddenRealName\n");
  execFileSync("git", ["add", "note.txt"], { cwd: dir });
  assert.ok(scanStaged(dir).hits.some((h) => /local blocklist/.test(h)));

  // Exact noreply Co-Authored-By trailers are allowed; non-noreply addresses on those domains stay blocked.
  assert.equal(scanTextForLeaks("msg.txt", "Co-Authored-By: Assistant <noreply@anthropic.com>").length, 0);
  assert.ok(scanTextForLeaks("msg.txt", "contact: person" + "@anthropic.com").some((h) => /non-noreply email/.test(h)));
});

test("no repository file, PDF stream, or HEAD branch commit leaks personal details, emails, or secrets", () => {
  const tree = scanWorkingTree(REPO);
  assert.deepEqual(tree.hits, [], `Working-tree privacy violations:\n${tree.hits.join("\n")}`);
  const history = scanCommits(REPO, ["HEAD"]);
  assert.deepEqual(history.hits, [], `Commit-history privacy violations:\n${history.hits.join("\n")}`);
});

test("every tracked git hook is executable, or a fresh clone on macOS or Linux silently skips it", () => {
  const rows = execFileSync("git", ["ls-files", "-s", ".githooks"], { cwd: REPO, encoding: "utf8" }).trim().split("\n");
  assert.deepEqual(rows.map((r) => r.slice(0, 6) + " " + r.split("\t")[1]), ["100755 .githooks/commit-msg", "100755 .githooks/pre-commit", "100755 .githooks/pre-push"]);
});
