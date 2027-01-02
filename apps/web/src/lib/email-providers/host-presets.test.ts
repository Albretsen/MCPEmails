import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAIL_HOST_PRESETS,
  emailDomain,
  findMailHostPreset,
  findMailHostPresetByMx,
  findMxAccountHost,
  isYahooJapanAddress,
  prefillFromEmail,
  providerNameIn,
} from './host-presets.ts';

test('Brinkster custom domains use encrypted submission on 2525', () => {
  const preset = findMailHostPreset({ host: 'mymail.brinkster.com', email: 'box@example.org' });
  assert.equal(preset?.id, 'brinkster');
  assert.equal(findMailHostPresetByMx('mx.brinkster.com.')?.id, 'brinkster');
  assert.deepEqual([preset?.imapPort, preset?.imapSecurity, preset?.smtpHost, preset?.smtpPort, preset?.smtpSecurity],
    [143, 'starttls', 'mymail.brinkster.com', 2525, 'starttls']);
  assert.equal(findMailHostPresetByMx('mx.brinkster.com.example.org'), null);
});

test('every host in the recorded failure data is recognised', () => {
  // These are the exact hostnames that produced repeated connection failures in
  // production. Each one has to resolve to settings, or the table is decorative.
  const cases: [string, string][] = [
    ['imap.ionos.com', 'ionos'],
    ['imap.hostinger.com', 'hostinger'],
    ['ex4.mail.ovh.net', 'ovh-exchange'],
    ['ssl0.ovh.net', 'ovh'],
    ['imap.dreamhost.com', 'dreamhost'],
    ['mail.b.hostedemail.com', 'hostedemail'],
    ['imap.titan.email', 'titan'],
    ['mail.privateemail.com', 'privateemail'],
    ['imap.migadu.com', 'migadu'],
    ['imap.uhserver.com', 'uhserver'],
    ['email-ssl.com.br', 'locaweb'],
    ['imap.strato.de', 'strato'],
    ['mail.your-server.de', 'hetzner'],
    ['exchange.ionos.eu', 'ionos-exchange'],
    ['imap.world4you.com', 'world4you'],
    ['imap.mail.hostpoint.ch', 'hostpoint'],
    ['mail.cyon.ch', 'cyon'],
    ['imaps.bluewin.ch', 'bluewin'],
  ];
  for (const [host, id] of cases) {
    assert.equal(findMailHostPreset({ host })?.id, id, host);
  }
});

test('a typed IONOS host keeps its region: European names never become imap.ionos.com', () => {
  const cases: [string, string, string][] = [
    ['imap.ionos.de', 'ionos-de', 'imap.ionos.de'],
    ['imap.1und1.de', 'ionos-de', 'imap.ionos.de'],
    ['smtp.ionos.co.uk', 'ionos-uk', 'imap.ionos.co.uk'],
    ['imap.ionos.fr', 'ionos-fr', 'imap.ionos.fr'],
    ['imap.ionos.es', 'ionos-es', 'imap.ionos.es'],
    ['imap.ionos.it', 'ionos-it', 'imap.ionos.it'],
    ['imap.ionos.com', 'ionos', 'imap.ionos.com'],
  ];
  for (const [host, id, imapHost] of cases) {
    const preset = findMailHostPreset({ host });
    assert.equal(preset?.id, id, host);
    assert.equal(preset?.imapHost, imapHost, host);
  }
  assert.equal(findMailHostPreset({ email: 'anna@ionos.de' })?.imapHost, 'imap.ionos.de');
});

test('OVH Hosted Exchange wins over OVH shared hosting, and gets 587', () => {
  // The specific suffix has to be matched first: Hosted Exchange does not
  // listen on 465 at all, so falling through to the shared-hosting entry would
  // produce exactly the connection that hangs until it times out.
  const exchange = findMailHostPreset({ host: 'ex4.mail.ovh.net' });
  assert.equal(exchange?.id, 'ovh-exchange');
  assert.equal(exchange?.smtpPort, 587);
  assert.equal(exchange?.smtpSecurity, 'starttls');

  assert.equal(findMailHostPreset({ host: 'ssl0.ovh.net' })?.smtpPort, 465);
});

test('an address on the provider’s own domain resolves without a host', () => {
  assert.equal(findMailHostPreset({ email: 'user@gmx.net' })?.id, 'gmx');
  assert.equal(findMailHostPreset({ email: 'user@mail.com' })?.id, 'mailcom');
  assert.equal(findMailHostPreset({ email: 'user@zohomail.com' })?.id, 'zoho');
  assert.equal(findMailHostPreset({ email: 'USER@Yahoo.COM' })?.id, 'yahoo');
  assert.equal(findMailHostPreset({ email: 'user@me.com' })?.id, 'icloud');
});

test('the mail host beats the email domain when the two disagree', () => {
  // A custom domain says nothing about where its mail lives; the hostname is
  // the mail server itself, so it is the stronger signal.
  const preset = findMailHostPreset({ email: 'user@some-agency.co', host: 'imap.titan.email' });
  assert.equal(preset?.id, 'titan');
});

