import {selectedKeys} from '../contacts/key-selection.mjs';

export function calendarTargets(ctx, key, write, provider) {
  const targets=selectedKeys(ctx,key);
  return write && (!ctx?.rollout?.writes || (ctx.rollout.googleOnly && provider!=='google') || !targets.every(k=>k.write)) ? [] : targets;
}

// Initial sharing is explicit in setup. Never infer a primary from list order.
export function initialGrants(provider, calendars, write) {
  if (!write || !calendars.length) return {};
  const candidates=provider==='caldav' ? calendars : calendars.filter(c=>c.primary && !c.delegated);
  const [calendar]=candidates;
  if (candidates.length!==1 || !calendar?.id || calendar.writable!==true) return {};
  return {[calendar.id]:'write'};
}

// Only the key's creator can make a calendar grant. The workspace role controls
// whether the creator may grant access, independently of the key's mail scopes.
// Access tokens rotate in place. The connection can still be configured by
// its owner between rotations. MCP authentication still requires a live token.
export function ownedKeys(db, owner) {
  return db.from('api_keys').select('id,name,key_prefix,expires_at,scopes')
    .eq('workspace_id', owner.workspace_id).eq('created_by', owner.user_id)
    .is('deleted_at', null).is('directory_grant', null);
}

export async function renewableKeys(db, owner, rows, now) {
  const expired = rows.filter(k => !k.deleted_at && Date.parse(k.expires_at) <= now).map(k => k.id);
  if (!expired.length) return new Set();
  const {data,error} = await db.from('oauth_refresh_tokens').select('api_key_id')
    .match(owner).in('api_key_id',expired).is('revoked_at',null)
    .gt('expires_at',new Date(now).toISOString());
  return new Set(error ? [] : (data ?? []).map(row => row.api_key_id));
}

export function usableKeys(rows, operator, now = Date.now(), renewable = new Set()) {
  const active = rows
    .filter(key => !key.deleted_at && (!key.expires_at || Date.parse(key.expires_at) > now || renewable.has(key.id)));
  // Keep renewable sessions selectable, but prefer a currently live key
  // when the same client has several connections.
  active.sort((a,b) => Number(Date.parse(a.expires_at) <= now) - Number(Date.parse(b.expires_at) <= now));
  return active.map(key => ({
    id: key.id,
    label: active.length === 1 ? key.name?.replace(/^OAuth: (.+)$/, '$1') : key.name + ' · ' + key.key_prefix,
    write: operator,
  }));
}

// A read-only pilot must allow renewal without granting provider write access.
// The caller checks operator, provider, ownership and revision before consent.
export function mayRequestConsent(connection, keys, action) {
  if (!['graph','google'].includes(connection.provider)) return false;
  const key = keys.find(k => k.id === connection.api_key_id);
  if (!key) return false;
  // The callback preserves selections. Never leave dormant write grants
  // that could be reactivated by a later account upgrade.
  if (action === 'downgrade') return connection.provider === 'graph' && connection.can_write === true &&
    !!connection.calendar_grants && !Object.values(connection.calendar_grants).includes('write');
  if (action === 'upgrade') return !connection.can_write && key.write;
  if (action !== 'reconnect' && !(action === 'shared' && connection.provider === 'graph')) return false;
  return !connection.can_write || key.write;
}

export function mayReview(connection, keys, plan, reviewId) {
  if (!reviewId || plan?.reviewId !== reviewId) return false;
  if (!connection?.can_write || plan?.revision !== connection.grant_revision || !keys.some(k => k.id === connection.api_key_id && k.write)) return false;
  const prefix = connection.id + ':';
  const target = plan?.args?.calendar_id;
  if (typeof target !== 'string' || !target.startsWith(prefix)) return false;
  const id = target.slice(prefix.length);
  return Object.hasOwn(connection.calendar_grants, id) && connection.calendar_grants[id] === 'write';
}

// Validate every posted provider ID against a fresh, account-bound list.
// Grant forms replace the complete selection. Missing rows or repeated IDs
// indicate a stale or malformed form and must not cause an accidental change.
export function requestedGrants(form, calendars, canWrite, existing = {}) {
  const ids = form.getAll('calendar_id');
  const grants = form.getAll('grant');
  const allowed = new Map(calendars.map(c => [c.id, c.writable !== false]));
  if (ids.length !== calendars.length || grants.length !== ids.length ||
      new Set(ids).size !== ids.length || allowed.size !== ids.length) return null;
  const entries = [];
  for (const [index, id] of ids.entries()) {
    if (!allowed.has(id)) return null;
    const grant = grants[index];
    // Paused selections on other rows survive autosave. A submitted placeholder
    // can never assign a write grant, even on a forged full-form submission.
    if (grant === 'paused' && form.has('changed') && form.get('changed') !== id &&
        existing[id] === 'write' && !canWrite) continue;
    if (grant === 'off') continue;
    if (grant !== 'availability' && grant !== 'read' &&
        !(grant === 'write' && canWrite && allowed.get(id))) return null;
    entries.push([id, grant]);
  }
  const proposed = Object.fromEntries(entries);
  // Autosave changes exactly one row, even with a partial discovery response.
  if (!form.has('changed')) return proposed;
  const id = form.get('changed');
  if (!allowed.has(id)) return null;
  const next = {...existing};
  if (Object.hasOwn(proposed,id)) return {...next,[id]:proposed[id]};
  delete next[id];
  return next;
}

// Bind the two-step confirmation to one revision of the owner's connection.
// A preexisting write selection must never come back to life on an upgrade.
export function davAccessChange(ctx, c, revision, write) {
  if (!ctx?.operator || !ctx.rollout.writes || ctx.rollout.googleOnly || !c || c.provider !== 'caldav' ||
      !ctx.rollout.calendar(c.provider, c.account) || !ctx.keys.some(k => k.id === c.api_key_id && k.write) ||
      !revision || revision !== c.grant_revision || typeof write !== 'boolean' || c.can_write !== !write ||
      !c.calendar_grants || Object.values(c.calendar_grants).includes('write')) return null;
  return {
    purpose:'dav-access', workspace:ctx.owner.workspace_id, user:ctx.owner.user_id,
    id:c.id, key:c.api_key_id, account:c.account, revision, write,
  };
}

export function validDavConfirmation(ctx, c, pending, now = Date.now()) {
  if (!Number.isFinite(pending?.expires) || pending.expires <= now) return false;
  const binding = davAccessChange(ctx, c, pending.revision, pending.write);
  return !!binding && Object.entries(binding).every(([key, value]) => pending[key] === value);
}
