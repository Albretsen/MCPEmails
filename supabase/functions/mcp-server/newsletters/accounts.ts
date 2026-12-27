/** Connected platform accounts: connecting, settings, and which AI app may use which. */
import { LIMITS } from "./contract.ts";
import type { ListInfo, PlatformClient, PlatformId, PlatformSecret } from "./contract.ts";
import type { AccountView, Answer, ConnectionView, Deps, Person, SettingsChange } from "./core.ts";
import { normaliseColor } from "./layout.ts";
import { revoke } from "./platforms/oauth.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import { validZone } from "./schedule-time.ts";
import { guarded, lookOf, no } from "./state.ts";
import { audit, connectionById, type ConnectionRow, connectionsOf, many, one, openSecret, StoreError } from "./store.ts";

/** Lists and sizes older than this are read again before an AI app gets them. */
const FRESH_MS = 10 * 60_000;

export const manages = (person: Person) => person.role === "owner" || person.role === "admin";

function accountView(policy: NewsletterPolicy, row: ConnectionRow): AccountView {
  return {
    id: row.id,
    platform: { key: row.platform, name: PLATFORM_INFO[row.platform].name },
    accountName: row.account_name,
    status: row.status,
    canSchedule: row.can_schedule,
    schedulingBlockedBy: !policy.scheduling ? "switched_off" : row.platform_can_schedule === false ? "platform_plan" : null,
    timeZone: row.time_zone,
    lists: row.overview?.lists ?? [],
    senders: row.overview?.senders ?? [],
    overviewAt: row.overview_at,
  };
}

async function connectionView(deps: Deps, policy: NewsletterPolicy, row: ConnectionRow): Promise<ConnectionView> {
  const [access, scheduled] = await Promise.all([
    many<{ api_key_id: string; allowed: boolean }>(deps.db.from("newsletter_access").select("api_key_id,allowed").eq("connection_id", row.id)),
    many<{ id: string }>(deps.db.from("newsletters").select("id").eq("connection_id", row.id).eq("status", "scheduled")),
  ]);
  return {
    ...accountView(policy, row),
    planName: row.platform_plan,
    look: lookOf(row),
    newApps: row.new_apps,
    access: Object.fromEntries(access.map((a) => [a.api_key_id, a.allowed])),
    scheduledCount: scheduled.length,
    connectedAt: row.created_at,
  };
}

/** What is stored about every account of a workspace. Asks no platform anything. */
export async function listConnections(deps: Deps, policy: NewsletterPolicy, workspaceId: string): Promise<ConnectionView[]> {
  const rows = await connectionsOf(deps, workspaceId);
  return await Promise.all(rows.map((row) => connectionView(deps, policy, row)));
}

/** Reads what the account holds: names, sizes and senders. Never who is on a list. */
async function readOverview(deps: Deps, client: PlatformClient) {
  const [account, lists, senders, recent] = await Promise.all([
    client.account(), client.lists(), client.senders(), client.recent(LIMITS.recent),
  ]);
  return {
    account,
    change: {
      status: "active" as const,
      platform_can_schedule: account.canSchedule,
      platform_plan: account.planName,
      overview: { lists, senders, recent },
      overview_at: deps.now().toISOString(),
      updated_at: deps.now().toISOString(),
    },
  };
}

/** MailerLite tells its account id only once a newsletter exists there. Until then an account is known by its key. */
const isStandIn = (id: string) => id.startsWith("token-");

/** Whether a stored account is the one this sign-in opens. With a stand-in on either side, their lists tell. */
function sameAccount(stored: ConnectionRow, id: string, lists: ListInfo[]): boolean {
  if (stored.account_id === id) return true;
  if (!isStandIn(stored.account_id) && !isStandIn(id)) return false;
  return (stored.overview?.lists ?? []).some((known) => lists.some((l) => l.id === known.id));
}