test('an unknown mailbox resolves to nothing rather than to a guess', () => {
  // Inventing a host from a domain name would point a user's credentials at a
  // server that is not theirs, so no match must stay no match.
  assert.equal(findMailHostPreset({ email: 'user@some-random-domain.example' }), null);
  assert.equal(findMailHostPreset({ host: 'p250k.chinaemail.cn' }), null);
  assert.equal(findMailHostPreset({}), null);
  assert.equal(findMailHostPreset({ email: '', host: '' }), null);
  assert.equal(findMailHostPreset({ email: 'not-an-address' }), null);
});

test('addresses are parsed the way people type them', () => {
  assert.equal(emailDomain('  User@Example.COM  '), 'example.com');
  // A trailing dot is a valid FQDN and must not become a separate domain.
  assert.equal(emailDomain('user@example.com.'), 'example.com');
  // A plus-addressed local part containing an @ is not a second domain.
  assert.equal(emailDomain('a@b@example.com'), 'example.com');
  assert.equal(emailDomain('nope'), '');
});

test('a prefill carries a complete, self-consistent transport', () => {
  const prefill = prefillFromEmail('someone@gmx.net');
  assert.equal(prefill?.imapHost, 'imap.gmx.net');
  assert.equal(prefill?.imapPort, 993);
  assert.equal(prefill?.imapSecurity, 'tls');
  assert.equal(prefill?.smtpHost, 'mail.gmx.net');
  assert.equal(prefill?.smtpPort, 465);
  assert.equal(prefill?.smtpSecurity, 'tls');
  assert.equal(prefillFromEmail('someone@unknown.example'), null);
});

test('Zoho: an address gets the servers of its own data center', () => {
  for (const [domain, imapHost] of [['zoho.com', 'imap.zoho.com'], ['zoho.eu', 'imap.zoho.eu'], ['zohomail.in', 'imap.zoho.in'], ['zohomailcloud.ca', 'imap.zohocloud.ca']]) {
    assert.equal(prefillFromEmail(`a@${domain}`)?.imapHost, imapHost, domain);
  }
});

test('GMX: the German platform gets the hosts the German GMX help documents, gmx.com keeps its own', () => {
  // The registry and /connect/gmx say imap.gmx.net and mail.gmx.net:465, so
  // every German-platform address must get the same answer.
  for (const domain of ['gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch']) {
    const prefill = prefillFromEmail(`a@${domain}`);
    assert.equal(prefill?.imapHost, 'imap.gmx.net', domain);
    assert.equal(prefill?.smtpHost, 'mail.gmx.net', domain);
    assert.equal(prefill?.smtpPort, 465, domain);
  }
  const com = prefillFromEmail('a@gmx.com');
  assert.equal(com?.imapHost, 'imap.gmx.com');
  assert.deepEqual([com?.smtpHost, com?.smtpPort, com?.smtpSecurity], ['mail.gmx.com', 587, 'starttls']);
  // A typed .com host is still GMX for a German address.
  assert.equal(findMailHostPreset({ email: 'a@gmx.de', host: 'imap.gmx.com' })?.label, 'GMX');
});

test('UOL Host is labelled as UOL Host, on the hosts that actually listen', () => {
  // It used to be labelled InMotion and point at mail.uhserver.com, which
  // does not listen on 993.
  const preset = findMailHostPreset({ email: 'contato@empresa.example', host: 'imap.uhserver.com' });
  assert.equal(preset?.label, 'UOL Host');
  assert.equal(preset?.imapHost, 'imap.uhserver.com');
  assert.deepEqual([preset?.smtpHost, preset?.smtpPort, preset?.smtpSecurity], ['smtps.uhserver.com', 465, 'tls']);
  assert.equal(findMailHostPreset({ host: 'smtps.uhserver.com' })?.id, 'uhserver');
});

test('Yahoo country domains are Yahoo; Yahoo! JAPAN is its own provider with no app password', () => {
  for (const domain of [
    'yahoo.com.br', 'yahoo.com.ar', 'yahoo.com.mx', 'yahoo.es', 'yahoo.it', 'yahoo.ca',
    'yahoo.com.tw', 'kimo.com', 'yahoo.com.hk', 'yahoo.com.sg', 'yahoo.com.my', 'yahoo.co.in', 'yahoo.com.au',
  ]) {
    const preset = findMailHostPreset({ email: `a@${domain}` });
    assert.equal(preset?.id, 'yahoo', domain);
    assert.equal(preset?.requiresAppPassword, true, domain);
  }
  for (const email of ['a@yahoo.co.jp', 'a@ymail.ne.jp']) {
    const preset = findMailHostPreset({ email });
    assert.equal(preset?.id, 'yahoo-jp', email);
    assert.equal(preset?.imapHost, 'imap.mail.yahoo.co.jp');
    assert.equal(preset?.requiresAppPassword, undefined, 'Yahoo! JAPAN has no app passwords');
  }
  // The JP MX names sit under the host suffix, and never under Yahoo's.
  assert.equal(findMailHostPresetByMx('mx1.mail.yahoo.co.jp')?.id, 'yahoo-jp');
  assert.equal(findMailHostPreset({ host: 'imap.mail.yahoo.co.jp' })?.id, 'yahoo-jp');

  assert.equal(isYahooJapanAddress(' A@Yahoo.CO.JP '), true);
  assert.equal(isYahooJapanAddress('a@ymail.ne.jp'), true);
  for (const email of ['a@yahoo.com', 'a@yahoo.com.br', 'a@ymail.com', 'a@yahoo.co.jp.example', '', 'yahoo.co.jp']) {
    assert.equal(isYahooJapanAddress(email), false, email);
  }
});

