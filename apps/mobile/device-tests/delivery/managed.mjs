import { encryptToken } from '../../../web/src/lib/crypto.ts';
import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import {
  readEnvFile,
  DEFAULT_STAGING_ENV,
  STAGING_SUPABASE_REF,
  DEFAULT_PERSONA_PATTERN,
} from '../../../../scripts/staging-lib.mjs';
const env = readEnvFile(DEFAULT_STAGING_ENV);
assert(
  env.SUPABASE_PROJECT_REF === STAGING_SUPABASE_REF &&
    env.NEXT_PUBLIC_SUPABASE_URL === 'https://' + STAGING_SUPABASE_REF + '.supabase.co',
);
const origin = 'https://staging.mcpemails.com';
const db = env.NEXT_PUBLIC_SUPABASE_URL;
const tier = process.env.DELIVERY_TIER || 'personal';
assert(['personal', 'pro', 'business'].includes(tier));
const email = DEFAULT_PERSONA_PATTERN.replace('<tier>', tier);
const name = (tag) => DEFAULT_PERSONA_PATTERN.replace('a+<tier>@', tag + '@');
export const A = name('a'),
  B = name('b');
let access;
async function request(url, method, headers, body, expected = [200]) {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    redirect: 'error',
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!expected.includes(res.status)) throw Error(new URL(url).pathname + ' ' + res.status);
  return res;
}
export async function signIn() {
  const auth = await request(
    db + '/auth/v1/token?grant_type=password',
    'POST',
    { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY },
    { email, password: env.SEED_USER_PASSWORD },
  );
  access = (await auth.json()).access_token;
  const data = await settings();
  assert(data.user.email === email && data.canWrite);
  return data;
}
export async function signOut() {
  if (access)
    await request(
      db + '/auth/v1/logout?scope=local',
      'POST',
      { apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY, authorization: 'Bearer ' + access },
      undefined,
      [204, 200],
    );
}
export async function settings(body, path = '', expected = [200]) {
  const res = await request(
    origin + '/api/mobile/settings' + path,
    path === '/attachment' ? 'POST' : body ? 'PATCH' : 'GET',
    { authorization: 'Bearer ' + access },
    body,
    expected,
  );
  return res.ok ? res.json() : res.status;
}
export async function mcp(name, args = {}) {
  if (name) {
    assert(['email_search', 'email_read', 'email_reply', 'email_delete'].includes(name));
    assert([A, B].includes(args.inbox));
    if (name === 'email_delete')
      assert(args.action === 'delete' && args.message_id && args.permanent === false);
    if (name === 'email_reply')
      assert(
        args.inbox === B &&
          args.message_id &&
          args.reply_all === false &&
          /^Reply UX-[0-9a-f]{8}$/.test(args.body),
      );
  }
  const res = await request(
    origin + '/api/mcp',
    'POST',
    {
      authorization: 'Bearer ' + env['STAGING_API_KEY_' + tier.toUpperCase()],
      accept: 'application/json, text/event-stream',
    },
    {
      jsonrpc: '2.0',
      id: 1,
      method: name ? 'tools/call' : 'tools/list',
      params: name ? { name, arguments: args } : {},
    },
  );
  const txt = await res.text();
  const { result, error } = JSON.parse(
    txt.startsWith('{')
      ? txt
      : txt
          .split('\n')
          .find((l) => l.startsWith('data:'))
          .slice(5),
  );
  if (!name) return result.tools;
  if (error || result.isError)
    throw Error(name + ' ' + (error?.code ?? result?.structuredContent?.error_code ?? 'error'));
  return result.structuredContent || JSON.parse(result.content[0].text);
}
process.env.ENCRYPTION_KEY = env.ENCRYPTION_KEY;
const sealed = (value) => ({ v: 1, data: encryptToken(JSON.stringify(value)) });
async function rest(path, method = 'GET', body) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return (
    await request(
      db + '/rest/v1/' + path,
      method,
      { apikey: key, authorization: 'Bearer ' + key, prefer: 'return=representation' },
      body,
      [200, 201],
    )
  ).json();
}
export const later = (seconds = 3600) => new Date(Date.now() + 1000 * seconds).toISOString();
export async function seed(data, subject, { sendAt = null, to = B } = {}) {
  assert(
    ['personal', 'pro', 'business'].includes(tier) && data.user.email === email && [A, B].includes(to),
  );
  assert(/^UX-[a-zA-Z0-9-]{4,70}$/.test(subject));
  const box = data.mailboxes.find((m) => m.email === A && m.status === 'active');
  const hash = createHash('sha256')
    .update(env['STAGING_API_KEY_' + tier.toUpperCase()])
    .digest('hex');
  const [key] = await rest(
    'api_keys?key_hash=eq.' + hash + '&deleted_at=is.null&select=id,workspace_id,created_by',
  );
  assert(key.workspace_id === data.workspaceId && key.created_by === data.user.id);
  const id = randomUUID();
  const details = { to: [to], cc: [], subject };
  await rest('send_approvals?select=id', 'POST', {
    id,
    workspace_id: key.workspace_id,
    inbox_id: box.id,
    requested_by: key.created_by,
    api_key_id: key.id,
    operation: 'email_send',
    payload_encrypted: true,
    payload: sealed({
      ...details,
      body: 'Staging delivery rehearsal ' + subject,
      inbox_id: box.id,
      include_signature: false,
    }),
    summary: sealed({ ...details, bcc_count: 0, attachment_count: 0 }),
    expires_at: later(),
    send_at: sendAt,
  });
  const row = (await settings()).attention.find((item) => item.id === id);
  assert(row?.canDecide && row.subject === subject && row.mailboxId === box.id);
  return row;
}
export function decide({ id, mailboxId, createdAt, revision }, action, draft, expected) {
  return settings({ id, mailboxId, createdAt, revision, action, draft }, '/approval', expected);
}

