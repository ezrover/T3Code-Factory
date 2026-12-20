import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, symlinkSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { install } from "../../install.mjs";
import { packageCriteria } from "../../lib/pipeline.mjs";
import { checkedLaunch, modeProblem } from "../../lib/schedule.mjs";
import { DatabaseSync } from "node:sqlite";
import { validateRecord, isId } from "../../lib/records.mjs";
import { parsePackages } from "../../lib/roles.mjs";
import { tryParseMonitorFindings } from "../../lib/monitor.mjs";
import { reconcileStop } from "../../lib/stop.mjs";
import { collectEvidence, MB } from "../../lib/evidence.mjs";
import { saveRecords } from "../../lib/delivery.mjs";
import { git, removeGoalBranches } from "../../lib/git.mjs";
import { ghForge } from "../../lib/forge.mjs";
import { openDraftPullRequest } from "../../lib/merge.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "fac-recovery-"));

test("F-201 F-708 offline goal checks run without a project, settings or T3 Code", () => {
  const dir = scratch(), file = join(dir, "goal.json");
  const command = fileURLToPath(new URL("../../start.mjs", import.meta.url));
  const goal = { projectPath: join(dir, "project"), projectId: "p", goalId: "demo", goal: "Build", baseBranch: "main", criteria: ["A", "B"],
    packages: [{ id: "pkg-b", message: "Build B", title: "B", dependencies: ["pkg-a"] }, { id: "pkg-a", message: "Build A", title: "A" }] };
  const check = () => {
    writeFileSync(file, JSON.stringify(goal));
    return spawnSync(process.execPath, [command, file, "--check", "--t3", join(dir, "missing")], { encoding: "utf8", env: { ...process.env, T3CODE_HOME: dir } });
  };
  const first = check();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /pkg-a -> AC-1\s+pkg-b -> AC-2/);
  goal.packages.pop();
  assert.match(check().stderr, /unknown package/);
  goal.packages[0].dependencies = [];
  const gap = check();
  assert.equal(gap.status, 1);
  assert.match(gap.stderr, /AC-2/);
  assert.deepEqual(readdirSync(dir), ["goal.json"]);
});

test("F-704 failed or ambiguous GitHub checks never authorize a second PR", async () => {
  const pushed = { ref: "refs/heads/factory/demo/main", tip: "a".repeat(40) };
  const match = { url: "https://forge.invalid/pr/1", isDraft: true, baseRefName: "main", headRefOid: pushed.tip };
  let creates = 0;
  const run = (error, response) => {
    const forge = ghForge(".", (_cmd, _args, _opts, done) => done(error, response, ""));
    forge.createPullRequest = () => { creates++; throw new Error("unexpected creation"); };
    return openDraftPullRequest({ forge, pushApproved: true, pushed, base: "main" });
  };
  await assert.rejects(run(new Error("offline"), ""), /offline/);
  await assert.rejects(run(null, "broken"), SyntaxError);
  for (const rows of [[{ ...match, baseRefName: "other" }], [{ ...match, headRefOid: "b".repeat(40) }], [match, match]]) {
    await assert.rejects(run(null, JSON.stringify(rows)), /uniquely match/);
  }
  assert.equal((await run(null, JSON.stringify([match]))).url, match.url);
  const request = { head: "factory/demo/main", base: "main", tip: pushed.tip, marker: "operation-tag", repository: "example/demo" };
  const lookup = (patch) => ghForge(".", (_cmd, args, _opts, done) => {
    assert.equal(args[args.indexOf("-R") + 1], "example/demo");
    done(null, JSON.stringify([{ ...match, body: request.marker, headRefName: request.head, isCrossRepository: false, ...patch }]), "");
  }).findPullRequest(request);
  assert.equal((await lookup({})).url, match.url);
  for (const patch of [{ body: "" }, { headRefName: "elsewhere" }, { isCrossRepository: true }]) {
    await assert.rejects(lookup(patch), /marker or repository/);
  }
  assert.equal(creates, 0);
});

test("F-708 implicit criteria follow dependency order and explicit gaps fail", () => {
  const packages = [{ id: "pkg-b", dependencies: ["pkg-a"] }, { id: "pkg-a" }];
  assert.deepEqual([...packageCriteria(packages, ["A", "B"])], [["pkg-a", "AC-1"], ["pkg-b", "AC-2"]]);
  packages[0].criterion = "AC-1";
  assert.throws(() => packageCriteria(packages, ["A", "B"]), /missing criterion.*AC-2/);
});

test("F-111 cleanup preserves the audit history after deleting a merged branch", () => {
  const repo = scratch();
  git(repo, "init", "-q", "-b", "main");
  git(repo, "-c", "user.name=Factory", "-c", "user.email=demo@users.noreply.github.com", "commit", "--allow-empty", "-qm", "base");
  git(repo, "branch", "factory/demo/main");
  mkdirSync(join(repo, "records", "demo"), { recursive: true });
  writeFileSync(join(repo, "records", "demo", "report"), "accepted");
  saveRecords({ repo, folder: "records", goal: "demo", baseBranch: "main", message: "done" });
  assert.deepEqual(removeGoalBranches(repo, "demo", { base: "main" }).removed, ["factory/demo/main"]);
  assert.equal(git(repo, "show", "refs/factory/demo/records:records/demo/report"), "accepted");
});

test("F-206 stop reports partial failure and updates valid packages even with an empty server reply", async () => {
  const goalDir = scratch(), good = join(goalDir, "pkg-evidence-c2r1.json");
  writeFileSync(good, JSON.stringify({ type: "WorkPackage", record: { status: "running" } }));
  writeFileSync(join(goalDir, "pkg-bad-r1.json"), "{");
  await assert.rejects(reconcileStop({ runCli: async () => "", goal: "demo", goalDir }), /Could not check running threads[\s\S]*pkg-bad-r1[\s\S]*Marked stopped/);
  assert.equal(JSON.parse(readFileSync(good)).record.status, "stopped");
});