test('Japanese ISP mail resolves from the address, with the documented ports', () => {
  const cases: [string, string, string, number, string][] = [
    ['a@docomo.ne.jp', 'docomo', 'imap.spmode.ne.jp', 465, 'smtp.spmode.ne.jp'],
    ['a@i.softbank.jp', 'softbank', 'imap.softbank.jp', 465, 'smtp.softbank.jp'],
    ['a@ocn.ne.jp', 'ocn', 'imap.ocn.ne.jp', 465, 'smtp.ocn.ne.jp'],
    ['a@biglobe.ne.jp', 'biglobe', 'mail.biglobe.ne.jp', 465, 'mail.biglobe.ne.jp'],
    ['a@nifty.com', 'nifty', 'imap.nifty.com', 465, 'smtp.nifty.com'],
    ['a@so-net.ne.jp', 'so-net', 'imap.so-net.ne.jp', 587, 'mail.so-net.ne.jp'],
    ['a@plala.or.jp', 'plala', 'imap.plala.or.jp', 465, 'secure.plala.or.jp'],
    ['a@softbank.ne.jp', 'softbank-mms', 'imap.softbank.ne.jp', 465, 'smtp.softbank.ne.jp'],
    ['a@au.com', 'au', 'imap.ezweb.ne.jp', 465, 'smtp.ezweb.ne.jp'],
    ['a@ezweb.ne.jp', 'au', 'imap.ezweb.ne.jp', 465, 'smtp.ezweb.ne.jp'],
    ['a@eonet.ne.jp', 'eonet', 'imaps.eonet.ne.jp', 465, 'smtps.eonet.ne.jp'],
    ['a@jcom.zaq.ne.jp', 'jcom', 'imap.jcom.zaq.ne.jp', 465, 'smtpa.jcom.zaq.ne.jp'],
    ['a@jcom.home.ne.jp', 'jcom', 'imap.jcom.zaq.ne.jp', 465, 'smtpa.jcom.zaq.ne.jp'],
    // Most Japanese ISP addresses sit on a subdomain of the provider's own.
    ['taro_s@aa2.so-net.ne.jp', 'so-net', 'imap.so-net.ne.jp', 587, 'mail.so-net.ne.jp'],
    ['a@abc.ocn.ne.jp', 'ocn', 'imap.ocn.ne.jp', 465, 'smtp.ocn.ne.jp'],
    ['a@kkk.biglobe.ne.jp', 'biglobe', 'mail.biglobe.ne.jp', 465, 'mail.biglobe.ne.jp'],
    ['nif-taro@mba.nifty.com', 'nifty', 'imap.nifty.com', 465, 'smtp.nifty.com'],
    ['a@sky.plala.or.jp', 'plala', 'imap.plala.or.jp', 465, 'secure.plala.or.jp'],
    ['a@kcn.eonet.ne.jp', 'eonet', 'imaps.eonet.ne.jp', 465, 'smtps.eonet.ne.jp'],
  ];
  for (const [email, id, imapHost, smtpPort, smtpHost] of cases) {
    const preset = findMailHostPreset({ email });
    assert.equal(preset?.id, id, email);
    assert.equal(preset?.imapHost, imapHost, email);
    assert.equal(preset?.smtpHost, smtpHost, email);
    assert.equal(preset?.smtpPort, smtpPort, email);
  }
  assert.equal(findMailHostPreset({ host: 'imap2.spmode.ne.jp' })?.id, 'docomo');
  assert.equal(findMailHostPreset({ host: 'imap.lolipop.jp' })?.id, 'lolipop');
  // A domain suffix is a suffix of the address domain, never a substring.
  for (const email of ['a@ocn.ne.jp.example', 'a@notocn.ne.jp', 'a@nifty.com.example', 'a@mynifty.com']) {
    assert.equal(findMailHostPreset({ email }), null, email);
  }
});

test('Brazilian and DACH consumer domains resolve from the address', () => {
  const cases: [string, string, number][] = [
    ['a@uol.com.br', 'uol', 587],
    ['a@bol.com.br', 'bol', 465],
    ['a@terra.com.br', 'terra', 465],
    ['a@freenet.de', 'freenet', 465],
    ['a@arcor.de', 'vodafone', 465],
    ['a@vodafone.de', 'vodafone', 465],
    ['a@aon.at', 'a1', 587],
    ['a@bluewin.ch', 'bluewin', 465],
    ['a@strato.de', 'strato', 465],
  ];
  for (const [email, id, smtpPort] of cases) {
    const preset = findMailHostPreset({ email });
    assert.equal(preset?.id, id, email);
    assert.equal(preset?.smtpPort, smtpPort, email);
  }
  // World4You refuses 465; its preset must say 587.
  assert.deepEqual(
    [findMailHostPreset({ host: 'smtp.world4you.com' })?.smtpPort, findMailHostPreset({ host: 'smtp.world4you.com' })?.smtpSecurity],
    [587, 'starttls'],
  );
});

