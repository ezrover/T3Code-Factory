// Current execution evidence lives outside the source tree. Historical pilot notes stay in STATUS.md.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trimEnd();
const sha = (data) => createHash("sha256").update(data).digest("hex");
function snapshot() {
  const files = git("ls-files", "-co", "--exclude-standard", "-z", "--", "factory", "plan/SPEC.md", ".factory.json").split("\0").filter(Boolean).sort();
  const inputs = files.map((f) => [f, existsSync(join(cwd, f)) ? sha(readFileSync(join(cwd, f))) : "missing"]);
  return { revision: git("rev-parse", "HEAD"), fingerprint: sha(JSON.stringify(inputs)) };
}
const directory = join(tmpdir(), "agents", "Factory", sha(cwd).slice(0, 16));
const file = join(directory, "evidence.json");
const current = snapshot();
if (process.argv.includes("--run")) {
  mkdirSync(directory, { recursive: true });
  const receipt = { ...current, platform: process.platform, started: new Date().toISOString(), results: [] };
  const save = () => {
    const tmp = file + "." + process.pid;
    writeFileSync(tmp, JSON.stringify(receipt, null, 2));
    renameSync(tmp, file);
  };
  save();
  const run = (provider, command, args, limitation, check = () => true) => {
    const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    const output = result.stdout ?? "";
    process.stdout.write(output);
    process.stderr.write(result.stderr ?? result.error?.message ?? "");
    const passed = result.status === 0 && check(output);
    const version = output.match(/Isolated Nightly server ready (t3 v\S+)/)?.[1];
    receipt.results.push({ provider: version ? provider + " " + version : provider, result: passed ? "passed" : "failed", date: new Date().toISOString(), limitation });
    if (!passed) process.exitCode = 1;
    save();
  };
  run("Node " + process.version, process.execPath, ["--test", "factory/tests/unit/*.test.mjs"], "Local unit and adapter tests.");
  if (process.platform === "win32") {
    const sh = join(git("--exec-path"), "..", "..", "..", "bin", "sh.exe");
    run("Replay on T3 Code 0.1.14", sh, ["-l", "factory/tests/run-all.sh"], "Simulated agents and forge.", (out) =>
      new Set([...out.matchAll(/^(in-t3-[\w-]+) exit=0 pass=[1-9]\d* fail=0\r?$/gm)].map(m => m[1])).size === 8 && out.trimEnd().endsWith("FINISHED"));
    if (process.argv.includes("--nightly")) run("T3 Code Nightly", process.execPath, ["factory/tests/nightly.cjs"], "Isolated desktop CLI and gates. No provider call.");
  }
  receipt.finished = new Date().toISOString();
  receipt.stable = JSON.stringify(current) === JSON.stringify(snapshot());
  if (!receipt.stable) process.exitCode = 1;
  save();
}
const evidence = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
console.log("# Factory execution evidence");
if (!evidence) console.log("No run recorded. Run node factory/tests/proof.mjs --run to collect evidence.");
else {
  const matches = evidence.revision === current.revision && evidence.fingerprint === current.fingerprint;
  console.log(evidence.finished && evidence.stable && matches ? "Current inputs" : "Stale or unfinished. Results do not establish current coverage.");
  console.log(evidence.revision, evidence.fingerprint, evidence.platform, evidence.started);
  for (const r of evidence.results) console.log("-", r.date, r.provider, r.result, r.limitation);
}
console.log("Not demonstrated here: live provider limit recovery, live GitHub claims, or execution on other platforms.");
