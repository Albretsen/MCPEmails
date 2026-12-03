/**
 * Release health for the inbox settings side panel. The browser posts one
 * event per panel open, tab view, finished save and failed load to
 * POST /api/analytics/inbox-settings-event; /admin/growth reads them back
 * (growth_inbox_settings_daily / _breakdown).
 *
 * Closed lists only, mirrored by the CHECK constraints in migration
 * 20261203120000_inbox_settings_events.sql. Nothing identifies the inbox.
 */

export const INBOX_SETTINGS_EVENTS = ['panel_opened', 'tab_viewed', 'setting_saved', 'load_failed'] as const;
export type InboxSettingsEvent = (typeof INBOX_SETTINGS_EVENTS)[number];

export const INBOX_SETTINGS_TABS = ['overview', 'sending', 'review', 'access', 'advanced'] as const;
export const INBOX_SETTINGS_SETTINGS = [
  'sender_name', 'signature', 'review_mode', 'visibility', 'workspace_instructions',
  'draft_card', 'instructions', 'folders', 'send_as', 'connection_type',
] as const;
export const INBOX_SETTINGS_LOADS = ['folders', 'send_as', 'instructions', 'workspace_instructions'] as const;

export type InboxSettingsTab = (typeof INBOX_SETTINGS_TABS)[number];
export type InboxSettingsSetting = (typeof INBOX_SETTINGS_SETTINGS)[number];
export type InboxSettingsOutcome = 'success' | 'failure';

export type InboxSettingsEventRow = {
  event: InboxSettingsEvent;
  setting: string | null;
  outcome: InboxSettingsOutcome;
};

/** At most this many rows per workspace per UTC day; the rest are dropped. */
export const INBOX_SETTINGS_DAILY_CAP = 500;

const has = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value);

/** A valid event, or null. Each event takes only the fields it allows. */
export function parseInboxSettingsEvent(body: unknown): InboxSettingsEventRow | null {
  if (!body || typeof body !== 'object') return null;
  const { event, setting, outcome } = body as Record<string, unknown>;
  switch (event) {
    case 'panel_opened':
      return { event, setting: null, outcome: 'success' };
    case 'tab_viewed':
      return has(INBOX_SETTINGS_TABS, setting) ? { event, setting, outcome: 'success' } : null;
    case 'setting_saved':
      if (!has(INBOX_SETTINGS_SETTINGS, setting)) return null;
      if (outcome !== 'success' && outcome !== 'failure') return null;
      return { event, setting, outcome };
    case 'load_failed':
      return has(INBOX_SETTINGS_LOADS, setting) ? { event, setting, outcome: 'failure' } : null;
    default:
      return null;
  }
}

type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: 'inbox_settings_events') => any;
};

export type InboxSettingsEventDeps = {
  userId: () => Promise<string | null>;
  workspaceId: (userId: string) => Promise<string | null>;
  db: () => Db;
  now?: () => Date;
};

/** 204 recorded (or dropped over the cap), 400 invalid, 401 signed out, 500 write failed. */
export async function handleInboxSettingsEventRequest(body: unknown, deps: InboxSettingsEventDeps): Promise<204 | 400 | 401 | 500> {
  const row = parseInboxSettingsEvent(body);
  if (!row) return 400;
  const userId = await deps.userId();
  if (!userId) return 401;
  const workspaceId = await deps.workspaceId(userId);
  if (!workspaceId) return 401;

  const db = deps.db();
  const now = (deps.now ?? (() => new Date()))();
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const { count, error: countError } = await db
    .from('inbox_settings_events')
    .select('id', { count: 'exact', head: true })
    .eq('workspace_id', workspaceId)
    .gte('occurred_at', dayStart);
  if (countError) return 500;
  if ((count ?? 0) >= INBOX_SETTINGS_DAILY_CAP) return 204;

  const { error } = await db.from('inbox_settings_events').insert({
    workspace_id: workspaceId,
    user_id: userId,
    event: row.event,
    setting: row.setting,
    outcome: row.outcome,
  });
  return error ? 500 : 204;
}