test('Italian, Czech and Polish addresses resolve from the address, with the documented ports', () => {
  const cases: [string, string, number, number][] = [
    ['a@aruba.it', 'aruba-free', 993, 465],
    ['a@libero.it', 'libero', 993, 465],
    ['a@inwind.it', 'libero', 993, 465],
    ['a@virgilio.it', 'virgilio', 993, 465],
    // TIM documents 143 and 587 with STARTTLS only; 993 and 465 do not answer.
    ['a@tim.it', 'tim', 143, 587],
    ['a@alice.it', 'tim-alice', 143, 587],
    ['a@tin.it', 'tim-tin', 143, 587],
    ['a@tiscali.it', 'tiscali', 993, 465],
    ['a@pec.it', 'aruba-pec', 993, 465],
    ['a@legalmail.it', 'legalmail', 993, 465],
    ['a@postecert.it', 'postecert', 993, 465],
    ['a@postecertifica.it', 'postecertifica', 993, 465],
    ['a@centrum.cz', 'centrum', 993, 465],
    ['a@atlas.cz', 'atlas', 993, 465],
    ['a@volny.cz', 'volny', 993, 465],
    ['a@post.cz', 'seznam', 993, 465],
    ['a@wp.pl', 'wp', 993, 465],
    ['a@o2.pl', 'o2-pl', 993, 465],
    ['a@op.pl', 'onet', 993, 465],
    ['a@poczta.fm', 'interia', 993, 465],
    ['a@gazeta.pl', 'gazeta-pl', 993, 465],
  ];
  for (const [email, id, imapPort, smtpPort] of cases) {
    const preset = findMailHostPreset({ email });
    assert.equal(preset?.id, id, email);
    assert.equal(preset?.imapPort, imapPort, email);
    assert.equal(preset?.smtpPort, smtpPort, email);
  }
  assert.equal(prefillFromEmail('a@tim.it')?.imapSecurity, 'starttls');
  // A mailbox on the customer's own domain is known from the host, and for
  // Aruba PEC and Legalmail from the MX name under the same suffix.
  assert.equal(findMailHostPreset({ email: 'a@firm.example', host: 'imaps.aruba.it' })?.id, 'aruba');
  assert.equal(findMailHostPresetByMx('mx.pec.aruba.it')?.id, 'aruba-pec');
  assert.equal(findMailHostPresetByMx('mx.cert.legalmail.it')?.id, 'legalmail');
  // Atlas has its own IMAP name and sends through Centrum.
  assert.equal(findMailHostPreset({ host: 'imap.atlas.cz' })?.smtpHost, 'smtp.centrum.cz');
  // Poste never takes the webmail password in a client; Aruba PEC does until
  // two-step verification is on, so only Poste is flagged.
  assert.equal(prefillFromEmail('a@postecert.it')?.requiresAppPassword, true);
  assert.equal(prefillFromEmail('a@pec.it')?.requiresAppPassword, false);
});

test('the web hosts added on 2026-11-11 are recognised from their documented hosts', () => {
  // cyber_Folks has no shared host: any sNN.cyber-folks.pl is the customer's
  // own server, and the lookup tool shows it back unchanged (CLUSTER_PRESETS).
  const cases: [string, string, string][] = [
    ['s1.cyber-folks.pl', 'cyber-folks', 's1.cyber-folks.pl'],
    ['s20.cyber-folks.pl', 'cyber-folks', 's1.cyber-folks.pl'],
    ['imap.transip.email', 'transip', 'imap.transip.email'],
    ['smtp.transip.email', 'transip', 'imap.transip.email'],
    ['imap.mailprotect.be', 'combell', 'imap.mailprotect.be'],
    ['smtp-auth.mailprotect.be', 'combell', 'imap.mailprotect.be'],
    ['imap.m1.websupport.sk', 'websupport', 'imap.m1.websupport.sk'],
    ['smtp.m1.websupport.sk', 'websupport', 'imap.m1.websupport.sk'],
    ['imap.websupport.cz', 'websupport-cz', 'imap.websupport.cz'],
    ['mail.hosting.reg.ru', 'reg-ru', 'mail.hosting.reg.ru'],
    ['imap.stackmail.com', 'stackmail', 'imap.stackmail.com'],
    ['imap.serviciodecorreo.es', 'arsys', 'imap.serviciodecorreo.es'],
  ];
  for (const [host, id, imapHost] of cases) {
    const preset = findMailHostPreset({ host });
    assert.equal(preset?.id, id, host);
    assert.equal(preset?.imapHost, imapHost, host);
  }
  // Every one of them takes the mailbox password: no app-password flag.
  for (const id of ['cyber-folks', 'transip', 'combell', 'websupport', 'websupport-cz', 'reg-ru', 'stackmail', 'arsys']) {
    assert.equal(MAIL_HOST_PRESETS.find((p) => p.id === id)?.requiresAppPassword, undefined, id);
  }
  // Only StackMail has addresses on the platform's own domain; a custom-domain
  // address on any of the others is found through its host, never guessed.
  assert.equal(prefillFromEmail('a@stackmail.com')?.imapHost, 'imap.stackmail.com');
  assert.equal(prefillFromEmail('a@bedrijf.example'), null);
});

