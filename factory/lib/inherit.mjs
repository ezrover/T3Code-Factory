// Agents inherit the starting thread's provider, model and access level (owner decision 2026-12-07).
import { chmodSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { readRows } from "./cli.mjs";

export function inheritFrom(threads, threadId) {
  const t = threads.find((x) => x.threadId === threadId);
  if (!t) throw new Error(`thread ${threadId} was not found; nothing was started`);
  return { provider: t.providerInstanceId, model: t.model, runtimeMode: t.runtimeMode };
}

const threadPayload = async (database, threadId) => {
  const [row] = await readRows(database, "select payload_json from orchestration_v2_projection_threads where thread_id = ?", threadId);
  return row ? JSON.parse(row.payload_json) : null;
};

/**
 * The thread's model options (effort and the like) as `id=value`. The CLI does not report them, so they are read
 * from T3's database. Unreadable means nothing starts: a default effort would not be the owner's.
 */
export async function modelOptionsOf(database, threadId) {
  const selection = (await threadPayload(database, threadId))?.modelSelection;
  if (!selection) throw new Error(`cannot read the model settings of thread ${threadId}; nothing was started`);
  return (selection.options ?? []).map((o) => `${o.id}=${o.value}`);
}

/** The starting thread as T3 stores it. The CLI lists only the project's own threads. */
export async function storedThread(database, threadId) {
  const t = await threadPayload(database, threadId);
  return t && { threadId, title: t.title, providerInstanceId: t.providerInstanceId, model: t.modelSelection?.model, runtimeMode: t.runtimeMode };
}

export const withProjectMode = (settings, projectId, mode) => ({
  ...settings,
  projectSettingsOverrides: { ...settings.projectSettingsOverrides, [projectId]: { ...settings.projectSettingsOverrides?.[projectId], defaultRuntimeMode: mode } },
});

/** Set one project's agent mode in T3 Code's settings.json, in one rename and with the file's own permissions kept. */
export function setProjectMode(file, projectId, mode) {
  const temp = `${file}.factory-${process.pid}.tmp`;
  const next = JSON.stringify(withProjectMode(JSON.parse(readFileSync(file, "utf8")), projectId, mode), null, 2) + "\n";
  try {
    writeFileSync(temp, next, { flag: "wx", mode: 0o600 });
    chmodSync(temp, statSync(file).mode & 0o777);
    renameSync(temp, file);
  } finally { rmSync(temp, { force: true }); }
}
