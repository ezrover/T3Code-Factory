// F-101/F-103 inside a real T3 server: install, then the factory workflow refuses a committed full-access setting and starts nothing.
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const h = await startHarness({ t3, port: Number(port ?? 3999), replaySrc });
const out = []; const note = (id, ok, d) => out.push({ id, ok, d: String(d).slice(0, 300) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ agents: { permissionMode: "full-access" } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const payload = { projectPath: proj, projectId: pid, goalId: "fa1", goal: "g", criteria: ["c"], baseBranch: "main", packages: [{ id: "pkg-1", title: "P", message: "m" }], provider: "devReplay", model: "showcase" };
  const s = h.cli("workflow", "start", "factory", "--input", JSON.stringify(payload), "--key", "fa1"); await sleep(3500);
  const id = (s.stdout.match(/^[0-9a-f]{32}/m) || [])[0];
  const shown = h.cli("workflow", "show", id).stdout.replace(/\s+/g, " ");
  note("full-access in committed settings: the plan step fails with the exact settings error and the run pauses", /^[0-9a-f]{32} paused/.test(shown) && /agents\.permissionMode: full-access is not accepted/.test(shown), shown);
  note("nothing was created: no goal folder, no goal branch, no thread", !existsSync(join(proj, "factory", "fa1")) && git(proj, "rev-parse", "--verify", "--quiet", "factory/fa1/main").status !== 0 && !/factory:fa1:/.test(h.cliIn(proj, "thread", "list", "--project", ".", "--json").stdout), "");
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