test('custom domains are recognised from the MX the host publishes', () => {
  const cases: [string, string, string][] = [
    ['mx.core.locaweb.com.br', 'locaweb', 'email-ssl.com.br'],
    ['mx.jk.locaweb.com.br', 'locaweb', 'email-ssl.com.br'],
    ['smtpin.rzone.de', 'strato', 'imap.strato.de'],
    ['www123.your-server.de', 'hetzner', 'mail.your-server.de'],
    ['mx.mail.hostpoint.ch', 'hostpoint', 'imap.mail.hostpoint.ch'],
    ['mx01.cyon.ch', 'cyon', 'mail.cyon.ch'],
    ['mx01.p.bluenet.ch', 'bluewin', 'imaps.bluewin.ch'],
    ['mx.vodafonemail.de', 'vodafone', 'imap.vodafonemail.de'],
    ['securemx01.mailplug.com', 'mailplug', 'imap.mailplug.co.kr'],
  ];
  for (const [mx, id, imapHost] of cases) {
    const preset = findMailHostPresetByMx(mx);
    assert.equal(preset?.id, id, mx);
    assert.equal(preset?.imapHost, imapHost, mx);
  }
  // Locaweb also runs other brands' mail under locaweb.com.br; those users do
  // not sign in at email-ssl.com.br, so only the exact Locaweb MX names count.
  assert.equal(findMailHostPresetByMx('mx1.r7.email.locaweb.com.br'), null);
  assert.equal(findMailHostPresetByMx('mx.core.locaweb.com.br.evil.example'), null);
});

test('app-password providers are flagged with somewhere to go', () => {
  // The point of the flag is to replace a guess about credentials with a fact,
  // so it is worthless without the link that acts on it.
  for (const preset of MAIL_HOST_PRESETS) {
    if (preset.requiresAppPassword) {
      assert.ok(preset.appPasswordHelpUrl, `${preset.id} claims an app password with no link`);
      assert.ok(preset.appPasswordHelpUrl?.startsWith('https://'), preset.id);
    }
  }
  assert.equal(prefillFromEmail('someone@yahoo.com')?.requiresAppPassword, true);
  assert.equal(prefillFromEmail('someone@gmx.net')?.requiresAppPassword, false);
  // Gmail: the generic form has to say the same thing the Gmail card says,
  // because a Google account password cannot authenticate a mail client no
  // matter which door the user came through.
  assert.equal(prefillFromEmail('someone@gmail.com')?.requiresAppPassword, true);
});

test('every entry is internally consistent', () => {
  const ids = new Set<string>();
  for (const preset of MAIL_HOST_PRESETS) {
    assert.ok(!ids.has(preset.id), `duplicate id ${preset.id}`);
    ids.add(preset.id);
    assert.ok(preset.domains?.length || preset.hostSuffixes?.length, `${preset.id} is unreachable`);
    for (const port of [preset.imapPort, preset.smtpPort]) {
      assert.ok(Number.isInteger(port) && port > 0 && port < 65536, `${preset.id} port ${port}`);
    }
    // An implicit-TLS entry on a STARTTLS port (or the reverse) is the exact
    // mismatch this table exists to remove, so it must not be in the table.
    assert.equal(preset.imapSecurity, preset.imapPort === 143 ? 'starttls' : 'tls', preset.id);
    if (preset.smtpPort === 465) assert.equal(preset.smtpSecurity, 'tls', preset.id);
    if (preset.smtpPort === 587 || preset.smtpPort === 25) assert.equal(preset.smtpSecurity, 'starttls', preset.id);
  }
});

test('a Google mailbox is recognised from the address or from the host', () => {
  assert.equal(findMailHostPreset({ email: 'me@gmail.com' })?.id, 'gmail');
  assert.equal(findMailHostPreset({ email: 'me@googlemail.com' })?.id, 'gmail');
  // A Google Workspace custom domain says nothing in its address; the mail
  // host is the only thing that identifies it, and that is the half of the
  // lookup that exists for exactly this case.
  assert.equal(findMailHostPreset({ email: 'me@example.com', host: 'imap.gmail.com' })?.id, 'gmail');

  const prefill = prefillFromEmail('me@gmail.com');
  assert.equal(prefill?.imapHost, 'imap.gmail.com');
  assert.equal(prefill?.imapPort, 993);
  assert.equal(prefill?.smtpHost, 'smtp.gmail.com');
  assert.equal(prefill?.smtpPort, 465);
});

// ─── Personal Microsoft addresses (microsoft-accounts.ts) ─────────────────────

