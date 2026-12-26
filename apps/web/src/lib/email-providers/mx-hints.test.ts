import test from 'node:test';
import assert from 'node:assert/strict';
import { isMicrosoft365MxHost, mxHintForHost, mxHintFromRecords, ownHostWhereKey, parseMxHint } from './mx-hints.ts';
import { isMicrosoftMailHost } from './microsoft-accounts.ts';

test('Microsoft 365 is recognised from its MX and from the hosts people type', () => {
  assert.equal(isMicrosoft365MxHost('contoso-com.mail.protection.outlook.com.'), true);
  // What domains added since July 2026 publish.
  assert.equal(isMicrosoft365MxHost('contoso-com.i-v1.mx.microsoft.'), true);
  assert.equal(mxHintForHost('contoso-com.i-v1.mx.microsoft')?.kind, 'microsoft365');
  assert.equal(isMicrosoft365MxHost('notmx.microsoft'), false);
  assert.equal(isMicrosoft365MxHost('aspmx.l.google.com'), false);
  for (const host of ['outlook.office365.com', 'OUTLOOK.OFFICE365.COM', 'smtp.office365.com', 'imap-mail.outlook.com', 'eur.office365.com']) {
    assert.equal(isMicrosoftMailHost(host), true, host);
  }
  for (const host of ['', 'imap.gmail.com', 'office365.com.example.org', 'mail.myoutlook.com']) {
    assert.equal(isMicrosoftMailHost(host), false, host);
  }
});

test('security gateways are named, on a label boundary', () => {
  const cases: [string, string][] = [
    ['mx0a-00123401.pphosted.com', 'proofpoint'],
    ['mx1.hc1234-56.iphmx.com', 'cisco'],
    ['eu-smtp-inbound-1.mimecast.com', 'mimecast'],
    ['d123456a.ess.barracudanetworks.com', 'barracuda'],
    ['cluster1.eu.messagelabs.com', 'symantec'],
  ];
  for (const [host, id] of cases) {
    const hint = mxHintForHost(host);
    assert.equal(hint?.kind, 'gateway', host);
    assert.equal(hint && 'id' in hint ? hint.id : null, id, host);
  }
  assert.equal(mxHintForHost('notpphosted.com'), null);
  assert.equal(mxHintForHost('aspmx.l.google.com'), null);
});

test('the primary MX decides', () => {
  assert.equal(
    mxHintFromRecords([
      { exchange: 'backup.example.org', priority: 20 },
      { exchange: 'mx1.jellyfish.systems', priority: 5 },
    ])?.kind,
    'own_host'
  );
  assert.equal(mxHintFromRecords([]), null);
  assert.equal(mxHintFromRecords(null), null);
});

test('own-host providers have a where-to-look sentence', () => {
  assert.equal(ownHostWhereKey('siteground'), 'connect.mxHint.whereSiteground');
  assert.equal(ownHostWhereKey('krystal'), 'connect.mxHint.whereKrystal');
  assert.equal(ownHostWhereKey('unknown'), null);
});

test('parseMxHint only accepts hints it knows, with its own labels', () => {
  assert.deepEqual(parseMxHint({ kind: 'microsoft365' }), { kind: 'microsoft365' });
  assert.deepEqual(parseMxHint({ kind: 'gateway', id: 'mimecast', label: 'anything' }), { kind: 'gateway', id: 'mimecast', label: 'Mimecast' });
  assert.equal(parseMxHint({ kind: 'gateway', id: 'nope' }), null);
  assert.equal(parseMxHint({ kind: 'other' }), null);
  assert.equal(parseMxHint('microsoft365'), null);
  assert.equal(parseMxHint(null), null);
});

test("21Vianet behind a company's own relay is still 21Vianet; a known primary keeps deciding", () => {
  const china = { exchange: 'example-com.mail.protection.partner.outlook.cn', priority: 15 };
  assert.equal(mxHintFromRecords([{ exchange: 'mx1.example.cn', priority: 10 }, china])?.kind, 'microsoft365_china');
  assert.equal(mxHintFromRecords([{ exchange: 'example-com.mail.protection.outlook.com', priority: 5 }, china])?.kind, 'microsoft365');
  // The worldwide edition behind an unknown relay stays unanswered, as before.
  assert.equal(mxHintFromRecords([{ exchange: 'mx1.example.com', priority: 10 }, { exchange: 'example-com.mail.protection.outlook.com', priority: 20 }]), null);
});

test('Microsoft 365 run by 21Vianet in China is its own case, not our Microsoft sign-in', () => {
  const host = 'gongsi-example.mail.protection.partner.outlook.cn.';
  assert.equal(isMicrosoft365MxHost(host), false);
  const hint = mxHintForHost(host);
  assert.deepEqual(hint, { kind: 'microsoft365_china', id: '21vianet', label: 'Microsoft 365 (21Vianet)' });
  // It survives the trip through the autodiscover route, with our own label.
  assert.deepEqual(parseMxHint({ kind: 'microsoft365_china', label: 'anything' }), hint);
  assert.equal(mxHintForHost('mail.protection.partner.outlook.cn.example.org'), null);
});
