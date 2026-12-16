const { spawn, execFileSync } = require("node:child_process");
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const assert = require("node:assert/strict");
const { setTimeout: pause } = require("node:timers/promises");
const app = join(process.env.LOCALAPPDATA, "Programs/t3code/T3 Code (Nightly).exe");
const bin = join(process.env.LOCALAPPDATA, "Programs/t3code/resources/server.asar/apps/server/dist/bin.mjs");
const temp = join(require("node:os").tmpdir(), "agents", "Factory");
mkdirSync(temp, { recursive: true });
const root = mkdtempSync(join(temp, "nightly-")),
  home = join(root, "home"),
  base = join(home, ".t3"),
  proj = join(root, "proj");
for (const path of [join(base, "userdata"), proj, join(root, "rules")]) mkdirSync(path, { recursive: true });
const env = {
  ...process.env,
  HOME: home,
  USERPROFILE: home,
  T3CODE_HOME: base,
  T3CODE_NO_BROWSER: "1",
  ELECTRON_RUN_AS_NODE: "1",
};
delete env.T3CODE_WORKFLOWS;
const opts = { env, windowsHide: true, encoding: "utf8", timeout: 30000, stdio: ["ignore", "pipe", "pipe"] };
const cli = (...args) => execFileSync(app, [bin, ...args, "--base-dir", base], { ...opts, cwd: proj }).trim();
const git = (...args) => execFileSync("git", args, { ...opts, cwd: proj }).trim();
writeFileSync(join(base, "userdata/settings.json"), JSON.stringify({ workflowsEnabled: true }));
writeFileSync(join(root, "rules", "AGENTS.md"), "Test project");
writeFileSync(
  join(proj, ".factory.json"),
  JSON.stringify({
    harness: { agentsRepoPath: join(root, "rules") },
    gates: { approvalThread: true },
    improvement: { enabled: false },
  }),
);
git("init", "-q", "-b", "main");
git("add", ".");
git("-c", "user.email=demo@users.noreply.github.com", "-c", "user.name=Factory", "commit", "-qm", "base");
const install = () => execFileSync(process.execPath, ["factory/install.mjs", "install", "--home", home], opts);
assert.match(install(), /installed:/);
assert.match(install(), /unchanged:/);
const port = 41783;
let log = "";
async function until(fn, timeout = 30000) {
  const end = Date.now() + timeout;
  do {
    let result = await fn();
    if (result) return result;
    await pause(600);
  } while (Date.now() < end);
  throw Error("Timed out: " + fn.toString());
}
(async () => {
  const online = () =>
    fetch("http://127.0.0.1:" + port + "/").then(
      (r) => r.status < 500,
      () => false,
    );
  assert.equal(await online(), false);
  const server = spawn(
    app,
    [bin, "serve", "--port", String(port), "--host", "127.0.0.1", "--no-browser", "--base-dir", base],
    { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  try {
    await until(online);
    console.log("Isolated Nightly server ready", execFileSync(app, [bin, "--version"], opts).trim());
    const pid = cli("project", "add", proj, "--title", "Test").match(/project ([0-9a-f-]{36})/)[1];
    const payload = {
      projectPath: proj,
      projectId: pid,
      goalId: "smoke",
      goal: "Test plan",
      criteria: ["Test"],
      baseBranch: "main",
      packages: [{ id: "pkg-one", title: "Test", message: "Test" }],
      provider: "unconfigured-test-provider",
      model: "showcase",
    };

    for (const [id, changes, expected] of [
      ["blank", { goal: " " }, /empty/],
      ["gap", { criteria: ["First", "Second"] }, /missing criterion.*AC-2/],
    ]) {
      const bad = await until(() => {
        try {
          return cli(
            "workflow",
            "start",
            "factory",
            "--input",
            JSON.stringify({ ...payload, ...changes, goalId: id }),
            "--key",
            id,
          ).match(/^[0-9a-f]{32}/m)[0];
        } catch (error) {
          if (/unknown workflow|workflow .*not found|no workflow named/i.test(String(error.stderr))) return false;
          throw error;
        }
      });
      await until(() => expected.test(cli("workflow", "show", bad)));
      const rejected = JSON.parse(cli("workflow", "show", bad, "--json"));
      assert.ok(!rejected.steps.some((step) => step.name === "register-active-scope"));
      assert.equal(git("branch", "--list", "factory/*"), "");
    }
    console.log("PASS two rejected starts, no project lock or branch");
    const run = cli("workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", "smoke").match(
      /^[0-9a-f]{32}/m,
    )[0];
    const show = () => cli("workflow", "show", run);
    await until(() => {
      const s = show();
      if (/ paused /.test(s)) throw Error(s.slice(0, 450));
      return cli("workflow", "questions", "--kind", "factory.plan").includes(run);
    });
    const logFile = join(proj, "factory/smoke", "run-" + run.slice(0, 16) + ".log");
    assert.match(readFileSync(logFile, "utf8"), /Approval thread failed.*default permission/);
    assert.match(readFileSync(logFile, "utf8"), /Needs you/);
    console.log(
      "PASS missing permission override blocked notification launch, fallback logged, question still available",
    );
    const report = execFileSync(app, [resolve("factory/runs.mjs"), "--t3", bin], opts);
    assert.match(report, /Test plan/);
    cli(
      "workflow",
      "signal",
      JSON.stringify({ choice: "Reject", reason: "Smoke test" }),
      "--run",
      run,
      "--wait",
      "gate-plan",
    );
    await until(() => /stopped/.test(show()));
    const details = JSON.parse(cli("workflow", "show", run, "--json"));
    assert.equal(details.run.runId, run);
    assert.ok(details.steps.some((step) => step.name === "record-plan-decision" && step.status === "completed"));
    const stopped = execFileSync(app, [resolve("factory/runs.mjs"), "--t3", bin], opts);
    assert.match(stopped, /Last confirmed action: record-plan-decision/);
    assert.equal(JSON.parse(cli("thread", "list", "--project", ".", "--json")).length, 0);
    assert.equal(
      JSON.parse(readFileSync(join(proj, "factory/smoke/decision-plan-R1.json"))).record.choice,
      "Reject",
    );
    console.log("PASS install, reinstall, plan, status page, reject, recorded decision, no worker started");
  } finally {
    server.kill();
    writeFileSync(join(root, "server.log"), log);
  }
})().catch((e) => {
  console.error((e.stderr || e.message).toString().slice(0, 600));
  process.exitCode = 1;
});
