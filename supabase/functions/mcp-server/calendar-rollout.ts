// Shared by the dashboard and MCP. A database row alone cannot enable a host.
export const calendarStaging = (url?: string) =>
  url === "https://staging.mcpemails.com";

export const calendarEnabled = (url?: string, release?: string) =>
  calendarStaging(url) ||
  (url === "https://mcpemails.com" &&
    (release === "pilot" || release === "read" || release === "full"));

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

// Production modes. "read" opens reads and permits a separate Google event
// release. "full" also honours the write switches in the rollout row. The pilot
// requires an explicit workspace list. Google has its own switches in each mode.
export function rolloutMode(url?: string, release?: string) {
  if (calendarStaging(url)) return false;
  if (
    url === "https://mcpemails.com" &&
    (release === "read" || release === "full")
  ) return release;
  return true;
}

export function rolloutPolicy(
  data: Record<string, unknown> | null,
  workspace: string,
  pilot: boolean | "read" | "full" = false,
) {
  const ids = data?.workspace_ids;
  const active = data?.enabled === true && !!workspace &&
    ((pilot !== true && ids === null) ||
      (Array.isArray(ids) && ids.includes(workspace)));
  // Production admits Google only through its own switches, so a copied staging
  // row stays closed. Named workspaces can use it before the general release.
  const named = active && !!pilot && Array.isArray(data.google_workspace_ids) &&
    data.google_workspace_ids.includes(workspace);
  const googleApproved = active && !!pilot &&
    (named || data.google_open === true);
  const released = (provider: string) =>
    !pilot || provider !== "google" || googleApproved;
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
  const googleOnly = pilot === "read" && !named;
  const writes = data?.writes === true && calendarProviders.length > 0 &&
    (!googleOnly || (data.google_event_writes === true && googleApproved &&
      calendarProviders.includes("google")));
  return {
    calendarProviders,
    contactProviders,
    // These workspaces need no separate early access decision.
    googleApproved,
    // Production requests contacts.readonly only.
    googleContactWrites: !pilot,
    contactWrites: pilot !== "read" && contactProviders.length > 0 &&
      data?.contact_writes === true,
    // Tool discovery needs an aggregate flag. Authorization is per provider.
    writes,
    googleOnly,
    canWriteCalendar: (provider: string) =>
      writes && (!googleOnly || provider === "google"),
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
  pilot: boolean | "read" | "full" = false,
) {
  try {
    // Keep Supabase's generic query builder local to this table. The dashboard
    // and Deno use different versions of the client and a missing table fails closed.
    const table = db.from("calendar_rollout") as PolicyTable;
    // Select every column: naming one that a database does not have yet would
    // fail the whole read and close Microsoft and CalDAV too.
    const { data, error } = await table
      .select("*")
      .eq("id", true).maybeSingle();
    if (!error && data && typeof data === "object") {
      return rolloutPolicy(data as Record<string, unknown>, workspace, pilot);
    }
  } catch {
    // A transport failure is equivalent to a missing policy.
  }
  return rolloutPolicy(null, workspace);
}
