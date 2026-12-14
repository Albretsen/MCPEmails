// Only the key's creator can make a calendar grant. The workspace role controls
// whether the creator may grant access, independently of the key's mail scopes.
export function usableKeys(rows, operator, now = Date.now()) {
  return rows
    .filter(key => !key.deleted_at && (!key.expires_at || Date.parse(key.expires_at) > now))
    .map(key => ({ id: key.id, label: key.name + ' · ' + key.key_prefix, write: operator }));
}

export function mayReview(connection, keys, plan) {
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
export function requestedGrants(form, calendars, canWrite) {
  const ids = form.getAll('calendar_id');
  const grants = form.getAll('grant');
  const allowed = new Map(calendars.map(c => [c.id, c.writable !== false]));
  if (ids.length !== calendars.length || grants.length !== ids.length ||
      new Set(ids).size !== ids.length || allowed.size !== ids.length) return null;
  const entries = [];
  for (const [index, id] of ids.entries()) {
    if (!allowed.has(id)) return null;
    const grant = grants[index];
    if (grant === 'off') continue;
    if (grant !== 'availability' && grant !== 'read' &&
        !(grant === 'write' && canWrite && allowed.get(id))) return null;
    entries.push([id, grant]);
  }
  return Object.fromEntries(entries);
}
