import 'server-only';
import {accessStatus,setupProviders} from '../provider-setup.mjs';
import { decryptToken } from '@/lib/crypto';
import { paused, context, connectionSummary, inspectConnection } from './store';
import { probeAfterConsent } from './health.mjs';
import { mayReview } from './permissions.mjs';

export async function calendarData(params = {}) {
  const ctx = await context();
  if (!ctx) return null;
  const { db, owner, keys, operator, rollout } = ctx;

  const {data: records, error} = await db.from('calendar_connections')
    .select('id,account,provider,api_key_id,can_write,calendar_grants,grant_revision,secret').match(owner).order('account');
  // Keep the original consent level for discovery. Effective writes use the rollout and key.
  const connections = records?.map(connectionSummary).map(c => ({
    ...c, disabled: paused(ctx, c),
  })) ?? [];
  const eligible = connections.filter(c => !c.disabled && c.can_write && rollout.canWriteCalendar(c.provider) && keys.some(k => k.id === c.api_key_id && k.write));
  const pending = [];
  let review = null;
  let reviewError = false;
  if (eligible.length) {
    let query = db.from('calendar_reviews').select('id,connection_id,payload,expires_at')
      .in('connection_id', eligible.map(c => c.id)).eq('approved', false)
      .gt('expires_at', new Date().toISOString()).order('expires_at');
    if (params.review) query = query.eq('id', params.review);
    const { data, error } = await query;
    reviewError = !!error;
    for (const row of data ?? []) {
      const connection = eligible.find(c => c.id === row.connection_id);
      try {
        const plan = JSON.parse(decryptToken(row.payload));
        if (!mayReview(connection, keys, plan, row.id)) continue;
        if (params.review) review = { id: row.id, connection: connection.id, plan };
        else pending.push({
          id: row.id, account: connection.account, calendar: plan.calendar,
          action: plan.action, expires: row.expires_at, keyLabel: keys.find(k => k.id === connection.api_key_id).label,
        });
      } catch {
        reviewError = true;
      }
    }
  }
  const selected = !params.review && connections?.find(c => !c.disabled && c.id === params.configure);
  const probe = selected ? await probeAfterConsent(selected.provider,params.status,()=>inspectConnection(ctx,selected)) : null;
  const status = error || reviewError || (params.configure && !selected)
    ? 'error' : params.review && !review ? 'reviewUnavailable' : probe?.error?.status ?? params.status;
  return {
    pending, keys, ...setupProviders(rollout.calendarProviders,await accessStatus(ctx,'calendar')), writes:rollout.writes, googleOnly:rollout.googleOnly, connections,
    review, status, diagnostic:probe?.error, operator, configure:selected?.id, calendars:probe?.calendars ?? null,
  };
}