/** Checks the sign-in or key with the platform, then stores it. The same account again: a reconnect that keeps everything. */
export async function connectAccount(
  deps: Deps, policy: NewsletterPolicy, person: Person,
  input: {
    platform: PlatformId; secret: PlatformSecret; canSchedule: boolean;
    /** Used when the platform does not tell its own. */
    browserZone?: string;
    /** "Reconnect" on this account. Another account is refused then, never added beside it. */
    renew?: string;
  },
): Promise<Answer<{ id: string; accountName: string; reconnected: boolean }>> {
  if (!manages(person)) return no("not_allowed");
  if (!policy.platforms.includes(input.platform)) return no("not_enabled");
  // Not stored yet, so there is no row to mark: `guarded` only turns the platform's "no" into words.
  const probe = { id: crypto.randomUUID(), platform: input.platform, secret: await deps.encrypt(JSON.stringify(input.secret)) } as ConnectionRow;
  return await guarded<{ id: string; accountName: string; reconnected: boolean }>(deps, probe, async () => {
    const { account, change } = await readOverview(deps, openSecret(deps, input.platform, input.secret));
    const rows = (await connectionsOf(deps, person.workspaceId)).filter((c) => c.platform === input.platform);
    const { lists } = change.overview;
    const target = rows.find((c) => c.id === input.renew);
    if (target && !sameAccount(target, account.id, lists)) {
      // Nothing to compare it with: then the button the person pressed says which account it is.
      const unknown = (isStandIn(target.account_id) || isStandIn(account.id)) && !target.overview?.lists.length;
      if (!unknown) return no("other_account", target.account_name);
    }
    const old = target ?? rows.find((c) => c.account_id === account.id) ?? rows.find((c) => sameAccount(c, account.id, lists));
    const common = { ...change, secret: probe.secret, can_schedule: input.canSchedule, connected_by: person.userId, revision: crypto.randomUUID() };
    if (old) {
      const known = isStandIn(account.id) || rows.some((c) => c.id !== old.id && c.account_id === account.id) ? {} : { account_id: account.id };
      await many(deps.db.from("newsletter_connections").update({ ...common, ...known, account_name: account.name }).eq("id", old.id).select("id"));
      // Look again at everything that could not be followed while the sign-in was dead.
      await many(deps.db.from("newsletters").update({ next_check_at: deps.now().toISOString() })
        .eq("connection_id", old.id).in("status", ["scheduling", "scheduled", "sending", "unknown"]).select("id"));
      await audit(deps, person.workspaceId, person.userId, "newsletter_reconnected", account.name, { platform: input.platform });
      return { ok: true, id: old.id, accountName: account.name, reconnected: true };
    }
    const saved = await one<{ id: string }>(deps.db.from("newsletter_connections").insert({
      ...common,
      workspace_id: person.workspaceId, platform: input.platform, account_id: account.id, account_name: account.name.slice(0, 200) || PLATFORM_INFO[input.platform].name,
      time_zone: validZone(account.timeZone) ?? validZone(input.browserZone) ?? "UTC",
      business_name: account.name.slice(0, 120) || null, postal_address: account.postalAddress?.slice(0, 300) || null,
    }).select("id").single());
    await audit(deps, person.workspaceId, person.userId, "newsletter_connected", account.name, { platform: input.platform });
    return { ok: true, id: saved!.id, accountName: account.name, reconnected: false };
  });
}

/** Ends our access (at the platform too, where it can be ended from here) and removes the account. Drafts and scheduled newsletters stay there. */
export async function disconnectAccount(deps: Deps, person: Person, connectionId: string): Promise<Answer<object>> {
  if (!manages(person)) return no("not_allowed");
  const row = await connectionById(deps, person.workspaceId, connectionId);
  if (!row) return no("not_found");
  try {
    await revoke(row.platform, JSON.parse(await deps.decrypt(row.secret)) as PlatformSecret, { fetch: deps.fetch, env: deps.env });
  } catch {
    // The customer wants us gone. A platform that does not answer must not keep the secret here.
    console.error("[newsletters] could not end access at the platform:", row.platform);
  }
  await many(deps.db.from("newsletter_connections").delete().eq("id", row.id).select("id"));
  await audit(deps, person.workspaceId, person.userId, "newsletter_disconnected", row.account_name, { platform: row.platform });
  return { ok: true };
}

const line = (value: string | undefined, most: number) => value?.replace(/\s+/g, " ").trim().slice(0, most);

export async function saveSettings(
  deps: Deps, policy: NewsletterPolicy, person: Person, connectionId: string, change: SettingsChange,
): Promise<Answer<{ view: ConnectionView }>> {
  if (!manages(person)) return no("not_allowed");
  const row = await connectionById(deps, person.workspaceId, connectionId);
  if (!row) return no("not_found");
  const update: Partial<ConnectionRow> = {};
  if (typeof change.canSchedule === "boolean") update.can_schedule = change.canSchedule;
  if (typeof change.newApps === "boolean") update.new_apps = change.newApps;
  if (change.timeZone !== undefined) {
    const zone = validZone(change.timeZone);
    if (!zone) return no("bad_time", change.timeZone);
    update.time_zone = zone;
  }
  const look = change.look ?? {};
  if (look.businessName !== undefined) update.business_name = line(look.businessName, 120) || null;
  if (look.postalAddress !== undefined) update.postal_address = line(look.postalAddress, 300) || null;
  if (look.reason !== undefined) update.reason = line(look.reason, 300) || null;
  if (look.color !== undefined) {
    if (look.color !== null && !normaliseColor(look.color)) return no("bad_picture", "color");
    update.brand_color = look.color === null ? null : normaliseColor(look.color);
  }
  if (look.logoUrl !== undefined) {
    const url = look.logoUrl?.trim() || null;
    if (url && (!URL.canParse(url) || new URL(url).protocol !== "https:" || url.length > 1000)) return no("bad_picture", "logo");
    update.logo_url = url;
  }
  if (!Object.keys(update).length) return { ok: true, view: await connectionView(deps, policy, row) };
  const saved = await one<ConnectionRow>(deps.db.from("newsletter_connections")
    .update({ ...update, updated_at: deps.now().toISOString() }).eq("id", row.id).select("*").single());
  await audit(deps, person.workspaceId, person.userId, "newsletter_settings_changed", row.account_name, { changed: Object.keys(update) });
  return { ok: true, view: await connectionView(deps, policy, saved!) };
}

