// Shared between the dashboard and MCP. Only canonical application origins
// may expose address books. No request header can opt in another host.
export const contactHost = (url?: string) =>
  url === "https://mcpemails.com" || url === "https://staging.mcpemails.com";

const contacts = ["google", "graph", "carddav"];

function allowed(raw: unknown, names: string[]) {
  return Array.isArray(raw) && raw.every((name) => names.includes(name))
    ? names.filter((name) => raw.includes(name))
    : [];
}

export function rolloutPolicy(
  data: Record<string, unknown> | null,
  workspace: string,
) {
  const ids = data?.workspace_ids;
  const active = data?.enabled === true && !!workspace &&
    (ids === null || (Array.isArray(ids) && ids.includes(workspace)));
  const contactProviders = active
    ? allowed(data.contact_providers, contacts)
    : [];
  if (contactProviders.length && data?.contact_imports === true) {
    contactProviders.push("vcf");
  }
  return {
    contactProviders,
    contactWrites: contactProviders.length > 0 && data?.contact_writes === true,
    contact: (provider: string) => contactProviders.includes(provider),
  };
}

export type Rollout = ReturnType<typeof rolloutPolicy>;

// Deliberately no cache. A paused provider must stop serving even a previously
// listed tool. Failed reads return no permissions, leaving email unaffected.
type Database = { from(table: "contact_rollout"): unknown };
type PolicyTable = {
  select(columns: string): {
    eq(key: "id", value: true): {
      maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

export async function getRollout(db: Database, workspace: string) {
  try {
    // Keep Supabase's generic query builder local to this table. The dashboard
    // and Deno use different versions of the client and a missing table fails closed.
    const table = db.from("contact_rollout") as PolicyTable;
    const { data, error } = await table
      .select(
        "enabled,contact_providers,contact_imports,contact_writes,workspace_ids",
      )
      .eq("id", true).maybeSingle();
    if (!error && data && typeof data === "object") {
      return rolloutPolicy(data as Record<string, unknown>, workspace);
    }
  } catch {
    // A transport failure is equivalent to a missing policy.
  }
  return rolloutPolicy(null, workspace);
}
