// Agents inherit the starting thread's provider, model and access level (owner decision 2026-12-07).
export function inheritFrom(threads, threadId) {
  const t = threads.find((x) => x.threadId === threadId);
  if (!t) throw new Error(`thread ${threadId} was not found; nothing was started`);
  return { provider: t.providerInstanceId, model: t.model, runtimeMode: t.runtimeMode };
}

/**
 * The thread's model options (effort and the like) as `id=value`. The CLI does not report them, so they are read,
 * read-only, from T3's database. Unreadable means nothing starts: a default effort would not be the owner's.
 */
export async function modelOptionsOf(database, threadId) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const row = db.prepare("select payload_json from orchestration_v2_projection_threads where thread_id = ?").get(threadId);
    const selection = row && JSON.parse(row.payload_json).modelSelection;
    if (!selection) throw new Error(`cannot read the model settings of thread ${threadId}; nothing was started`);
    return (selection.options ?? []).map((o) => `${o.id}=${o.value}`);
  } finally { db.close(); }
}

/** The starting thread as T3 stores it, read-only. The CLI lists only the project's own threads. */
export async function storedThread(database, threadId) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const row = db.prepare("select payload_json from orchestration_v2_projection_threads where thread_id = ?").get(threadId);
    if (!row) return null;
    const t = JSON.parse(row.payload_json);
    return { threadId, title: t.title, providerInstanceId: t.providerInstanceId, model: t.modelSelection?.model, runtimeMode: t.runtimeMode };
  } finally { db.close(); }
}

export const withProjectMode = (settings, projectId, mode) => ({
  ...settings,
  projectSettingsOverrides: { ...settings.projectSettingsOverrides, [projectId]: { ...settings.projectSettingsOverrides?.[projectId], defaultRuntimeMode: mode } },
});