/** One AI app's own yes or no. The caller has checked that the key belongs to this workspace. */
export async function setAppAccess(
  deps: Deps, person: Person, connectionId: string, keyId: string, allowed: boolean,
): Promise<Answer<object>> {
  if (!manages(person)) return no("not_allowed");
  const row = await connectionById(deps, person.workspaceId, connectionId);
  if (!row) return no("not_found");
  await many(deps.db.from("newsletter_access").upsert({
    connection_id: row.id, api_key_id: keyId, allowed, changed_by: person.userId, changed_at: deps.now().toISOString(),
  }, { onConflict: "connection_id,api_key_id" }).select("api_key_id"));
  await audit(deps, person.workspaceId, person.userId, "newsletter_access_changed", row.account_name, { key: keyId, allowed });
  return { ok: true };
}

/** Reads lists, senders and plan from the platform again and keeps them. */
export async function renew(deps: Deps, row: ConnectionRow, client: PlatformClient): Promise<ConnectionRow> {
  const { account, change } = await readOverview(deps, client);
  await many(deps.db.from("newsletter_connections").update(change).eq("id", row.id).select("id"));
  if (isStandIn(row.account_id) && !isStandIn(account.id)) {
    // Its real id at last. If that account is connected here a second time, this row keeps its stand-in.
    try {
      await many(deps.db.from("newsletter_connections").update({ account_id: account.id }).eq("id", row.id).select("id"));
      row.account_id = account.id;
    } catch (error) {
      if (!(error instanceof StoreError) || error.code !== "23505") throw error;
    }
  }
  return Object.assign(row, change);
}

export async function refreshAccount(
  deps: Deps, policy: NewsletterPolicy, workspaceId: string, connectionId: string,
): Promise<Answer<{ view: ConnectionView }>> {
  const row = await connectionById(deps, workspaceId, connectionId);
  if (!row) return no("not_found");
  return await guarded(deps, row, async (client) => ({ ok: true, view: await connectionView(deps, policy, await renew(deps, row, client)) }));
}

async function rowsForApp(deps: Deps, workspaceId: string, keyId: string): Promise<ConnectionRow[]> {
  const [rows, access] = await Promise.all([
    connectionsOf(deps, workspaceId),
    many<{ connection_id: string; allowed: boolean }>(deps.db.from("newsletter_access").select("connection_id,allowed").eq("api_key_id", keyId)),
  ]);
  const own = new Map(access.map((a) => [a.connection_id, a.allowed]));
  return rows.filter((row) => own.get(row.id) ?? row.new_apps);
}

/** Decides whether the tools are listed at all, so it asks no platform. */
export async function appHasAccount(deps: Deps, workspaceId: string, keyId: string): Promise<boolean> {
  return (await rowsForApp(deps, workspaceId, keyId)).length > 0;
}

/** The accounts an AI app may use. One that needs a new sign-in is included, so a tool can say so. `fresh` reads old sizes again. */
export async function accountsForApp(
  deps: Deps, policy: NewsletterPolicy, workspaceId: string, keyId: string, options: { fresh?: boolean } = {},
): Promise<AccountView[]> {
  const rows = await rowsForApp(deps, workspaceId, keyId);
  if (options.fresh) {
    await Promise.all(rows.map((row) => {
      const age = row.overview_at ? deps.now().getTime() - Date.parse(row.overview_at) : Infinity;
      // An account that no longer connects is tried again too: maybe the key works once more.
      return age < FRESH_MS && row.status === "active" ? null : guarded(deps, row, async (client) => {
        await renew(deps, row, client);
        return { ok: true };
      });
    }));
  }
  return rows.map((row) => accountView(policy, row));
}
