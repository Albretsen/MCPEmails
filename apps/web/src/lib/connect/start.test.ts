// What the connect dialog's second step opens with.
// Run with: npm run test:connect-start
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectFromAddress, type InboxDetection } from '../onboarding/inbox-detect.ts';
import {
  addressIn, kindForCard, mailboxToCopy, noticeFor, ownAddress, sameServersHint, startByHand, startFor, startForCard, startLike,
  type ConnectedInbox,
} from './start.ts';

const known = (email: string) => startFor(email, detectFromAddress(email));

/** A server's answer for a domain the table does not know. */
const found = (over: Partial<InboxDetection> = {}): InboxDetection => ({
  kind: 'imap', label: 'IONOS', source: 'mx', customDomain: true,
  settings: {
    provider: 'ionos', label: 'IONOS', imapHost: 'imap.ionos.example', imapPort: 993, imapSecurity: 'tls',
    smtpHost: 'smtp.ionos.example', smtpPort: 465, smtpSecurity: 'tls', requiresAppPassword: false, appPasswordHelpUrl: null,
  } as never,
  ...over,
});

const inbox = (over: Partial<ConnectedInbox> = {}): ConnectedInbox => ({
  address: 'post@firm.example', provider: 'imap', service: 'generic', status: 'active',
  imapHost: 'mail.firm.example', imapPort: 993, imapSecurity: 'tls', smtpHost: 'send.firm.example', smtpPort: 587, smtpSecurity: 'starttls',
  ...over,
});

test('a pasted address may bring its name or its full stop', () => {
  for (const text of ['ada@firm.example', ' ada@firm.example ', 'Ada Berg <ada@firm.example>', '<ada@firm.example>', 'ada@firm.example.', 'ada@firm.example,']) {
    assert.equal(addressIn(text), 'ada@firm.example', text);
  }
  for (const text of ['', 'ada', 'ada@', '<ada', 'a < b']) assert.equal(addressIn(text), text);
});

test('an address the table knows goes to its provider, with nothing to look up', () => {
  for (const [email, card] of [
    ['me@gmail.com', 'gmail'], ['me@hotmail.com', 'outlook'], ['me@icloud.com', 'icloud'], ['me@yahoo.com', 'yahoo'],
    ['me@zoho.com', 'zoho'], ['me@yandex.com', 'yandex'], ['me@fastmail.com', 'fastmail'],
  ]) {
    const start = known(email);
    assert.equal(start.card, card, email);
    assert.equal(start.email, email);
    assert.equal(start.form, null, email);
  }
});

test('AOL and GMX have no step of their own: the IMAP form, filled in', () => {
  const aol = known('me@aol.com');
  assert.equal(aol.card, 'generic');
  assert.equal(aol.form?.imapHost, 'imap.aol.com');
  assert.equal(aol.label, 'AOL Mail');
  assert.equal(known('me@gmx.net').provider, 'gmx');
});

test('an own domain opens the form with what the lookup found, or empty', () => {
  const start = startFor(' me@firm.example ', found());
  assert.equal(start.email, 'me@firm.example');
  assert.equal(start.card, 'generic');
  assert.equal(start.form?.smtpHost, 'smtp.ionos.example');
  assert.equal(start.source, 'mx');
  const empty = startFor('me@firm.example', null);
  assert.deepEqual([empty.card, empty.email, empty.form, empty.label], ['generic', 'me@firm.example', null, null]);
});

test('an own domain at a provider with its own step goes there', () => {
  assert.equal(startFor('me@firm.example', found({ kind: 'google_workspace', settings: null })).card, 'gmail');
  assert.equal(startFor('me@firm.example', found({ kind: 'microsoft365', settings: null })).card, 'outlook');
  assert.equal(startFor('me@firm.example', found({ kind: 'yandex' })).yandexAccountType, 'business');
});

test('iCloud and Yahoo on an own domain keep the form that has a login name', () => {
  assert.equal(startFor('me@firm.example', found({ kind: 'icloud' })).card, 'generic');
  assert.equal(startFor('me@firm.example', found({ kind: 'yahoo' })).card, 'generic');
});

test('Zoho: the region comes from the address or its servers, the account type from the domain', () => {
  for (const [domain, region] of [
    ['zoho.com', 'com'], ['zohomail.com', 'com'], ['zoho.eu', 'eu'], ['zohomail.eu', 'eu'], ['zohomail.in', 'in'],
    ['zohomail.com.au', 'com.au'], ['zohomail.jp', 'jp'], ['zohomailcloud.ca', 'ca'],
  ]) assert.deepEqual(known(`me@${domain}`).zoho, { region, accountType: 'personal' }, domain);
  const own = startFor('me@firm.example', found({ kind: 'zoho', settings: { ...found().settings!, imapHost: 'imappro.zoho.eu' } }));
  assert.deepEqual(own.zoho, { region: 'eu', accountType: 'organization' });
});

test('what cannot be connected is a notice, not a step', () => {
  assert.equal(noticeFor(detectFromAddress('me@proton.me')), 'proton');
  assert.equal(noticeFor(found({ kind: 'microsoft365_china', settings: null })), 'microsoft365_china');
  assert.equal(noticeFor(found()), null);
  assert.equal(noticeFor(null), null);
});

