import assert from 'node:assert/strict';
import { test } from 'node:test';
import { address, inboxConnection, serversValid } from '../src/onboarding/inboxConnection.ts';
import type { Options } from '../src/auth/fixtureClient.ts';

const user = { id: '00000000-0000-4000-8000-000000000001', email: 'user@example.com' };
const workspaceId = '00000000-0000-4000-8000-000000000002';
const detection = { kind: 'imap', source: 'none', customDomain: true, label: null, settings: null } as const;
const servers = { imapHost: 'imap.example.com', imapPort: 143, smtpHost: 'mail.example.com', smtpPort: 587, username: 'custom' };

function fixture(reply: object = {}) {
  const sent: unknown[] = [];
  const controller = new AbortController();
  const api = inboxConnection(async <T>(path: string, options?: Options) => {
    sent.push([path, options?.body]);
    return { user, workspaceId, connected: true, detection, ...reply } as T;
  }, user.id, workspaceId, controller.signal);
  return { api, sent, controller };
}
test('known addresses are recognized locally and use web app-password normalization', async () => {
  const { api, sent } = fixture();
  const value = ' Person@Gmail.com ';
  const provider = await api.discover(value);
  assert.equal(provider.kind, 'gmail');
  assert.equal(sent.length, 0);
  assert.equal(await api.connect(provider, value, 'abcd efgh ijkl mnop', false), null);
  assert.deepEqual(sent, [['/inbox', { workspaceId, action: 'connect', endpoint: '/api/inboxes/app-password',
    body: { email: 'person@gmail.com', service: 'gmail', appPassword: 'abcdefghijklmnop' } }]]);
});
test('discovery submits only the domain and malformed addresses do not leave the phone', async () => {
  const { api, sent } = fixture();
  assert.equal(address('two@@example.com'), '');
  await assert.rejects(api.discover('person@incomplete'));
  assert.deepEqual(await api.discover(user.email), detection);
  assert.deepEqual(sent, [['/inbox', { workspaceId, action: 'detect', domain: 'example.com' }]]);
});
test('manual IMAP uses secure port modes, preserves internal spaces and omits SMTP for receive-only', async () => {
  const { api, sent } = fixture();
  assert.equal(serversValid({ ...servers, imapPort: 65536 }, true), false);
  assert.equal(await api.connect(detection, user.email, 'a b', false, servers), null);
  assert.equal(await api.connect(detection, user.email, 'a b', true, { ...servers, smtpHost: '' }), null);
  const expected = { action: 'connect', endpoint: '/api/inboxes/imap', workspaceId };
  const incoming = { email: user.email, username: 'custom', appPassword: 'a b', imapHost: servers.imapHost, imapPort: 143, imapSecurity: 'starttls' };
  assert.deepEqual(sent, [
    ['/inbox', { ...expected, body: { ...incoming, mode: 'both', smtpHost: servers.smtpHost, smtpPort: 587, smtpSecurity: 'starttls' } }],
    ['/inbox', { ...expected, body: { ...incoming, mode: 'imap' } }],
  ]);
});
test('mismatched workspace, stale user and cancellation cannot become success', async () => {
  for (const mismatch of [{ workspaceId: 'other' }, { user: { id: 'other' } }]) {
    const { api } = fixture(mismatch);
    await assert.rejects(api.connect(detection, user.email, 'token', false, servers));
  }
  const { controller, api, sent } = fixture();
  controller.abort();
  await assert.rejects(api.discover(user.email));
  assert.equal(sent.length, 0);
});
test('Microsoft needs an active mailbox matching the requested address and provider after consent', async () => {
  const mailbox = { id: '00000000-0000-4000-8000-000000000003', email: 'person@outlook.com', provider: 'outlook',
    status: 'active', policy: 'dashboard', canEdit: true,
    notifications: { enabled: true, payloadMode: 'rich', quietStart: null, quietEnd: null, quietTimezone: null } };
  for (const change of [{}, { provider: 'imap' }, { email: 'other@outlook.com' }, { status: 'disconnected' }]) {
    const { api, sent } = fixture({ mailboxes: [{ ...mailbox, ...change }], attention: [], chatEnabled: true, canWrite: true });
    assert.equal(await api.verifyMicrosoft(mailbox.email), Object.keys(change).length === 0);
    assert.deepEqual(sent, [['/settings', undefined]]);
  }
});
