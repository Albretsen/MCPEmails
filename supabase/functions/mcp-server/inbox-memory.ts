// Both clients use the same validation and encrypted payload. No email data
// is collected implicitly. A saved workflow is inert text, never a cron job.
export type MemoryArgs = Record<string, unknown>;
type Crypt = (text: string) => Promise<string> | string;
export const memoryActions = [
  "start",
  "finish",
  "discard",
  "save",
  "remove",
  "use",
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function shortcut(input: MemoryArgs) {
  const { kind, days } = input;
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (
    !name || name.length > 80 || !query || query.length > 800 ||
    !["document", "workflow"].includes(String(kind)) || typeof kind !== "string"
  ) return null;
  if (
    kind === "document" &&
    (typeof days !== "number" || !Number.isInteger(days) || days < 1 ||
      days > 365)
  ) return null;
  return { kind, name, query, ...(kind === "document" ? { days } : {}) };
}

export async function memoryParams(input: MemoryArgs, encrypt: Crypt) {
  const { action, id } = input;
  if (
    typeof action !== "string" ||
    (action !== "status" && !memoryActions.includes(action))
  ) return null;
  if (id != null && (typeof id !== "string" || !uuid.test(id))) return null;
  if (!id && !["status", "save", "start"].includes(action)) return null;
  const item = action === "save" ? shortcut(input) : null;
  if (action === "save" && !item) return null;
  return {
    p_action: action,
    p_id: id ?? null,
    p_payload: item ? await encrypt(JSON.stringify(item)) : null,
  };
}

type Stored = {
  id: string;
  payload: string;
  created_at: string;
  last_used_at?: string;
};
export async function unpackMemory(row: MemoryArgs, decrypt: Crypt) {
  const shortcuts = await Promise.all(
    (row.shortcuts as Stored[]).map(
      async ({ id, payload, created_at, last_used_at }) => {
        const value = shortcut(JSON.parse(await decrypt(payload)));
        if (!value) throw new Error("Invalid saved shortcut");
        return { id, created_at, last_used_at, ...value };
      },
    ),
  );
  const start = typeof row.started_at === "string" ? row.started_at : null;
  return {
    inbox_id: row.inbox_id,
    finished_at: row.finished_at,
    reviewed_through: row.reviewed_through,
    review_id: row.review_id,
    started_at: start,
    since: start
      ? (row.reviewed_through ??
        new Date(Date.parse(start) - 86400000).toISOString())
      : null,
    shortcuts,
  };
}
