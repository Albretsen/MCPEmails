import { decryptToken } from '@/lib/crypto';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { MobileError, type MobileContext } from './auth';
import { configured, deliver } from './providers';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const minute = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1440;
export async function alertOperation(input: object) {
  const client = createServiceRoleClient() as unknown as {
    rpc(name: 'mobile_device_alert', params: { p_data: object }): PromiseLike<{ data: unknown; error: unknown }>;
  };
  const result = await client.rpc('mobile_device_alert', { p_data: input });
  if (result.error || result.data == null) throw new MobileError(503);
  return result.data;
}

export async function deviceAlert(ctx: MobileContext & { sessionId: string }, body: Record<string, unknown>) {
  const { action, platform, installation, workspace, mailbox, nonce, start, end, zone } = body;
  if (workspace !== ctx.workspaceId || typeof installation !== 'string' || !uuid.test(installation)
    || (platform !== 'ios' && platform !== 'android') || !configured(platform)) throw new MobileError(409);
  const params = { action, platform, installation, workspace, user: ctx.userId, session: ctx.sessionId };
  const identity = { user: { id: ctx.userId }, workspaceId: workspace };
  if (action === 'test') {
    if (typeof nonce !== 'string' || !uuid.test(nonce)) throw new MobileError(400);
    const sealed = await alertOperation(params);
    if (typeof sealed !== 'string' || await deliver(platform, decryptToken(sealed), { test: nonce }) !== 'sent')
      throw new MobileError(503);
    return { ...identity, requested: true };
  }
  if ((action !== 'get' && action !== 'set') || typeof mailbox !== 'string' || !ctx.inboxIds.includes(mailbox))
    throw new MobileError(400);
  if (action === 'set' && !(start === null && end === null && zone === null)) {
    if (!minute(start) || !minute(end) || start === end || typeof zone !== 'string' ||
      !/^[A-Za-z0-9_+./-]{1,64}$/.test(zone)) throw new MobileError(400);
    try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { throw new MobileError(400); }
  }
  return { ...identity, hours: await alertOperation({ ...params, mailbox, start, end, zone }) };
}
