import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { languages } from '../src/i18n/index.ts';
import notices from '../src/i18n/notices.ts';
import { badgeCount, createBadge } from '../src/notifications/badge.ts';
import { noticeOpener, noticePage } from '../src/notifications/notices.ts';
import type { AppData, AttentionItem } from '../src/settings/contract.ts';

const id = (n: number) => `${n}1111111-aaaa-4111-8111-aaaaaaaaaaaa`;
const [user, workspace, mailbox, other] = [id(1), id(2), id(3), id(4)];
const draft = { subject: 'Hi', body: 'Hi', to: ['a@example.org'], cc: [], bcc: [], sendAt: null };
const row = (n: number, more: Partial<AttentionItem> = {}): AttentionItem => ({ id: id(n), mailboxId: mailbox, kind: 'approval',
  subject: 'Hi', createdAt: '2026-12-22T10:00:00Z', recipients: ['a@example.org'], revision: 1, canDecide: true, draft, ...more });
const data = (attention: AttentionItem[], more: Partial<AppData> = {}): AppData => ({
  user: { id: user, email: 'a@example.org' }, workspaceId: workspace, chatEnabled: true, canWrite: true, noDelivery: false,
  mailboxes: [{ id: mailbox, email: 'a@example.org', provider: 'imap', status: 'active', canEdit: true, policy: 'dashboard',
    notifications: { enabled: true, payloadMode: 'rich', quietStart: null, quietEnd: null, quietTimezone: null } }],
  attention, ...more });
const { iosStrings } = createRequire(import.meta.url)('../scripts/ios-strings.cjs') as { iosStrings(language: string): Record<string, string> };
const tap = { kind: 'connection', userId: user, workspaceId: workspace, mailboxId: mailbox };

test('the icon counts only requests this person can decide', () => {
  const rows = [row(5), row(6), row(7, { canDecide: false }), row(8, { draft: undefined }), row(9, { kind: 'failed', draft: undefined, canDecide: undefined })];
  assert.equal(badgeCount(data(rows)), 2);
  assert.equal(badgeCount(data(rows, { canWrite: false })), 0);
});

test('the icon never shows another account or workspace and is empty after sign-out', () => {
  const shown: number[] = [];
  const badge = createBadge({ setBadge: n => { shown.push(n); } });
  badge.show(data([row(5)]));
  assert.deepEqual(shown, [], 'nothing before this phone is registered');
  badge.allow(user, workspace);
  badge.show(data([row(5)]));
  badge.show(data([row(5)]));
  badge.show(data([]));
  assert.deepEqual(shown, [1, 1, 0], 'written again, because a push may have changed it');
  badge.show(data([row(5)], { workspaceId: other }));
  badge.show(data([row(5)], { user: { id: other, email: 'b@example.org' } }));
  badge.clear();
  badge.show(data([row(5)]));
  assert.deepEqual(shown, [1, 1, 0, 0]);
});

test('older builds without a native badge stay silent', () => {
  for (const native of [null, {}, { setBadge() { throw Error('native'); } }]) {
    const badge = createBadge(native);
    badge.allow(user, workspace);
    badge.show(data([row(5)]));
    badge.clear();
  }
});

test('a connection notice opens that mailbox for the same account and workspace only', () => {
  assert.deepEqual(noticePage(tap, data([])), { name: 'Mailbox', mailboxId: mailbox });
  for (const bad of [null, { ...tap, userId: other }, { ...tap, workspaceId: other }, { ...tap, kind: 'later' },
    { ...tap, mailboxId: 'x' }, { ...tap, url: 'https://example.org' }]) assert.equal(noticePage(bad, data([])), undefined);
});

test('a tap waits for a verified account, opens once and expires', async () => {
  let queue: unknown[] = [tap], time = 0, current: AppData | undefined = data([]);
  const opened: unknown[] = [];
  const flush = noticeOpener(async () => queue.shift() ?? null, page => opened.push(page), () => time);
  await flush(() => undefined);
  assert.equal(queue.length, 1, 'not consumed before the account is verified');
  let reads = 0;
  await flush(() => reads++ ? undefined : current);
  assert.deepEqual(opened, [], 'left the foreground while reading');
  await flush(() => current);
  await flush(() => current);
  assert.equal(opened.length, 1);
  queue = [tap];
  reads = 0;
  await flush(() => reads++ ? undefined : current);
  time = 60_001;
  await flush(() => current);
  assert.equal(opened.length, 1, 'too old');
});

test('every push text the server names is said in the words of the app, in every language', () => {
  const server = readFileSync('../web/src/lib/mobile/providers.ts', 'utf8');
  const alerts = server.slice(server.indexOf('const alerts = {'), server.indexOf('// The count, and what lets'));
  const named = [...alerts.matchAll(/'([^'\n]+\.)'/g)].map(([, text]) => text);
  assert.deepEqual(named.sort(), Object.keys(notices).sort());
  for (const [name, texts] of Object.entries(notices)) {
    assert.equal(texts.length, languages.length, name);
    for (const [index, text] of texts.entries()) {
      assert.equal(text.split('%@').length, name.split('%@').length, text);
      assert.equal(iosStrings(languages[index])[name], text);
    }
    // Released versions say the server's sentence. This one has its own words for it.
    assert.doesNotMatch(texts[0], /approval|mailbox/i);
  }
});

test('every text of a held notification comes with it, in every language', () => {
  const code = ['NotificationService', 'NotificationViewController'].map(name => readFileSync(`notification-extension/${name}.swift`, 'utf8')).join('\n');
  const texts = [...code.matchAll(/NSLocalizedString\("([^"]+)"/g), ...code.matchAll(/"(Expires [^"]+)"/g)].map(([, text]) => text);
  assert.ok(texts.length > 25);
  // launch.test.ts asks the same of the rest of the native code, and that each one is translated.
  for (const language of languages) for (const text of texts) assert.ok(iosStrings(language)[text]?.trim(), `${language} ${text}`);
});

test('a held notification names itself in the words the server knows', () => {
  const server = readFileSync('../web/src/lib/mobile/notification-view.ts', 'utf8');
  const view = readFileSync('notification-extension/NotificationService.swift', 'utf8');
  const [header, version] = ['viewHeader', 'current'].map(name => new RegExp(`const ${name} = '([^']+)'`).exec(server)![1]);
  assert.ok(view.includes(`let view = "${version}"`));
  assert.ok(view.includes(`request.setValue(view, forHTTPHeaderField: "${header}")`));
});
