// F-807/F-801/F-802: webhook trigger resolves a stored template, needs a valid standing approval, skips while a goal is active; then reaches the plan gate.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { startHarness, sleep } from "./lib.mjs";
import { install } from "./factory-src/install.mjs";
const [t3, port, replaySrc] = process.argv.slice(2);
const P = Number(port ?? 3999);
const h = await startHarness({ t3, port: P, replaySrc });
const out = []; const note = (id, ok, d) => out.push({ id, ok, d: String(d).slice(0, 300) });
const git = (cwd, ...a) => spawnSync("git", ["-c", "user.email=a@b.c", "-c", "user.name=x", ...a], { cwd, encoding: "utf8" });
try {
  const proj = join(h.root, "proj"); mkdirSync(join(proj, "factory"), { recursive: true });
  const agents = join(h.root, "agents"); mkdirSync(agents); writeFileSync(join(agents, "CLAUDE.md"), "r");
  git(proj, "init", "-q", "-b", "main"); writeFileSync(join(proj, ".factory.json"), JSON.stringify({ limits: { approvalDays: 7 }, harness: { agentsRepoPath: agents } })); writeFileSync(join(proj, "a.txt"), "1");
  git(proj, "add", "."); git(proj, "commit", "-qm", "i");
  const pid = (h.cli("project", "add", proj, "--title", "p").stdout.match(/project ([0-9a-f-]{36})/) || [])[1];
  install({ dir: join(h.base, "workflows") }); await sleep(5000);
  const tpl = { projectPath: proj, projectId: pid, goal: "Nightly", criteria: ["c"], baseBranch: "main", packages: [{ id: "pkg-1", title: "P1", message: "m" }], provider: "devReplay", model: "showcase", fileScope: ["src/"], templateHash: "h1" };
  h.cli("workflow", "store", "set", "factory/templates/nightly", JSON.stringify(JSON.stringify(tpl)));
  const hooks = h.cli("workflow", "hooks").stdout; note("hooks listed", /factory/.test(hooks), hooks);
  const path = (hooks.match(/\/[^\s]*hooks?[^\s]*/) || hooks.match(/\/[^\s]+/) || [])[0];
  const post = async () => { const r = await fetch(`http://127.0.0.1:${P}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ template: "nightly" }) }); return r.status; };
  note("hook path found", !!path, path);
  const s1 = await post(); await sleep(3500);
  const list1 = h.cli("workflow", "list").stdout;
  note("F-802 no standing approval: the hook run is skipped, no Factory run starts", !/waiting\s+factory/.test(list1) && /needs approval/.test(h.cli("workflow", "list", "--status", "skipped").stdout + list1), `${s1} ${list1}`);
  const ap = spawnSync(process.execPath, [join(process.cwd(), "factory-src", "approve.mjs"), "nightly", "--t3", h.t3, "--base-dir", h.base], { env: h.env, encoding: "utf8", timeout: 200000 });
  note("approve.mjs records a standing approval and reports the configured lifetime", ap.status === 0 && /Approved "nightly" for 7 days/.test(ap.stdout), ap.stdout + ap.stderr);
  await post(); await sleep(6000);
  const list2 = h.cli("workflow", "list").stdout;
  note("F-807.S1 with approval the hook reaches the Factory plan step (a plan gate waits)", /factory\.plan/.test(h.cli("workflow", "questions", "--kind", "factory.plan").stdout), list2);
  // F-801.S1: the first Factory (still at its plan gate) is listed in factory/active; a second start in the project is skipped by the trigger.
  const active = h.cli("workflow", "store", "list", "factory/active").stdout;
  note("a running Factory registers its file scope in factory/active", /src/.test(active), active);
  await post(); await sleep(3500);
  const skipped = h.cli("workflow", "list", "--status", "skipped").stdout;
  const factoryRuns = h.cli("workflow", "list").stdout.split(String.fromCharCode(10)).filter((l) => /\sfactory\s/.test(l) && /waiting|running/.test(l)).length;
  note("F-801.S1 the second hook run is skipped because a goal is active, and no second Factory starts", /another goal is active in this project/.test(skipped) && factoryRuns === 1, skipped + " | factory runs " + factoryRuns);
  // The daily trigger, started by hand: it must accept the approval approve.mjs wrote (same hash) and only then stop on the active goal.
  h.cli("workflow", "store", "set", "factory/recurring", JSON.stringify("nightly"));
  const st = h.cli("workflow", "start", "factory-recurring", "--input", JSON.stringify({ scheduledAt: new Date().toISOString() }), "--key", "rec1");
  await sleep(6000);
  const rec = h.cli("workflow", "list", "--status", "skipped").stdout.split(String.fromCharCode(10)).filter((l) => /factory-recurring/.test(l)).join(" ");
  note("the recurring trigger accepts the same approval and skips only for the active goal", /another goal is active in this project/.test(rec), rec || st.stdout + st.stderr);
  // An approval that stopped being valid is removed, so restoring the old template does not bring it back.
  h.cli("workflow", "store", "set", "factory/templates/nightly", JSON.stringify(JSON.stringify({ ...tpl, goal: "Changed" })));
  await post(); await sleep(4000);
  const left = h.cli("workflow", "store", "list", "factory/approvals").stdout;
  note("a changed template deletes the standing approval", !/nightly/.test(left), left);
} finally { h.stop(); }
console.log(JSON.stringify(out, null, 2));
if (out.some((o) => !o.ok)) process.exit(1);
