// Shared by the dashboard and MCP. A database row alone cannot enable a host.
export const calendarStaging = (url?: string) =>
  url === "https://staging.mcpemails.com";

export const calendarEnabled = (url?: string, release?: string) =>
  calendarStaging(url) ||
  (url === "https://mcpemails.com" &&
    (release === "pilot" || release === "read"));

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

// Production reads can be opened to all workspaces without admitting Google,
// imports or mutations. The pilot still requires an explicit workspace list.
export function rolloutMode(url?: string, release?: string) {
  if (calendarStaging(url)) return false;
  if (url === "https://mcpemails.com" && release === "read") return "read";
  return true;
}

export function rolloutPolicy(
  data: Record<string, unknown> | null,
  workspace: string,
  pilot: boolean | "read" = false,
) {
  const ids = data?.workspace_ids;
  const active = data?.enabled === true && !!workspace &&
    ((pilot !== true && ids === null) ||
      (Array.isArray(ids) && ids.includes(workspace)));
  // Keep Google out of the production pilot even if a staging row is copied.
  const released = (provider: string) => !pilot || provider !== "google";
  const calendarProviders = active
    ? allowed(data.calendar_providers, calendars).filter(released)
    : [];
  const contactProviders = active
    ? allowed(data.contact_providers, contacts).filter(released)
    : [];
  if (
    pilot !== "read" && contactProviders.length &&
    data?.contact_imports === true
  ) {
    contactProviders.push("vcf");
  }
  return {
    calendarProviders,
    contactProviders,
    contactWrites: pilot !== "read" && contactProviders.length > 0 &&
      data?.contact_writes === true,
    writes: pilot !== "read" && calendarProviders.length > 0 &&
      data?.writes === true,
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
  pilot: boolean | "read" = false,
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
      return rolloutPolicy(data as Record<string, unknown>, workspace, pilot);
    }
  } catch {
    // A transport failure is equivalent to a missing policy.
  }
  return rolloutPolicy(null, workspace);
}
