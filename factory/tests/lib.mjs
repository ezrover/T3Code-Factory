// Shared throwaway-server helpers for Factory tests. Never touches the live ~/.t3 (see run-isolated.sh).
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, cpSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// opts: { t3, port, replaySrc } where replaySrc is the T3 Code checkout's apps/server (read only, copied).
export async function startHarness({ t3: t3rel, port = 3999, replaySrc, extraSettings = {}, scripted = false }) {
  const t3 = resolve(t3rel);
  const root = mkdtempSync(join(tmpdir(), "factory-harness-"));
  const fakeHome = join(root, "home");
  const base = join(root, "base");
  mkdirSync(join(base, "userdata"), { recursive: true });
  mkdirSync(join(base, "workflows"), { recursive: true });
  mkdirSync(fakeHome, { recursive: true });
  const settings = { workflowsEnabled: true, ...extraSettings };
  if (replaySrc) {
    const dest = join(root, "replay");
    mkdirSync(join(dest, "scripts"), { recursive: true });
    cpSync(join(replaySrc, "scripts", "dev-replay-agent.ts"), join(dest, "scripts", "dev-replay-agent.ts"));
    cpSync(join(replaySrc, "scripts", "dev-replay"), join(dest, "scripts", "dev-replay"), { recursive: true });
    if (scripted) {
      // Test-only agent behaviour, patched into the temp copy: verifiers answer with a verdict, authors commit a file.
      const f = join(dest, "scripts", "dev-replay-agent.ts");
      const anchor = "const turns = loadTurns(session.model);";
      const src = readFileSync(f, "utf8");
      if (!src.includes(anchor)) throw new Error("replay agent changed; scripted mode needs a new anchor");
      writeFileSync(f, src.replace(anchor, `{
          const asked = JSON.stringify(params.prompt);
          let reply = asked.includes("Baseline:") ? "Baseline: the checks ran.\\nDone." : "Done.";
          if (asked.includes("independent verifier") && asked.includes("must-fail")) reply = "VERDICT: fail";
          else if (asked.includes("independent verifier")) reply = "Checked the commit.\\nVERDICT: pass";
          else if (asked.includes("self-improvement audit")) {
            if (NodeFS.existsSync(session.cwd + "/slow-audit")) execFileSync("sleep", ["15"]);
            if (asked.includes("APPLY IN PLACE")) {
              reply = "Applied and reported.\\n\`\`\`json\\n" + JSON.stringify({ findings: [
                { fingerprint: "fix-applied", status: "applied", title: "Fix applied", summary: "seen", criterion: "fixed", fileScope: ["one.txt"], checks: [], message: "applied in place" },
                { fingerprint: "fix-needs-approval", status: "proposed", title: "Needs approval", summary: "seen", criterion: "approved", fileScope: ["two.txt"], checks: [], message: "ask owner" },
              ] }) + "\\n\`\`\`";
            } else {
              reply = "Audited.\\n\`\`\`json\\n" + JSON.stringify({ findings: [{ fingerprint: "fix-one", title: "Fix one", summary: "seen", criterion: "one works", fileScope: ["one.txt"], checks: [], message: "write-file:one.txt" }] }) + "\\n\`\`\`";
            }
          }
          else {
            const named = /write-file:([a-z0-9._-]+)/.exec(asked)?.[1];
            if (named) {
              const git = (...a: string[]) => execFileSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=agent", ...a], { cwd: session.cwd });
              NodeFS.appendFileSync(session.cwd + "/" + named, "made by the scripted author\\n");
              git("add", named); git("commit", "-qm", "add " + named);
            }
          }
          send({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: reply } } } });
          return { stopReason: "end_turn" };
        }
        ${anchor}`).replace('import * as NodeFS', 'import { execFileSync } from "node:child_process";\nimport * as NodeFS'));
    }
    const fx = join(replaySrc, "src", "orchestration-v2", "testkit", "fixtures");
    if (existsSync(fx)) cpSync(fx, join(dest, "src", "orchestration-v2", "testkit", "fixtures"), { recursive: true });
    settings.providerInstances = {
      devReplay: { driver: "acpRegistry", displayName: "Replay (dev)", config: { source: "local", commandPath: process.execPath, commandArgs: [join(dest, "scripts", "dev-replay-agent.ts")] } },
    };
  }
  writeFileSync(join(base, "userdata", "settings.json"), JSON.stringify(settings));
  const env = { ...process.env, USERPROFILE: fakeHome, HOME: fakeHome, T3CODE_HOME: base, T3CODE_NO_BROWSER: "1" };
  delete env.T3CODE_WORKFLOWS;
  const warm = spawnSync(process.execPath, [t3, "--version"], { env, encoding: "utf8", timeout: 300000 });
  let log = ""; let server;
  if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) throw new Error(`port ${port} is already in use`);
  const boot = async () => {
    server = spawn(process.execPath, [t3, "serve", "--port", String(port), "--host", "127.0.0.1", "--base-dir", base, "--no-browser"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    server.stdout.on("data", (d) => (log += d));
    server.stderr.on("data", (d) => (log += d));
    for (let i = 0; i < 90; i++) {
      try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.status < 500) break; } catch {}
      await sleep(1000);
    }
  };
  await boot();
  // t3.mjs is a wrapper around the real server binary, so signal the whole process group.
  const killServer = (signal) => { try { process.kill(-server.pid, signal); } catch {} };
  const listening = () => fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false);
  const restart = async () => {
    killServer("SIGKILL");
    await sleep(2500);
    if (await listening()) throw new Error("server still listening after hard kill");
    await boot();
  };
  const cli = (...args) => spawnSync(process.execPath, [t3, ...args, "--base-dir", base], { env, encoding: "utf8", timeout: 120000 });
  const cliIn = (cwd, ...args) => spawnSync(process.execPath, [t3, ...args, "--base-dir", base], { env, cwd, encoding: "utf8", timeout: 120000 });
  return { root, base, port, env, warm: (warm.stdout + warm.stderr).trim(), cli, cliIn, log: () => log, stop: () => killServer("SIGTERM"), restart, t3 };
}
