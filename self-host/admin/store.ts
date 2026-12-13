// Data access for the admin: inboxes, API keys, activity and scheduled sends,
// all in the single seeded workspace, exactly as self-host/cli/mcpe.ts does.

import type { RestClient } from "./rest.ts";
import { generateApiKey, hashApiKey, keyPrefix } from "./keys.ts";

export const SEED_WORKSPACE_ID = "00000000-0000-0000-0000-000000000001";
export const SEED_USER_ID = "00000000-0000-0000-0000-000000000001";

export const ALL_SCOPES = [
  "read:email",
  "send:email",
  "manage:folders",
  "delete:email",
  "manage:drafts",
  "manage:contacts",
  "schedule:email",
] as const;

/** The IMAP services the self-host stack accepts (same list as the CLI). */
export const SERVICES = ["generic", "fastmail", "icloud", "yahoo", "zoho", "yandex"] as const;

export interface Inbox {
  id: string;
  email_address: string;
  display_name: string | null;
  service: string | null;
  status: string;
  last_error: string | null;
  imap_host: string | null;
  imap_port: number | null;
  imap_username: string | null;
  smtp_host: string | null;
  smtp_port: number | null;
  created_at: string;
}

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[] | null;
  inbox_ids: string[] | null;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export interface ActivityRow {
  created_at: string;
  tool_name: string;
  status: string;
  error_code: string | null;
  duration_ms: number | null;
  inbox_id: string | null;
  api_key_id: string | null;
}

export interface ScheduledSend {
  id: string;
  inbox_id: string;
  send_at: string;
  status: string;
  sent_at: string | null;
  error_detail: string | null;
  payload: unknown;
  payload_encrypted: boolean;
}

export interface Label {
  id: string;
  label: string;
  /** Disconnected inbox or revoked key: still named in the activity log. */
  gone: boolean;
}

export interface InboxInput {
  email?: string;
  displayName: string | null;
  service: string;
  imapHost: string | null;
  imapPort: number;
  smtpHost: string | null;
  smtpPort: number;
  username: string | null;
  /** Plain app password; null keeps the stored one (edit only). */
  password: string | null;
}

export interface KeyInput {
  name: string;
  scopes: string[];
  /** null = every inbox, including future ones. */
  inboxIds: string[] | null;
  expiresAt: string | null;
}

