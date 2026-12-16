// Shared by the dashboard and MCP. A database row alone cannot enable a host.
export const calendarStaging = (url?: string) =>
  url === "https://staging.mcpemails.com";

export const calendarEnabled = (url?: string, release?: string) =>
  calendarStaging(url) ||
  (url === "https://mcpemails.com" && release === "pilot");

const calendars = [
  "graph",
  "google",
  "icloud",
  "migadu",
  "fastmail",
  "mailbox",
  "zoho",
  "custom",
];
const contacts = ["google", "graph", "carddav"];

export function davProvider(host: string) {
  switch (host.toLowerCase().replace(/\.$/, "")) {
    case "cdav.migadu.com":
      return "migadu";
    case "caldav.icloud.com":
      return "icloud";
    case "caldav.fastmail.com":
      return "fastmail";
    case "caldav.mailbox.org":
    case "dav.mailbox.org":
      return "mailbox";
  }
  if (/^p\d{1,4}-caldav\.icloud\.com\.?$/i.test(host)) return "icloud";
  if (/^calendar\.zoho\.(com|eu|in|com\.au|jp|ca|com\.cn|sa)\.?$/i.test(host)) {
    return "zoho";
  }
  return "custom";
}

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
  const calendarProviders = active
    ? allowed(data.calendar_providers, calendars)
    : [];
  const contactProviders = active
    ? allowed(data.contact_providers, contacts)
    : [];
  if (contactProviders.length && data?.contact_imports === true) {
    contactProviders.push("vcf");
  }
  return {
    calendarProviders,
    contactProviders,
    contactWrites: contactProviders.length > 0 && data?.contact_writes === true,
    writes: calendarProviders.length > 0 && data?.writes === true,
    contact: (provider: string) => contactProviders.includes(provider),
    calendar(provider: string, account: string) {
      if (provider === "caldav") {
        const host = account?.split(" · ").at(-1);
        return !!host && account.includes(" · ") &&
          calendarProviders.includes(davProvider(host));
      }
      return (provider === "google" || provider === "graph") &&
        calendarProviders.includes(provider);
    },
  };
}

export type Rollout = ReturnType<typeof rolloutPolicy>;

// Deliberately no cache. A paused provider must stop serving even a previously
// listed tool. Failed reads return no permissions, leaving email unaffected.
type Database = { from(table: "calendar_rollout"): unknown };
type PolicyTable = {
  select(columns: string): {
    eq(key: "id", value: true): {
      maybeSingle(): PromiseLike<{ data: unknown; error: unknown }>;
    };
  };
};

export async function getRollout(
  db: Database,
  workspace: string,
  pilot = false,
) {
  try {
    // Keep Supabase's generic query builder local to this table. The dashboard
    // and Deno use different versions of the client and a missing table fails closed.
    const table = db.from("calendar_rollout") as PolicyTable;
    const { data, error } = await table
      .select(
        "enabled,calendar_providers,contact_providers,contact_imports,contact_writes,writes,workspace_ids",
      )
      .eq("id", true).maybeSingle();
    if (!error && data && typeof data === "object") {
      const row = data as Record<string, unknown>;
      // The original staging migration admits all workspaces. Never inherit
      // that default on production, including after restoring a snapshot.
      if (pilot && !Array.isArray(row.workspace_ids)) {
        return rolloutPolicy(null, workspace);
      }
      return rolloutPolicy(row, workspace);
    }
  } catch {
    // A transport failure is equivalent to a missing policy.
  }
  return rolloutPolicy(null, workspace);
}
