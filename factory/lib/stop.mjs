// Stop all reconciliation (F-206): after a cancel, list the Factory's threads still running and mark packages stopped.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stillRunning } from "./agents.mjs";

/** Mark every non-final WorkPackage record stopped (records only; branches and commits are untouched). */
export function markPackagesStopped(goalDir) {
  const changed = [];
  if (!existsSync(goalDir)) return changed;
  for (const f of readdirSync(goalDir).filter((x) => /^pkg-.*-(c\d+)?r\d+\.json$/.test(x) && !/(candidate|evidence|verification)/.test(x))) {
    const p = join(goalDir, f); const rec = JSON.parse(readFileSync(p, "utf8"));
    if (rec.type === "WorkPackage" && !["done", "stopped", "verified"].includes(rec.record.status)) { rec.record.status = "stopped"; writeFileSync(p, JSON.stringify(rec, null, 2) + "\n"); changed.push(f); }
  }
  return changed;
}

/** Report for the owner: threads to stop by hand (no stock interrupt route, PRD row 17) and packages marked stopped. */
export async function reconcileStop({ runCli, goal, goalDir }) {
  const running = await stillRunning(runCli, goal);
  const stopped = markPackagesStopped(goalDir);
  return { running, stopped, message: running.length ? `Stop these ${running.length} thread(s) yourself in T3 Code: ${running.map((t) => t.threadId).join(", ")}.` : "No Factory thread is still running." };
}
