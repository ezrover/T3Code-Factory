#!/usr/bin/env node
// Usage: node factory/stop.mjs <goalId> --project <path> [--t3 <t3 binary>] [--base-dir <T3 home>] [--folder <records folder>]
import { resolve } from "node:path";
import { reconcileStop } from "./lib/stop.mjs";
import { outputPath } from "./lib/files.mjs";
import { goalBranch, readSettingsFromDefaultBranch } from "./lib/git.mjs";
import { resolveT3, t3Runner, options, reportFailure } from "./lib/cli.mjs";

try {
  const [goal, ...rest] = process.argv.slice(2);
  const opt = options(rest, ["t3", "project", "folder", "base-dir"]);
  const project = resolve(opt("--project", "."));
  if (goal) goalBranch(goal);
  const t3 = resolveT3(opt("--t3", "t3"));
  if (!goal) { console.error("usage: node factory/stop.mjs <goalId> --project <path> [--t3 <binary>] [--base-dir <dir>] [--folder <records folder; default: factoryFolder from .factory.json>]"); process.exit(2); }
  const runCli = t3Runner(t3, opt("--base-dir"), project);
  const r = await reconcileStop({ runCli, goal, goalDir: () => outputPath(project, opt("--folder") ?? readSettingsFromDefaultBranch(project).factoryFolder, goal) });
  console.log(r.message);
  if (r.stopped.length) console.log(`Marked stopped: ${r.stopped.join(", ")}`);
} catch (error) {
  if (error.workerNotice) console.error(error.workerNotice);
  if (error.stopped?.length) console.error("Updated package records", error.stopped.join(", "));
  reportFailure(error);
}