export interface ActivityFilter {
  inboxId?: string;
  keyId?: string;
  tool?: string;
  status?: "success" | "error";
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOOL_PATTERN = /^[a-z][a-z_]{0,63}$/;

const INBOX_COLUMNS =
  "id,email_address,display_name,service,status,last_error,imap_host,imap_port,imap_username,smtp_host,smtp_port,created_at";
const KEY_COLUMNS = "id,name,key_prefix,scopes,inbox_ids,expires_at,last_used_at,created_at";
const WS = `workspace_id=eq.${SEED_WORKSPACE_ID}`;

export type Encrypt = (plaintext: string) => Promise<string>;

export function createStore(rest: RestClient, encrypt: Encrypt) {
  const active = `${WS}&deleted_at=is.null`;

  function activityQuery(filter: ActivityFilter): string {
    let q = WS;
    if (filter.inboxId && UUID_PATTERN.test(filter.inboxId)) q += `&inbox_id=eq.${filter.inboxId}`;
    if (filter.keyId && UUID_PATTERN.test(filter.keyId)) q += `&api_key_id=eq.${filter.keyId}`;
    if (filter.tool && TOOL_PATTERN.test(filter.tool)) q += `&tool_name=eq.${filter.tool}`;
    if (filter.status === "success") q += "&status=eq.success";
    if (filter.status === "error") q += "&status=neq.success";
    return q;
  }

  return {
    listInboxes: () => rest.request<Inbox[]>(`inboxes?select=${INBOX_COLUMNS}&${active}&order=created_at.asc`),

    async getInbox(id: string): Promise<Inbox | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const rows = await rest.request<Inbox[]>(`inboxes?select=${INBOX_COLUMNS}&id=eq.${id}&${active}`);
      return rows[0] ?? null;
    },

    /** Connects an inbox, or reconnects the same address (upsert, like the CLI). */
    async connectInbox(input: InboxInput & { email: string; password: string }): Promise<void> {
      await rest.request("inboxes?on_conflict=workspace_id,email_address", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          workspace_id: SEED_WORKSPACE_ID,
          provider: "imap",
          service: input.service,
          email_address: input.email,
          display_name: input.displayName,
          imap_host: input.imapHost,
          imap_port: input.imapHost ? input.imapPort : null,
          imap_tls: true,
          imap_username: input.username,
          smtp_host: input.smtpHost,
          smtp_port: input.smtpHost ? input.smtpPort : null,
          smtp_tls: true,
          imap_password: await encrypt(input.password),
          oauth_access_token: null,
          oauth_refresh_token: null,
          oauth_token_expires_at: null,
          oauth_scope: null,
          status: "active",
          last_error: null,
          deleted_at: null,
        }),
      });
    },

    async updateInbox(id: string, input: InboxInput): Promise<Inbox | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const patch: Record<string, unknown> = {
        display_name: input.displayName,
        service: input.service,
        imap_host: input.imapHost,
        imap_port: input.imapHost ? input.imapPort : null,
        imap_username: input.username,
        smtp_host: input.smtpHost,
        smtp_port: input.smtpHost ? input.smtpPort : null,
        // New settings deserve a fresh start: the server sets these again on the next failure.
        status: "active",
        last_error: null,
      };
      if (input.password) patch.imap_password = await encrypt(input.password);
      const rows = await rest.request<Inbox[]>(`inboxes?id=eq.${id}&${active}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return rows[0] ?? null;
    },

    /** Soft delete, as the hosted product does, and erase the stored password. */
    async disconnectInbox(id: string): Promise<Inbox | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const rows = await rest.request<Inbox[]>(`inboxes?id=eq.${id}&${active}`, {
        method: "PATCH",
        body: JSON.stringify({ deleted_at: new Date().toISOString(), status: "disconnected", imap_password: null }),
      });
      return rows[0] ?? null;
    },

    listKeys: () => rest.request<ApiKey[]>(`api_keys?select=${KEY_COLUMNS}&${active}&order=created_at.asc`),

    async getKey(id: string): Promise<ApiKey | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const rows = await rest.request<ApiKey[]>(`api_keys?select=${KEY_COLUMNS}&id=eq.${id}&${active}`);
      return rows[0] ?? null;
    },

    /** Returns the plain key. It is not stored and cannot be read back. */
    async createKey(input: KeyInput): Promise<string> {
      const key = generateApiKey();
      await rest.request("api_keys", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          workspace_id: SEED_WORKSPACE_ID,
          created_by: SEED_USER_ID,
          name: input.name,
          key_prefix: keyPrefix(key),
          key_hash: await hashApiKey(key),
          scopes: input.scopes,
          inbox_ids: input.inboxIds,
          expires_at: input.expiresAt,
        }),
      });
      return key;
    },

    async updateKey(id: string, input: KeyInput): Promise<ApiKey | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const rows = await rest.request<ApiKey[]>(`api_keys?id=eq.${id}&${active}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: input.name,
          scopes: input.scopes,
          inbox_ids: input.inboxIds,
          expires_at: input.expiresAt,
        }),
      });
      return rows[0] ?? null;
    },

    async revokeKey(id: string): Promise<ApiKey | null> {
      if (!UUID_PATTERN.test(id)) return null;
      const rows = await rest.request<ApiKey[]>(`api_keys?id=eq.${id}&${active}`, {
        method: "PATCH",
        body: JSON.stringify({ deleted_at: new Date().toISOString() }),
      });
      return rows[0] ?? null;
    },

    async activity(filter: ActivityFilter, page: number, pageSize: number) {
      const q = activityQuery(filter);
      const [rows, total] = await Promise.all([
        rest.request<ActivityRow[]>(
          `activity_log?select=created_at,tool_name,status,error_code,duration_ms,inbox_id,api_key_id&${q}` +
            `&order=created_at.desc,id.desc&limit=${pageSize}&offset=${(page - 1) * pageSize}`,
        ),
        rest.count(`activity_log?${q}`),
      ]);
      return { rows, total };
    },

    /** Tool names seen in the most recent 1000 calls, for the filter menu. */
    async recentToolNames(): Promise<string[]> {
      const rows = await rest.request<{ tool_name: string }[]>(
        `activity_log?select=tool_name&${WS}&order=created_at.desc&limit=1000`,
      );
      return [...new Set(rows.map((r) => r.tool_name))].sort();
    },

    /** Every inbox and key ever created, so old activity rows keep a name. */
    async labels(): Promise<{ inboxes: Label[]; keys: Label[] }> {
      const [inboxes, keys] = await Promise.all([
        rest.request<{ id: string; email_address: string; deleted_at: string | null }[]>(
          `inboxes?select=id,email_address,deleted_at&${WS}&order=created_at.asc`,
        ),
        rest.request<{ id: string; name: string; deleted_at: string | null }[]>(
          `api_keys?select=id,name,deleted_at&${WS}&order=created_at.asc`,
        ),
      ]);
      return {
        inboxes: inboxes.map((i) => ({ id: i.id, label: i.email_address, gone: !!i.deleted_at })),
        keys: keys.map((k) => ({ id: k.id, label: k.name, gone: !!k.deleted_at })),
      };
    },

    scheduledSends: () =>
      rest.request<ScheduledSend[]>(
        `scheduled_sends?select=id,inbox_id,send_at,status,sent_at,error_detail,payload,payload_encrypted&${WS}` +
          `&order=send_at.desc&limit=100`,
      ),
  };
}

export type Store = ReturnType<typeof createStore>;