import {
  isMicrosoftConsumerAddress,
  isMicrosoftConsumerDomain,
  microsoftAccountErrorBody,
  MICROSOFT_ACCOUNT_USE_OUTLOOK,
} from './microsoft-accounts.ts';

test('personal Microsoft addresses are recognised, including country variants', () => {
  for (const email of [
    'a@outlook.com', 'a@hotmail.com', 'a@live.com', 'a@msn.com',
    'a@hotmail.no', 'a@outlook.de', 'a@live.co.uk', 'a@hotmail.co.uk',
    'a@outlook.com.br', 'a@live.no', 'a@live.nl', 'A@Outlook.COM', ' a@hotmail.fr ',
  ]) {
    assert.equal(isMicrosoftConsumerAddress(email), true, email);
  }
});

test('custom domains, lookalikes and Microsoft 365 business domains are never matched', () => {
  for (const email of [
    'a@example.com', 'a@mcpemails.com', 'a@contoso.onmicrosoft.com', 'a@microsoft.com',
    'a@outlook.example.org', 'a@myoutlook.com', 'a@live.io', 'a@outlook.io', 'a@live.dev',
    'a@hotmail.co', 'a@msn.org', 'outlook.com', '',
  ]) {
    assert.equal(isMicrosoftConsumerAddress(email), false, email);
  }
  assert.equal(isMicrosoftConsumerDomain('outlook.com'), true);
});

test('the refusal carries the code the connect modal maps to its headline', () => {
  const body = microsoftAccountErrorBody();
  assert.equal(body.error_code, MICROSOFT_ACCOUNT_USE_OUTLOOK);
  assert.equal(body.error_code, 'microsoft_account_use_outlook');
  assert.match(body.error, /Outlook/);
});