test("F-105 record types, retry IDs, secret assignments and criterion IDs are validated", () => {
  assert.throws(() => validateRecord("constructor", {}), /unknown record/);
  const req = { id: "FR-1", kind: "functional", text: "works", criteria: ["bad"] };
  assert.throws(() => validateRecord("Requirement", req), /criterion/);
  assert.throws(() => validateRecord("Requirement", { ...req, criteria: ["AC-1"], text: "password=" + "example" }), /secret/);
  assert.ok(isId("verificationId", "ver-pkg-" + "a".repeat(31) + "-c10r10-1"));
});

test("F-906 prompt examples and invalid findings never count as answers", () => {
  const block = (data) => "```json\n" + JSON.stringify(data) + "\n```";
  const prompt = "[user]\n" + block({ findings: [] });
  assert.equal(tryParseMonitorFindings(prompt + "\n[assistant]\n").ok, false);
  assert.equal(tryParseMonitorFindings("[assistant]\n" + block({ findings: [{}] })).ok, false);
  const mixed = block({ findings: [{ fingerprint: "known-bug" }, {}] });
  assert.equal(tryParseMonitorFindings("[assistant]\n" + mixed, { knownFingerprints: ["known-bug"] }).ok, false);
  assert.equal(tryParseMonitorFindings("[assistant]\n" + block({ findings: [] })).ok, true);
  assert.throws(() => parsePackages("[user]\n" + block({ packages: [{ id: "pkg-a", title: "a", message: "a" }] })), /no json block/);
});

test("F-204 changed project permissions and a separate reviewer checkout are checked at launch", async () => {
  const home = scratch(), projectPath = scratch(), dir = join(home, "userdata");
  mkdirSync(dir);
  const db = new DatabaseSync(join(dir, "statev2.sqlite"));
  db.exec("create table projection_projects(project_id text, workspace_root text, deleted_at text)");
  db.prepare("insert into projection_projects values (?, ?, null)").run("reviewer", projectPath);
  db.close();
  const set = (mode) => writeFileSync(join(dir, "settings.json"), JSON.stringify({ projectSettingsOverrides: { p: { defaultRuntimeMode: mode }, reviewer: { defaultRuntimeMode: "full-access" } } }));
  let launches = 0;
  const run = async () => ++launches;
  const start = checkedLaunch(run, { home, projectId: "p", approved: "auto" });
  const args = ["thread", "start", "."];
  set("auto");
  await start(args);
  set("full-access");
  await assert.rejects(start(args), /full access/);
  set(undefined);
  await assert.rejects(start(args), /default permission/);
  await assert.rejects(checkedLaunch(run, { home, projectPath, approved: "auto" })(args), /full access/);
  await assert.rejects(checkedLaunch(run, { home, projectPath, projectId: "p", approved: "auto" })(args), /does not match/);
  assert.equal(launches, 1);
});

test("F-204 a malformed settings file cannot authorize a launch", () => {
  const file = join(scratch(), "settings.json");
  writeFileSync(file, "{");
  assert.match(modeProblem(file, "p", "auto"), /Cannot verify/);
});

test("F-404 evidence cap stops later copies and redirected folders are refused", () => {
  const root = scratch(), outside = scratch(), goalDir = scratch();
  const files = ["large", "small"].map((name) => join(root, name));
  writeFileSync(files[0], "12345"); writeFileSync(files[1], "1");
  assert.deepEqual(collectEvidence({ files, goalDir, maxGoalMB: 4 / MB }).entries.map((e) => e.linked), [true, true]);
  const linked = scratch();
  const redirected = join(scratch(), "redirected");
  symlinkSync(outside, redirected, "junction");
  assert.throws(() => collectEvidence({ goalDir: redirected, files: [] }), /linked output folder/);
  symlinkSync(outside, join(linked, "evidence"), "junction");
  assert.throws(() => collectEvidence({ files, goalDir: linked }), /link/);
  assert.deepEqual(readdirSync(outside), []);
});

test("F-101 install preserves local edits and malformed uninstall arguments cannot select the default home", () => {
  const dir = scratch(), target = join(dir, "factory.ts");
  install({ dir }); writeFileSync(target, "local edit");
  assert.throws(() => install({ dir }), /local changes/);
  const command = fileURLToPath(new URL("../../install.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [command, "uninstall", "--force", "--home"], { encoding: "utf8", env: { ...process.env, T3CODE_WORKFLOWS: dir } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--home/);
  assert.doesNotMatch(result.stderr, /at ModuleJob/);
  assert.equal(readFileSync(target, "utf8"), "local edit");
});

test("F-304 unavailable status server gives a recovery action", () => {
  const command = fileURLToPath(new URL("../../runs.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [command, "--t3", join(scratch(), "missing-cli")], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Check the T3 Code server and run the status command again/);
  assert.equal(result.stdout, "");
});

test("F-206 an unreadable record directory still reports active workers", async () => {
  const runCli = async () => JSON.stringify([{ threadId: "active", title: "[factory:demo:pkg-a:1]", status: "running" }]);
  await assert.rejects(reconcileStop({ runCli, goal: "demo", goalDir: () => { throw new Error("x".repeat(400)); } }),
    error => error.workerNotice?.includes("active"));
});

test("F-708 arrays cannot become package or criterion identifiers", () => {
  for (const pkg of [{ id: ["pkg-a"] }, { id: "pkg-a", criterion: ["AC-1"] }]) {
    assert.throws(() => packageCriteria([pkg], ["first"]), /bad package id|bad criterion/);
  }
});