// Only seed failures on a specific new rehearsal job before it is due.
// Never change credentials, visibility or sending rules on a real mailbox.
export async function failure(data, job, reason) {
  assert(
    tier === 'personal' && data.user.email === email && job.kind === 'send' && job.status === 'scheduled',
  );
  assert(/^UX-[a-f0-9]{8}-(retry|uncertain)$/.test(job.subject));
  const sender = data.mailboxes.find((m) => m.email === A);
  assert(sender.id === job.mailboxId && Date.parse(job.sendAt) > Date.now() + 300000);
  assert(['Mailbox no longer connected', 'delivery_uncertain'].includes(reason));
  const q = new URLSearchParams({
    select: 'id',
    id: 'eq.' + job.id,
    inbox_id: 'eq.' + sender.id,
    workspace_id: 'eq.' + data.workspaceId,
    status: 'eq.pending',
    updated_at: 'eq.' + job.version,
    sent_at: 'is.null',
    send_at: 'eq.' + job.sendAt,
  });
  const changed = await rest('scheduled_sends?' + q, 'PATCH', {
    status: 'error',
    error_detail: reason,
    updated_at: new Date().toISOString(),
  });
  assert(changed.length === 1);
}
export async function broken(data, tag) {
  assert(tier === 'personal' && data.user.email === email && /^UX-[a-f0-9]{8}$/.test(tag));
  const id = randomUUID();
  const synthetic = A.replace('@', '+' + tag.toLowerCase() + '@');
  await rest('inboxes?select=id', 'POST', {
    id,
    email_address: synthetic,
    provider: 'imap',
    workspace_id: data.workspaceId,
    owner_user_id: data.user.id,
    visibility: 'private',
    status: 'error',
    last_error: 'IMAP unavailable',
  });
  const q = new URLSearchParams({
    select: 'id',
    id: 'eq.' + id,
    workspace_id: 'eq.' + data.workspaceId,
    email_address: 'eq.' + synthetic,
    owner_user_id: 'eq.' + data.user.id,
    imap_password: 'is.null',
    smtp_host: 'is.null',
  });
  try {
    const issue = (await settings()).attention.find(
      (a) => a.mailboxId === id && a.kind === 'disconnected',
    );
    assert(issue);
    await settings({ action: 'reconnect', mailboxId: id, version: issue.createdAt }, '', [403]);
    assert((await settings()).attention.some((a) => a.mailboxId === id));
    // Let the live worker discover this mailbox is unavailable. No server or
    // login details are configured on this synthetic mailbox.
    const jobId = randomUUID();
    await rest('scheduled_sends?select=id', 'POST', {
      id: jobId,
      workspace_id: data.workspaceId,
      inbox_id: id,
      created_by: data.user.id,
      send_at: later(5),
      payload_encrypted: true,
      payload: sealed({
        to: [B],
        subject: tag + '-offline',
        body: 'Disconnected test ' + tag,
        inbox_id: id,
      }),
    });
    const pick = (d) => d.activity.find((a) => a.kind === 'send' && a.id === jobId);
    let job = pick(await settings());
    assert(job && job.subject === tag + '-offline');
    const limit = Date.now() + 150000;
    while (job.status !== 'failed' && Date.now() < limit) {
      await new Promise((resolve) => setTimeout(resolve, 7000));
      job = pick(await settings());
    }
    console.log('Dispatcher', job.status, job.reason, job.canManage, job.canRetry);
    assert(
      job.status === 'failed' &&
        job.canManage &&
        !job.canRetry &&
        job.reason === 'Check the mailbox connection.',
    );
    const command = { id: job.id, mailboxId: id, createdAt: job.createdAt, version: job.version };
    await settings({ ...command, action: 'retry' }, '', [409]);
    assert((await rest('inboxes?' + q, 'PATCH', { status: 'active', last_error: null })).length === 1);
    const restored = await settings();
    assert(
      !restored.attention.some((a) => a.mailboxId === id && a.kind === 'disconnected') &&
        restored.mailboxes.some((m) => m.id === id && m.status === 'active'),
    );
    assert(pick(restored).canRetry);
    assert(pick(await settings({ ...command, action: 'cancel' })).status === 'cancelled');
    console.log('PASS worker failed offline send, retry blocked until restore, cancelled after restore');
  } finally {
    assert((await rest('inboxes?' + q, 'DELETE')).length === 1);
  }
}
export async function retireUncertain(data, job) {
  assert(
    tier === 'personal' && data.user.email === email && job.kind === 'send' && job.status === 'failed',
  );
  assert(/^UX-[a-f0-9]{8}-uncertain$/.test(job.subject) && !job.canRetry);
  assert(job.mailboxId === data.mailboxes.find((m) => m.email === A).id);
  const q = new URLSearchParams({
    select: 'id',
    id: 'eq.' + job.id,
    inbox_id: 'eq.' + job.mailboxId,
    workspace_id: 'eq.' + data.workspaceId,
    status: 'eq.error',
    updated_at: 'eq.' + job.version,
    sent_at: 'is.null',
    error_detail: 'eq.delivery_uncertain',
  });
  assert(
    (
      await rest('scheduled_sends?' + q, 'PATCH', {
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      })
    ).length === 1,
  );
}
