// Stop all reconciliation (F-206): after a cancel, list the Factory's threads still running and mark packages stopped.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { stillRunning } from "./agents.mjs";
import { outputPath } from "./files.mjs";

/** Mark every non-final WorkPackage record stopped (records only; branches and commits are untouched). */
export function markPackagesStopped(goalDir, errors = null) {
  const changed = [];
  if (!existsSync(goalDir)) return changed;
  for (const f of readdirSync(goalDir).filter((x) => /^pkg-.*-(c\d+)?r\d+\.json$/.test(x))) {
    try {
      const p = outputPath(goalDir, f);
      const rec = JSON.parse(readFileSync(p, "utf8"));
      if (rec.type !== "WorkPackage" || ["done", "stopped", "verified", "incomplete"].includes(rec.record.status)) continue;
      rec.record.status = "stopped";
      writeFileSync(p, JSON.stringify(rec, null, 2) + "\n");
      changed.push(f);
    } catch (error) { if (!errors) throw error; errors.push(`Could not update ${f}. ${error.message}`); }
  }
  return changed;
}

/** Report for the owner: threads to stop by hand (no stock interrupt route, PRD row 17) and packages marked stopped. */
export async function reconcileStop({ runCli, goal, goalDir }) {
  const errors = [];
  let running, stopped = [];
  try { running = await stillRunning(runCli, goal); }
  catch (error) { errors.push(`Could not check running threads. Inspect them in T3 Code. ${error.message}`); }
  try { stopped = markPackagesStopped(typeof goalDir === "function" ? goalDir() : goalDir, errors); }
  catch (error) { errors.push(`Could not read the goal folder. ${error.message}`); }
  const message = !running ? "" : running.length ? `Stop these ${running.length} thread(s) yourself in T3 Code: ${running.map((t) => t.threadId).join(", ")}.` : "No Factory thread is still running.";
  if (errors.length) throw Object.assign(new Error([...errors, stopped.length ? `Marked stopped: ${stopped.join(", ")}` : ""].filter(Boolean).join("\n")), { running, stopped, workerNotice: message });
  return { running, stopped, message };
}