test('a Microsoft 365 host is refused with a code the modal and the IMAP route both know', async () => {
  const { microsoft365HostErrorBody, MICROSOFT365_USE_OUTLOOK } = await import('./microsoft-accounts.ts');
  const { readFileSync } = await import('node:fs');
  const body = microsoft365HostErrorBody();
  assert.equal(body.error_code, MICROSOFT365_USE_OUTLOOK);
  const modal = readFileSync(new URL('../../../components/dashboard/ConnectModal.jsx', import.meta.url), 'utf8');
  assert.ok(modal.includes(`${MICROSOFT365_USE_OUTLOOK}: 'connect.errorMicrosoft365HostShort'`));
  const route = readFileSync(new URL('../../../app/api/inboxes/imap/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('if (isMicrosoftMailHost(imapHost)) {'));
  // Only the IMAP host is refused: SMTP AUTH can still be enabled per tenant.
  assert.ok(!route.includes('isMicrosoftMailHost(smtpHost)'));
});

test('Mailplug is recognised from its host and needs an app password', () => {
  // A Mailplug account password is refused from mail clients with
  // "NO 553 sorry, that password allowed relay (#5.7.5)"; only an app password works.
  const preset = findMailHostPreset({ email: 'someone@example.co.kr', host: 'imap.mailplug.co.kr' });
  assert.equal(preset?.id, 'mailplug');
  assert.equal(preset?.requiresAppPassword, true);
  assert.equal(preset?.smtpHost, 'smtp.mailplug.co.kr');
  assert.equal(preset?.smtpPort, 465);
  assert.equal(findMailHostPreset({ host: 'smtp.mailplug.co.kr' })?.id, 'mailplug');
});

test('the 2026-12-02 presets resolve from the address or the typed host', () => {
  const byEmail: [string, string, string][] = [
    ['me@btinternet.com', 'bt', 'mail.btinternet.com'],
    ['me@sky.com', 'sky', 'imap.tools.sky.com'],
    ['me@talktalk.net', 'talktalk', 'mail.talktalk.net'],
    ['me@ntlworld.com', 'virgin-media', 'imap.virginmedia.com'],
    ['me@blueyonder.co.uk', 'virgin-media', 'imap.virginmedia.com'],
    ['me@telefonica.net', 'movistar', 'imap.telefonica.net'],
    ['me@bbox.fr', 'bouygues', 'imap.bbox.fr'],
    ['me@fastwebnet.it', 'fastweb', 'imap.fastwebnet.it'],
    ['me@proximus.be', 'proximus', 'imap.proximus.be'],
    ['me@sympatico.ca', 'bell', 'imap.bell.net'],
    ['me@charter.net', 'spectrum-charter', 'mobile.charter.net'],
    ['me@tampabay.rr.com', 'spectrum-brighthouse', 'mail.brighthouse.com'],
    ['me@nc.rr.com', 'spectrum-twc', 'mail.twc.com'],
    ['me@twc.com', 'spectrum-twc', 'mail.twc.com'],
    ['me@xs4all.nl', 'xs4all', 'imap.xs4all.nl'],
    ['me@ukr.net', 'ukr-net', 'imap.ukr.net'],
    ['me@msa.hinet.net', 'hinet', 'msa.hinet.net'],
    ['me@att.net', 'att', 'imap.mail.att.net'],
    ['me@sbcglobal.net', 'att', 'imap.mail.att.net'],
    ['me@bellsouth.net', 'att', 'imap.mail.att.net'],
  ];
  for (const [email, id, imapHost] of byEmail) {
    const preset = findMailHostPreset({ email });
    assert.equal(preset?.id, id, email);
    assert.equal(preset?.imapHost, imapHost, email);
  }
  const byHost: [string, string][] = [
    ['imap.purelymail.com', 'purelymail'],
    ['imap.domeneshop.no', 'domeneshop'],
    ['imap.qiye.aliyun.com', 'alibaba-mail'],
    ['imap.exmail.qq.com', 'tencent-exmail'],
    ['imap.123-reg.co.uk', '123-reg'],
    ['mail.livemail.co.uk', 'fasthosts'],
    ['imap.porkbun.com', 'porkbun'],
    ['wes1-imap2.wedos.net', 'wedos'],
    ['mail.simply.com', 'simply'],
    ['sslin.df.eu', 'domainfactory'],
    ['imap.hostnet.nl', 'hostnet'],
    ['mail.antagonist.nl', 'antagonist'],
    ['pop.securemail.pro', 'register-it'],
  ];
  for (const [host, id] of byHost) {
    assert.equal(findMailHostPreset({ email: 'me@example.org', host })?.id, id, host);
  }
  // Exmail's hosts must not be read as consumer QQ Mail, nor the reverse.
  assert.equal(findMailHostPreset({ host: 'imap.qq.com' })?.id, 'qq');
  // GoDaddy's secureserver.net is not labelled 123 Reg.
  assert.equal(findMailHostPreset({ host: 'imap.secureserver.net' }), null);
});

test('Virgin Media and ukr.net refuse the account password, so both carry the flag and a link', () => {
  for (const email of ['me@virginmedia.com', 'me@ukr.net']) {
    const prefill = prefillFromEmail(email);
    assert.equal(prefill?.requiresAppPassword, true, email);
    assert.match(String(prefill?.appPasswordHelpUrl), /^https:\/\//, email);
  }
});

test('MX names for Yahoo, AOL and Infomaniak custom domains find their provider', () => {
  assert.equal(findMailHostPresetByMx('mta6.am0.yahoodns.net')?.id, 'yahoo');
  assert.equal(findMailHostPresetByMx('mx-biz.mail.am0.yahoodns.net')?.id, 'yahoo');
  assert.equal(findMailHostPresetByMx('mx-aol.mail.gm0.yahoodns.net')?.id, 'aol');
  assert.equal(findMailHostPresetByMx('mx-eu.mail.am0.yahoodns.net')?.id, 'yahoo');
  assert.equal(findMailHostPresetByMx('mx-tw.mail.gm0.yahoodns.net')?.id, 'yahoo');
  assert.equal(findMailHostPresetByMx('mx-apac.mail.gm0.yahoodns.net')?.id, 'yahoo');
  // AT&T and Rogers are hosted on Yahoo's platform under am0 but are not Yahoo.
  assert.equal(findMailHostPresetByMx('mx-att.mail.am0.yahoodns.net')?.id, 'att');
  assert.equal(findMailHostPresetByMx('mx-rogers.mail.am0.yahoodns.net'), null);
  assert.equal(findMailHostPresetByMx('fwd1.porkbun.com'), null);
  assert.equal(findMailHostPresetByMx('mta-gw.infomaniak.ch')?.id, 'infomaniak');
  assert.equal(findMailHostPresetByMx('mail.register.it')?.id, 'register-it');
  assert.equal(findMailHostPresetByMx('jp1-aspmx1.worksmobile.com')?.id, 'line-works');
  assert.equal(findMailHostPresetByMx('hzmx01.mxmail.netease.com')?.id, 'netease-qiye');
  // Rebel and Network Solutions share a mail platform with other brands.
  assert.equal(findMailHostPresetByMx('mx002.rebel.xion.oxcs.net')?.id, 'rebel');
  assert.equal(findMailHostPresetByMx('mx004.netsol.xion.oxcs.net')?.id, 'network-solutions');
  assert.equal(findMailHostPresetByMx('mx001.mnic.xion.oxcs.net'), null);
});

test('findMxAccountHost only accepts a per-account ALL-INKL name', () => {
  assert.equal(findMxAccountHost('w0123456.kasserver.com')?.id, 'all-inkl');
  assert.equal(findMxAccountHost('W01A2B3C.kasserver.com.')?.id, 'all-inkl');
  assert.equal(findMxAccountHost('allinkl.kasserver.com'), null);
  assert.equal(findMxAccountHost('w0123456.kasserver.com.evil.example'), null);
});

test('mailbox.org recognises primary addresses and hosted MX records without forcing 2FA', () => {
  const preset = prefillFromEmail('user@mailbox.org');
  assert.equal(preset?.imapHost, 'imap.mailbox.org');
  assert.equal(preset?.smtpHost, 'smtp.mailbox.org');
  assert.equal(preset?.requiresAppPassword, false);
  assert.equal(findMailHostPresetByMx('mx1.mailbox.org.')?.id, 'mailbox-org');
  assert.equal(findMailHostPresetByMx('mx1.notmailbox.org'), null);
});

test('Chinese consumer mail: each address gets its own servers, at once', () => {
  // [address domain, preset, server name after imap./smtp., takes a code instead of the password]
  const cases: [string, string, string, boolean][] = [
    ['163.com', 'netease-163', '163.com', true],
    ['126.com', 'netease-126', '126.com', true],
    ['yeah.net', 'netease-yeah', 'yeah.net', true],
    ['vip.163.com', 'netease-vip-163', 'vip.163.com', true],
    ['vip.126.com', 'netease-vip-126', 'vip.126.com', true],
    ['188.com', 'netease-188', '188.com', true],
    ['sina.com', 'sina', 'sina.com', true],
    ['sina.cn', 'sina-cn', 'sina.cn', true],
    ['vip.sina.com', 'sina-vip', 'vip.sina.com', true],
    ['139.com', 'china-mobile-139', '139.com', true],
    ['qq.com', 'qq', 'qq.com', true],
    ['foxmail.com', 'qq', 'qq.com', true],
    ['vip.qq.com', 'qq', 'qq.com', true],
    ['189.cn', 'china-telecom-189', '189.cn', false],
    ['sohu.com', 'sohu', 'sohu.com', false],
    ['aliyun.com', 'aliyun-personal', 'aliyun.com', false],
  ];
  for (const [domain, id, server, code] of cases) {
    const found = prefillFromEmail(`someone@${domain}`);
    assert.equal(found?.provider, id, domain);
    assert.deepEqual(
      [found?.imapHost, found?.imapPort, found?.imapSecurity, found?.smtpHost, found?.smtpPort, found?.smtpSecurity],
      [`imap.${server}`, 993, 'tls', `smtp.${server}`, 465, 'tls'],
      domain,
    );
    assert.equal(found?.requiresAppPassword, code, domain);
    // A typed host finds the same row, so the steps fit there too.
    assert.equal(findMailHostPreset({ host: `imap.${server}` })?.id, id, server);
  }
});

test('Chinese company mail is found by its MX, never as the free service next door', () => {
  const cases: [string, string, string, string][] = [
    ['mx.qiye.163.com', 'netease-qiye-north', 'imap.qiye.163.com', 'smtp.qiye.163.com'],
    ['mx2.qiye.163.com', 'netease-qiye-north', 'imap.qiye.163.com', 'smtp.qiye.163.com'],
    ['qiye163mx01.mxmail.netease.com', 'netease-qiye-north', 'imap.qiye.163.com', 'smtp.qiye.163.com'],
    ['qiye163mx02.mxmail.netease.com', 'netease-qiye-north', 'imap.qiye.163.com', 'smtp.qiye.163.com'],
    ['hzmx01.mxmail.netease.com', 'netease-qiye', 'imaphz.qiye.163.com', 'smtphz.qiye.163.com'],
    ['hzmx02.mxmail.netease.com', 'netease-qiye', 'imaphz.qiye.163.com', 'smtphz.qiye.163.com'],
    ['mx1.feishu.cn', 'feishu', 'imap.feishu.cn', 'smtp.feishu.cn'],
    ['mx3.feishu.cn', 'feishu', 'imap.feishu.cn', 'smtp.feishu.cn'],
    ['mxbiz1.qq.com', 'tencent-exmail', 'imap.exmail.qq.com', 'smtp.exmail.qq.com'],
    ['mxn.mxhichina.com', 'alibaba-mail', 'imap.qiye.aliyun.com', 'smtp.qiye.aliyun.com'],
  ];
  for (const [exchange, id, imapHost, smtpHost] of cases) {
    const preset = findMailHostPresetByMx(exchange);
    assert.deepEqual([preset?.id, preset?.imapHost, preset?.smtpHost], [id, imapHost, smtpHost], exchange);
  }
  assert.equal(findMailHostPreset({ host: 'imap.qiye.163.com' })?.id, 'netease-qiye-north');
  assert.equal(findMailHostPreset({ host: 'imaphz.qiye.163.com' })?.id, 'netease-qiye');
});

test('a Chinese reader gets the names those services go by', () => {
  assert.equal(providerNameIn('zh', 'QQ Mail'), 'QQ邮箱');
  assert.equal(providerNameIn('en', 'QQ Mail'), 'QQ Mail');
  assert.equal(providerNameIn('zh', 'Fastmail'), 'Fastmail');
  for (const id of ['qq', 'netease-163', 'netease-126', 'netease-yeah', 'netease-vip-163', 'netease-vip-126', 'netease-188', 'sina', 'sina-cn',
    'sina-vip', 'sohu', 'china-mobile-139', 'china-telecom-189', 'aliyun-personal', 'alibaba-mail', 'tencent-exmail', 'netease-qiye',
    'netease-qiye-north', 'feishu']) {
    const label = MAIL_HOST_PRESETS.find((preset) => preset.id === id)?.label ?? '';
    assert.match(providerNameIn('zh', label), /邮箱$/, id);
  }
});