test('a button takes the typed address along only when it can be that provider\'s', () => {
  assert.equal(startForCard('gmail').email, '');
  assert.equal(startForCard('gmail', 'me@firm').email, '', 'half an address');
  assert.equal(startForCard('gmail', 'me@firm.example').email, 'me@firm.example');
  assert.equal(startForCard('gmail', 'me@gmail.com').email, 'me@gmail.com');
  assert.deepEqual([startForCard('gmail', 'me@yahoo.com').card, startForCard('gmail', 'me@yahoo.com').email], ['gmail', '']);
});

test('who chose the step: they did, unless the address names the provider', () => {
  assert.equal(startForCard('gmail', 'me@firm.example').picked, true);
  assert.equal(startByHand('me@firm.example').picked, true);
  assert.equal(startForCard('gmail', 'me@gmail.com').picked, undefined);
  assert.equal(startFor('me@firm.example', found()).picked, undefined);
});

test('a button for several services lets the address pick the servers', () => {
  assert.equal(startForCard('yahoo', 'me@aol.com').form?.imapHost, 'imap.aol.com');
  assert.equal(startForCard('netease', 'me@126.com').form?.imapHost, 'imap.126.com');
  assert.equal(startForCard('qq', 'me@qq.com').form?.imapHost, 'imap.qq.com');
  assert.deepEqual([startForCard('qq', 'me@126.com').card, startForCard('qq', 'me@126.com').email], ['qq', '']);
});

test('by hand: the empty form, with a complete address and never half of one', () => {
  assert.deepEqual([startByHand('me@firm.example').card, startByHand('me@firm.example').email], ['generic', 'me@firm.example']);
  assert.equal(startByHand('me@').email, '');
  assert.equal(startByHand().form, null);
});

test('another address on the domain: the same servers, never the same login', () => {
  const start = startLike('invoices@firm.example', inbox({ username: 'post-login' }))!;
  assert.equal(start.email, 'invoices@firm.example');
  assert.deepEqual(start.form, {
    imapHost: 'mail.firm.example', imapPort: 993, imapSecurity: 'tls', smtpHost: 'send.firm.example', smtpPort: 587, smtpSecurity: 'starttls',
  });
  assert.equal(start.sameServersAs, 'post@firm.example');
  assert.equal(JSON.stringify(start).includes('post-login'), false);
});

test('"only the password" is promised only where the login is the address', () => {
  for (const [username, hint] of [[null, 'sameHint'], ['', 'sameHint'], ['Post@firm.example', 'sameHint'], ['name1', 'sameHintLogin'], ['post', 'sameHintLogin']] as const) {
    assert.equal(sameServersHint(startLike('a@firm.example', inbox({ username }))!), `connect.start.${hint}`, String(username));
  }
});

test('another address on the domain: the same provider when it has a step', () => {
  assert.equal(startLike('a@firm.example', inbox({ provider: 'outlook', service: null }))?.card, 'outlook');
  assert.equal(startLike('a@firm.example', inbox({ provider: 'imap', service: 'gmail' }))?.card, 'gmail');
  assert.equal(startLike('a@firm.example', inbox({ provider: 'gmail', service: null }))?.card, 'gmail');
  assert.deepEqual(startLike('a@firm.example', inbox({ service: 'zoho', imapHost: 'imappro.zoho.eu' }))?.zoho, { region: 'eu', accountType: 'organization' });
});

test('only a mailbox that both sends and receives is copied', () => {
  for (const half of [{ smtpHost: null }, { imapHost: null }]) {
    assert.equal(startLike('a@firm.example', inbox(half)), null, JSON.stringify(half));
    assert.equal(mailboxToCopy([inbox({ address: 'whole@firm.example' }), inbox(half)], 'firm.example')?.address, 'whole@firm.example');
  }
  assert.equal(startLike('a@firm.example', { address: 'post@firm.example' }), null, 'connected a moment ago');
});

test('the mailbox to copy: the newest that works, on an own domain', () => {
  const older = inbox({ address: 'a@firm.example' });
  const newer = inbox({ address: 'b@other.example' });
  assert.equal(mailboxToCopy([older, newer])?.address, 'b@other.example');
  assert.equal(mailboxToCopy([older, newer], 'firm.example')?.address, 'a@firm.example');
  assert.equal(mailboxToCopy([older, newer], 'third.example'), null);
  for (const bad of [
    inbox({ status: 'error' }), inbox({ parked: true }), inbox({ address: 'me@gmail.com' }), inbox({ address: 'me@gmx.net' }), inbox({ imapHost: null }),
    inbox({ lastError: "The mail server refused this mailbox's password. Reconnect this inbox to restore access. (Checked 2026-12-01T10:00:00.000Z)" }),
  ]) assert.equal(mailboxToCopy([bad]), null, JSON.stringify(bad));
  assert.equal(mailboxToCopy(null), null);
});

test('the account\'s own address: not for Gmail, Proton or Apple\'s relay', () => {
  assert.equal(ownAddress(' Me@Firm.example '), 'me@firm.example');
  assert.equal(ownAddress('me@yahoo.com'), 'me@yahoo.com');
  for (const no of ['me@gmail.com', 'me@proton.me', 'abc@privaterelay.appleid.com', 'nonsense', '', null]) assert.equal(ownAddress(no), '', String(no));
});

test('the kind a step is remembered by comes from the address first', () => {
  assert.equal(kindForCard('generic', 'me@aol.com'), 'aol');
  assert.equal(kindForCard('gmail', 'me@firm.example'), 'google_workspace');
  assert.equal(kindForCard('generic', 'me@firm.example'), 'imap');
  assert.equal(kindForCard('mailbox-org', undefined), 'imap');
});
