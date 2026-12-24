/* eslint-disable @typescript-eslint/no-explicit-any */

/** Mirror of DAILY_SEND_LIMIT_PER_INBOX in mcp-server/outbound-brakes.ts. */
const DAILY_SEND_LIMIT_PER_INBOX = 500;

export interface SendingBrakes {
  /** The whole workspace is frozen. */
  frozen: boolean;
  /** Inboxes paused after provider refusals. */
  paused: Set<string>;
  /** Room under the rolling daily ceiling, per inbox. */
  leftToday: Map<string, number>;
}

/**
 * What would hold an approved send right now (20261024130000_outbound_abuse_brakes.sql).
 * Read before approving many at once, since the rows would only sit there approved
 * and unsent. The dispatcher is what enforces, so a failed read stops nothing.
 */
export async function sendingBrakes(db: any, workspaceId: string, inboxIds: string[], nowMs = Date.now()): Promise<SendingBrakes> {
  const brakes: SendingBrakes = { frozen: false, paused: new Set(), leftToday: new Map() };
  const { data: workspace } = await db.from('workspaces').select('sends_frozen_at').eq('id', workspaceId).maybeSingle();
  if (workspace?.sends_frozen_at) return { ...brakes, frozen: true };
  await Promise.all(inboxIds.map(async (inboxId) => {
    const [{ data: brake }, { data: sent }] = await Promise.all([
      db.from('inbox_send_brakes').select('refusal_pause_until').eq('inbox_id', inboxId).maybeSingle(),
      // At most one row per send, under the 500 ceiling, so 1000 rows are plenty.
      db.from('outbound_send_events').select('messages').eq('inbox_id', inboxId).eq('kind', 'message')
        .gt('created_at', new Date(nowMs - 24 * 60 * 60 * 1000).toISOString()).limit(1000),
    ]);
    if (brake?.refusal_pause_until && Date.parse(brake.refusal_pause_until) > nowMs) brakes.paused.add(inboxId);
    const used = (sent ?? []).reduce((sum: number, row: any) => sum + (Number(row.messages) || 0), 0);
    brakes.leftToday.set(inboxId, Math.max(0, DAILY_SEND_LIMIT_PER_INBOX - used));
  }));
  return brakes;
}
