// The server supplies only personal, usable keys from the active workspace.
// A snapshot is explicit. Never interpret an old "all" request as future keys.
export function keySnapshot(keys) {
  return keys.map(k => k.id).sort().join(',');
}

export function selectedKeys(ctx, selection) {
  if (!ctx?.operator || typeof selection !== 'string' || !selection) return [];
  const keys = ctx.keys;
  if (keys.length > 1 && selection === keySnapshot(keys)) return keys;
  return keys.filter(k => k.id === selection);
}

export function grantRows(ctx, selection, provider, label, write, seal) {
  const keys = selectedKeys(ctx,selection);
  if (!keys.length || (write && !keys.every(k => k.contactWrite))) return [];
  return keys.map(k => ({
    ...ctx.owner, api_key_id:k.id, provider, label, writes:write, secret:seal(),
  }));
}
