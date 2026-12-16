import { contactWriteTools, runContactWrite } from "./writes.ts";
import { getRollout, type Rollout } from "../calendar-edge.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptStoredToken, encryptForStorage } from "../storage-crypto.ts";
import { CalendarError, requireValid } from "../calendar/model.ts";
import { neutralizeText } from "../text-safety.ts";
import { type Person, type ProviderName, readDirectory } from "./providers.ts";

type Key = {
  id: string;
  workspace_id: string;
  created_by?: string | null;
  scopes: string[];
};
type Book = {
  id: string;
  provider: ProviderName;
  label: string;
  secret: string;
};
type Source = { id: string; rows: Person[]; partial: boolean };
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const normal = (value: string) =>
  value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const safe = (text: string) =>
  neutralizeText(text).replace(/\s+/g, " ").trim().slice(0, 200);
export const contactTools = contactWriteTools;

export function contactSources(
  scopes: string[],
  args: Record<string, unknown>,
  staging: boolean,
) {
  const source = args.source ?? "all";
  const mail = source !== "address_book" &&
    (scopes.includes("manage:contacts") || scopes.includes("read:email"));
  const directory = staging && source !== "mail";
  if (
    !["all", "mail", "address_book"].includes(String(source)) ||
    typeof source !== "string" ||
    (!mail &&
      (args.inbox_id !== undefined || args.inbox !== undefined ||
        !directory)) ||
    (args.connection_id !== undefined &&
      (!directory || typeof args.connection_id !== "string" ||
        !uuid.test(args.connection_id))) ||
    ((!mail || args.connection_id !== undefined) && !validBookQuery(args.query))
  ) return null;
  return {
    mail,
    directory,
    connection: args.connection_id as string | undefined,
  };
}

async function books(
  db: SupabaseClient,
  key: Key,
  connection?: string,
  listing = false,
  policy?: Rollout,
): Promise<Book[]> {
  if (!key.created_by) return [];
  policy ??= await getRollout(db, key.workspace_id);
  if (!policy.contactProviders.length) return [];
  const filter = { workspace_id: key.workspace_id, user_id: key.created_by };
  const { data: member } = await db.from("workspace_members").select("role")
    .match(filter).maybeSingle();
  if (!member || !["owner", "admin", "member"].includes(member.role)) return [];
  let query = db.from("address_book_connections").select(
    listing ? "id,provider" : "id,provider,label,secret",
  ).match({ ...filter, api_key_id: key.id }).in(
    "provider",
    policy.contactProviders,
  );
  if (connection) query = query.eq("id", connection);
  const { data } = await query.order("id").limit(listing ? 1 : 7);
  return ((data ?? []) as unknown as Book[]).filter((book) =>
    policy.contact(book.provider)
  );
}
export async function hasAddressBook(
  db: SupabaseClient,
  key: Key,
  policy?: Rollout,
) {
  return (await books(db, key, undefined, true, policy)).length > 0;
}

export function matches(
  sources: Source[],
  query: string,
  limit: number,
  resolve: boolean,
  partial: boolean,
) {
  const q = normal(query);
  const candidates = new Map<
    string,
    {
      email: string;
      display_name: string;
      source_ids: string[];
      exact: boolean;
    }
  >();
  let exactSaved = false;
  for (const source of sources) {
    partial ||= source.partial;
    for (const { name, email, saved } of source.rows) {
      if (
        typeof email !== "string" || email.length > 254 ||
        !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)
      ) continue;
      // Search the same visible text that the user sees. A display name
      // that looks like an address cannot redirect an exact address lookup.
      const key = email.toLowerCase(), visible = neutralizeText(name || "");
      const label = normal(visible);
      if (!key.includes(q) && !label.includes(q)) continue;
      const exact = q === key || (!q.includes("@") && q === label);
      const row = candidates.get(key) ??
        {
          email: key,
          display_name: safe(name || ""),
          source_ids: [],
          exact: false,
        };
      if (exact && !row.exact) row.display_name = safe(name || "");
      row.exact ||= exact;
      exactSaved ||= exact && saved !== false &&
        source.id !== "correspondents" &&
        (q === key || visible === name);
      if (!row.source_ids.includes(source.id)) row.source_ids.push(source.id);
      candidates.set(key, row);
    }
  }
  const all = [...candidates.values()].sort((a, b) =>
    Number(b.exact) - Number(a.exact) || a.email.localeCompare(b.email)
  );
  const exact = all.filter((m) => m.exact);
  const resolved = resolve && !partial && exactSaved && exact.length === 1
    ? exact[0].email
    : null;
  return {
    contacts: all.slice(0, limit),
    partial,
    has_more: all.length > limit,
    ...(resolve
      ? { resolved_email: resolved, requires_selection: !resolved }
      : {}),
  };
}

async function readBooks(db: SupabaseClient, saved: Book[], query: string) {
  const selected = saved.slice(0, 6);
  const reads = selected.map(async (book): Promise<Source> => {
    const credentials = JSON.parse(await decryptStoredToken(book.secret));
    const data = await readDirectory(
      book.provider,
      credentials,
      async (refresh) => {
        const { error } = await db.from("address_book_connections").update({
          secret: await encryptForStorage(
            JSON.stringify({ ...credentials, refresh }),
          ),
        }).eq("id", book.id).eq("secret", book.secret);
        requireValid(!error, "Credential rotation failed.");
      },
      undefined,
      query,
    );
    return { id: book.id, ...data };
  });
  const settled = await Promise.allSettled(reads);
  const sources = settled.flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : []
  );
  return {
    selected,
    settled,
    sources,
    partial: saved.length > selected.length || sources.length < selected.length,
  };
}

function validBookQuery(query: unknown): query is string {
  return typeof query === "string" && normal(query).length >= 2 &&
    query.length <= 100 && neutralizeText(query) === query &&
    // deno-lint-ignore no-control-regex
    !/[\u0000-\u001f\u007f]/.test(query);
}

// A mailbox grant alone never authorizes a directory.
export async function searchConnectedBooks(
  db: SupabaseClient,
  key: Key,
  query: string,
  connection?: string,
) {
  const unavailable = {
    contacts: [],
    partial: true,
    resolved_email: null,
    connections: [],
    unavailable: true,
  };
  try {
    const saved = await books(db, key, connection);
    if (!saved.length) return null;
    if (!validBookQuery(query)) return unavailable;
    const { sources, partial, selected, settled } = await readBooks(
      db,
      saved,
      query,
    );
    return {
      ...matches(sources, query, Infinity, true, partial),
      unavailable: !sources.length,
      connections: selected.map((book, i) => {
        const result = settled[i];
        return {
          connection_id: book.id,
          provider: book.provider,
          label: safe(book.label),
          status: result.status === "rejected"
            ? "unavailable"
            : result.value.partial
            ? "partial"
            : "ok",
        };
      }),
    };
  } catch {
    return unavailable;
  }
}

type MailHit = {
  source_ids?: string[];
  inbox_id: string;
  email_address: string;
  display_name: string | null;
  message_count: number;
  last_contacted_at: string;
};

// Retain per-inbox counts and ordering. Append only directory-only addresses,
// before pagination so matches crossing a page boundary are never repeated.
export function mergeContacts(
  mail: MailHit[],
  directory: Awaited<ReturnType<typeof searchConnectedBooks>>,
) {
  if (!directory?.contacts.length) return mail;
  const byEmail = new Map(directory.contacts.map((c) => [c.email, c]));
  const seen = new Set<string>();
  const combined = mail.map((hit) => {
    const email = hit.email_address.toLowerCase();
    seen.add(email);
    const entry = byEmail.get(email);
    return entry
      ? {
        ...hit,
        display_name: entry.display_name || hit.display_name,
        source_ids: [...entry.source_ids, "correspondents"],
      }
      : hit;
  });
  return [
    ...combined,
    ...directory.contacts.filter((c) => !seen.has(c.email)).map((c) => ({
      email_address: c.email,
      display_name: c.display_name || null,
      source_ids: c.source_ids,
      inbox_id: null,
      last_contacted_at: null,
      message_count: 0,
    })),
  ];
}

// Check every mail hit before paging or replacing a sender's display name.
export function contactResolution(
  query: string,
  mail: MailHit[],
  directory: Awaited<ReturnType<typeof searchConnectedBooks>>,
  partial: boolean,
) {
  const candidate = directory?.resolved_email;
  const q = normal(query);
  const conflict = candidate && !q.includes("@") &&
    mail.some((hit) =>
      hit.email_address.toLowerCase() !== candidate &&
      normal(hit.display_name ?? "") === q
    );
  const resolved_email = !partial && candidate && !conflict ? candidate : null;
  return {
    resolved_email,
    requires_selection: !resolved_email,
    connections: directory?.connections ?? [],
  };
}

export async function contactCall(
  db: SupabaseClient,
  key: Key,
  name: string,
  args: unknown,
  app: string,
) {
  try {
    const response = await runContactWrite(db, key, name, args, app);
    return {
      result: { content: [{ type: "text", text: JSON.stringify(response) }] },
      logStatus: "success" as const,
      logErrorCode: null,
    };
  } catch (error) {
    const text = error instanceof CalendarError
      ? error.message
      : "Contact operation failed. Check the selected connections.";
    return {
      result: { content: [{ type: "text", text }], isError: true },
      logStatus: "error" as const,
      logErrorCode: "contacts_error",
    };
  }
}
