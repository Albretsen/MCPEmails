/**
 * Run: npm run test:server-finder
 *
 * The finder's rules, against a made-up internet: `hosts` says which address a
 * name has, `servers` what answers there and which names its certificate has.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { MxRecord } from './autodiscover.ts';
import { findMailServers, isLookalikeDomain, type ProbeTarget, type ServerFinderDeps } from './server-finder.ts';

interface World {
  hosts?: Record<string, string>;
  /** "address:port" -> names on the certificate there. None: one nobody trusts. */
  servers?: Record<string, string[]>;
  cnames?: Record<string, string>;
  ptr?: Record<string, string>;
  /** "address:port" -> name asked for -> the certificate it has for that name. */
  perName?: Record<string, Record<string, string[]>>;
  /** Milliseconds before "address:port" answers. */
  slow?: Record<string, number>;
}

const covers = (names: string[], host: string) => names.some((name) =>
  name === host || (name.startsWith('*.') && host.endsWith(name.slice(1)) && !host.slice(0, -name.length + 1).includes('.')));

function world({ hosts = {}, servers = {}, perName = {}, cnames = {}, ptr = {}, slow = {} }: World) {
  const dialled: string[] = [];
  const asked: string[] = [];
  const deps: ServerFinderDeps = {
    address: async (host) => { asked.push(host); return hosts[host] ?? null; },
    probe: async ({ host, address, port }: ProbeTarget) => {
      dialled.push(`${host}@${address}:${port}`);
      const names = perName[`${address}:${port}`]?.[host] ?? servers[`${address}:${port}`];
      await new Promise((resolve) => setTimeout(resolve, slow[`${address}:${port}`] ?? 0));
      if (!names) return { ok: false, untrusted: false, cert: null };
      if (covers(names, host)) return { ok: true };
      return { ok: false, untrusted: true, cert: names.length ? { subjectaltname: names.map((name) => `DNS:${name}`).join(', ') } : null };
    },
    alias: {
      resolveCname: async (host) => { if (!cnames[host]) throw new Error('ENODATA'); return [cnames[host]]; },
      reverse: async (address) => (ptr[address] ? [ptr[address]] : []),
      lookup: async (host) => (hosts[host] ? [hosts[host]] : []),
    },
  };
  return { deps, dialled, asked };
}

const mx = (...exchanges: string[]): MxRecord[] => exchanges.map((exchange, i) => ({ exchange, priority: (i + 1) * 10 }));
const find = (domain: string, records: MxRecord[], deps: ServerFinderDeps) => findMailServers(domain, records, deps, 20);
const OWN = '203.0.113.10';

test('mail.example.com answers for both', async () => {
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'firma-eksempel.no': OWN },
    servers: { [`${OWN}:993`]: ['mail.firma-eksempel.no'], [`${OWN}:465`]: ['mail.firma-eksempel.no'] },
  });
  assert.deepEqual(await find('firma-eksempel.no', mx('mail.firma-eksempel.no'), deps), {
    source: 'probe',
    imap: { host: 'mail.firma-eksempel.no', port: 993, security: 'tls' },
    smtp: { host: 'mail.firma-eksempel.no', port: 465, security: 'tls' },
  });
});

test('a DNS alias of a known provider beats a server that answers', async () => {
  for (const label of ['imap', 'autoconfig']) {
    const { deps } = world({
      hosts: { 'mail.firma-eksempel.it': OWN },
      servers: { [`${OWN}:993`]: ['mail.firma-eksempel.it'], [`${OWN}:465`]: ['mail.firma-eksempel.it'] },
      cnames: { [`${label}.firma-eksempel.it`]: 'imaps.aruba.it' },
    });
    const found = await find('firma-eksempel.it', mx('mx.firma-eksempel.it'), deps);
    assert.equal(found?.source, 'cname');
    assert.equal(found?.imap.host, 'imaps.aruba.it');
    assert.equal(found?.smtp.host, 'smtps.aruba.it');
  }
});

test('shared hosting: the certificate name on the same machine is returned', async () => {
  const names = ['s28.vert-eksempel.net'];
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 's28.vert-eksempel.net': OWN },
    servers: { [`${OWN}:993`]: names, [`${OWN}:465`]: names },
  });
  const found = await find('firma-eksempel.no', mx('firma-eksempel.no'), deps);
  assert.equal(found?.imap.host, 's28.vert-eksempel.net');
  assert.equal(found?.smtp.host, 's28.vert-eksempel.net');
});

test('a machine with a certificate per name is asked for each name it has', async () => {
  const other = '203.0.113.12';
  const at = (port: number) => `${OWN}:${port}`;
  const own = { 'firma-eksempel.no': ['firma-eksempel.no'] };
  const { deps, dialled } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'firma-eksempel.no': OWN, 'imap.firma-eksempel.no': other },
    servers: { [at(993)]: ['vert-eksempel.net'], [at(465)]: ['vert-eksempel.net'] },
    perName: { [at(993)]: own, [at(465)]: own },
  });
  assert.equal((await find('firma-eksempel.no', mx('mail.firma-eksempel.no'), deps))?.imap.host, 'firma-eksempel.no');
  assert.ok(!dialled.includes(`imap.firma-eksempel.no@${at(993)}`), 'a name on another machine is not asked here');
});

test('a bad certificate for one name does not hide a good one on the same machine', async () => {
  const at = (port: number) => `${OWN}:${port}`;
  const hosts = { 'mail.firma-eksempel.no': OWN, 'imap.firma-eksempel.no': OWN };
  const good = { 'imap.firma-eksempel.no': ['imap.firma-eksempel.no'] };
  const { deps } = world({ hosts, servers: { [at(993)]: [], [at(465)]: [] }, perName: { [at(993)]: good, [at(465)]: good } });
  const found = await find('firma-eksempel.no', mx('mx.firma-eksempel.no'), deps);
  assert.equal(found?.imap.host, 'imap.firma-eksempel.no');
  assert.equal(found?.smtp.host, 'imap.firma-eksempel.no');
  // Where nobody answers, another name would only cost another timeout.
  const gone = world({ hosts });
  assert.equal(await find('firma-eksempel.no', mx('mx.firma-eksempel.no'), gone.deps), null);
  assert.equal(gone.dialled.length, 1);
});

test('the mail host\'s own name for the machine `mail.` is on', async () => {
  const names = ['mail.vert-eksempel.net', 'www.vert-eksempel.net'];
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'mail.vert-eksempel.net': OWN, 'mx1.vert-eksempel.net': '203.0.113.41' },
    servers: { [`${OWN}:993`]: ['*.vert-eksempel.net'], [`${OWN}:587`]: names },
  });
  assert.deepEqual(await find('firma-eksempel.no', mx('mx1.vert-eksempel.net'), deps), {
    source: 'probe',
    imap: { host: 'mail.vert-eksempel.net', port: 993, security: 'tls' },
    smtp: { host: 'mail.vert-eksempel.net', port: 587, security: 'starttls' },
  });
});

test('a certificate name on ANOTHER machine is never used', async () => {
  const names = ['mail.fremmed-eksempel.net'];
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'mail.fremmed-eksempel.net': '203.0.113.99' },
    servers: { [`${OWN}:993`]: names, [`${OWN}:465`]: names },
  });
  assert.equal(await find('firma-eksempel.no', mx('mail.firma-eksempel.no'), deps), null);
});

test('the website machine counts only when mail runs on it too', async () => {
  const site = '203.0.113.50';
  const apart = world({
    hosts: { 'firma-eksempel.no': site, 'mx1.mottak-eksempel.com': '203.0.113.60' },
    servers: { [`${site}:993`]: ['firma-eksempel.no'], [`${site}:465`]: ['firma-eksempel.no'] },
  });
  assert.equal(await find('firma-eksempel.no', mx('mx1.mottak-eksempel.com'), apart.deps), null);
  assert.ok(!apart.dialled.some((entry) => entry.includes(site)));

  const same = world({
    hosts: { 'firma-eksempel.no': site, 'mail.firma-eksempel.no': site },
    servers: { [`${site}:993`]: ['firma-eksempel.no'], [`${site}:465`]: ['firma-eksempel.no'] },
  });
  assert.equal((await find('firma-eksempel.no', mx('mail.firma-eksempel.no'), same.deps))?.imap.host, 'firma-eksempel.no');
});

test('no mail exchanger, a null one, or a lookalike domain: nothing is even looked up', async () => {
  const everything = { hosts: { 'mail.gmial.com': OWN, 'mail.firma-eksempel.no': OWN }, servers: { [`${OWN}:993`]: ['*.gmial.com'], [`${OWN}:465`]: ['*.gmial.com'] } };
  for (const [domain, records] of [['firma-eksempel.no', []], ['firma-eksempel.no', mx('.')], ['gmial.com', mx('mail.gmial.com')], ['localhost', mx('mail.localhost')], ['firma.internal', mx('mail.firma.internal')]] as const) {
    const { deps, dialled, asked } = world(everything);
    assert.equal(await find(domain, [...records], deps), null);
    assert.equal(dialled.length + asked.length, 0, domain);
  }
});

test('lookalikes of mailboxes many people have, and names that only sound close', () => {
  for (const domain of [
    'gmial.com', 'gmai.com', 'gmaill.com', 'gnail.com', 'gmail.co', 'gmail.cm', 'gmall.com', 'hotmal.com', 'hotmial.com', 'outlok.com', 'yaho.com', 'yahooo.com', 'iclod.com',
    'fmail.com', 'hmail.com', 'gmailcom.com', 'hotmal.fr', 'comcats.net', 't-onlin.de', 'protonmai.com', 'lvie.com', 'aoll.com', 'gmx.co',
  ]) assert.equal(isLookalikeDomain(domain), true, domain);
  for (const domain of ['example.com', 'gemal.no', 'outlaw.com', 'hotelmail.com', 'yachtclub.org', 'mail.bg', 'email.it', 'firma-eksempel.no']) {
    assert.equal(isLookalikeDomain(domain), false, domain);
  }
});

test('no name is built that a stranger could register', async () => {
  const stranger = '203.0.113.66';
  const answers = (...hosts: string[]): World => ({
    hosts: Object.fromEntries(hosts.map((host) => [host, stranger])),
    servers: { [`${stranger}:993`]: hosts, [`${stranger}:465`]: hosts },
  });
  // Under the ending the MX host's domain was registered in.
  for (const [host, ending] of [['smallhost.co.il', 'co.il'], ['host-eksempel.com.pl', 'com.pl'], ['host-eksempel.net.br', 'net.br'], ['host-eksempel.duckdns.org', 'duckdns.org']]) {
    const { deps, asked } = world(answers(`imap.${ending}`, `mail.${ending}`));
    assert.equal(await find('firma-eksempel.no', mx(`mx.${host}`), deps), null, ending);
    assert.ok(!asked.some((name) => name.endsWith(`l.${ending}`) && !name.endsWith(host)), asked.join(' '));
    const own = world(answers(`imap.${host}`));
    assert.equal((await find('firma-eksempel.no', mx(`mx.${host}`), own.deps))?.imap.host, `imap.${host}`);
  }
  // Under an ending typed as if it were the domain.
  for (const ending of ['co.il', 'com.br', 'duckdns.org']) {
    const { deps, asked } = world(answers(`mail.${ending}`));
    assert.equal(await find(ending, mx(`mail.${ending}`), deps), null, ending);
    assert.equal(asked.length, 0);
  }
  // By changing "imap" to "smtp" in the registered part of a name.
  const { deps } = world({
    hosts: { 'imapwerk.de': OWN, 'mail.imapwerk.de': OWN, 'smtpwerk.de': stranger },
    servers: { [`${OWN}:993`]: ['imapwerk.de'], [`${stranger}:465`]: ['smtpwerk.de'] },
  });
  assert.equal(await find('imapwerk.de', mx('mail.imapwerk.de'), deps), null);
});

test('a name that means something else on another network is never returned', async () => {
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'srv1.internal': OWN, 'smtp.firma-eksempel.no': '203.0.113.21' },
    servers: { [`${OWN}:993`]: ['srv1.internal'], '203.0.113.21:465': ['smtp.firma-eksempel.no'] },
  });
  assert.equal(await find('firma-eksempel.no', mx('mail.firma-eksempel.no'), deps), null);
});

test('a security gateway is not dialled, the domain\'s own mail server is', async () => {
  const gateway = '203.0.113.77';
  const { deps, dialled } = world({
    hosts: { 'mail.firma-eksempel.no': OWN, 'eu-smtp-inbound-1.mimecast.com': gateway },
    servers: { [`${OWN}:993`]: ['mail.firma-eksempel.no'], [`${OWN}:465`]: ['mail.firma-eksempel.no'], [`${gateway}:993`]: ['eu-smtp-inbound-1.mimecast.com'], [`${gateway}:465`]: ['eu-smtp-inbound-1.mimecast.com'] },
  });
  assert.equal((await find('firma-eksempel.no', mx('eu-smtp-inbound-1.mimecast.com'), deps))?.imap.host, 'mail.firma-eksempel.no');
  assert.ok(!dialled.some((entry) => entry.includes(gateway)));
});

test('the outgoing server: smtp for imap, port 587 when 465 is closed, and none means no answer', async () => {
  const out = '203.0.113.20';
  const hosts = { 'imap.firma-eksempel.no': OWN, 'smtp.firma-eksempel.no': out };
  const starttls = world({ hosts, servers: { [`${OWN}:993`]: ['imap.firma-eksempel.no'], [`${out}:587`]: ['smtp.firma-eksempel.no'] } });
  assert.deepEqual((await find('firma-eksempel.no', mx('mx.firma-eksempel.no'), starttls.deps))?.smtp, { host: 'smtp.firma-eksempel.no', port: 587, security: 'starttls' });
  const closed = world({ hosts, servers: { [`${OWN}:993`]: ['imap.firma-eksempel.no'] } });
  assert.equal(await find('firma-eksempel.no', mx('mx.firma-eksempel.no'), closed.deps), null);
});

test('one slow name server does not hold up the rest', async () => {
  const { deps } = world({
    hosts: { 'mail.firma-eksempel.no': OWN },
    servers: { [`${OWN}:993`]: ['mail.firma-eksempel.no'], [`${OWN}:465`]: ['mail.firma-eksempel.no'] },
  });
  const never = new Promise<never>(() => {});
  const slow: ServerFinderDeps = { ...deps, address: (host) => (host.startsWith('mail.') ? deps.address(host) : never), alias: { ...deps.alias, resolveCname: () => never } };
  assert.equal((await find('firma-eksempel.no', mx('mx.mottak-eksempel.com'), slow))?.imap.host, 'mail.firma-eksempel.no');
});

test('two names for one machine: it is asked once, under the better one', async () => {
  const name = (label: string) => `${label}.firma-eksempel.no`;
  const ask = async (better: string, worse: string, dnsMs: number, hanging?: string) => {
    const names = [name(better), name(worse)];
    const { deps, dialled } = world({ hosts: { [name(worse)]: OWN }, servers: { [`${OWN}:993`]: names, [`${OWN}:465`]: names } });
    const late = new Promise<string>((resolve) => { setTimeout(resolve, dnsMs, OWN); });
    const address = (host: string) => (host === name(better) ? late : hanging && host === name(hanging) ? new Promise<never>(() => {}) : deps.address(host));
    const found = await Promise.race([find('firma-eksempel.no', mx(name('mx')), { ...deps, address }), new Promise<null>((resolve) => { setTimeout(resolve, 2000, null); })]);
    await late;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { host: found?.imap.host, times: dialled.filter((server) => server.endsWith(':993')).length };
  };
  assert.deepEqual(await ask('mail', 'imap', 30), { host: name('mail'), times: 1 });
  assert.deepEqual(await ask('imap', 'mx', 30), { host: name('imap'), times: 1 });
  // A name server that hardly answers is not waited for, and does not undo the order of the rest.
  assert.deepEqual(await ask('mail', 'imap', 400), { host: name('imap'), times: 1 });
  assert.deepEqual(await ask('imap', 'mx', 30, 'mail'), { host: name('imap'), times: 1 });
});

test('mail. wins over the MX, unless it is much slower', async () => {
  const other = '203.0.113.30';
  const setup = (delay: number): World => ({
    hosts: { 'mail.firma-eksempel.no': OWN, 'mx.mottak-eksempel.com': other },
    servers: { [`${OWN}:993`]: ['mail.firma-eksempel.no'], [`${OWN}:465`]: ['mail.firma-eksempel.no'], [`${other}:993`]: ['mx.mottak-eksempel.com'], [`${other}:465`]: ['mx.mottak-eksempel.com'] },
    slow: { [`${OWN}:993`]: delay },
  });
  const records = mx('mx.mottak-eksempel.com');
  assert.equal((await find('firma-eksempel.no', records, world(setup(5)).deps))?.imap.host, 'mail.firma-eksempel.no');
  assert.equal((await find('firma-eksempel.no', records, world(setup(400)).deps))?.imap.host, 'mx.mottak-eksempel.com');
});

test('the mail host\'s own imap name, when the MX only receives', async () => {
  const box = '203.0.113.40';
  const { deps } = world({
    hosts: { 'mx00.vert-eksempel.net': '203.0.113.41', 'imap.vert-eksempel.net': box, 'smtp.vert-eksempel.net': box },
    servers: { [`${box}:993`]: ['*.vert-eksempel.net'], [`${box}:465`]: ['*.vert-eksempel.net'] },
  });
  const found = await find('firma-eksempel.no', mx('mx00.vert-eksempel.net'), deps);
  assert.equal(found?.imap.host, 'imap.vert-eksempel.net');
  assert.equal(found?.smtp.host, 'smtp.vert-eksempel.net');
});

test('Cloudflare\'s name for the hidden machine is dialled, never returned', async () => {
  const hidden = '_dc-mx.13539f7bd10d.firma-eksempel.no';
  const names = ['cp71.vert-eksempel.net'];
  const servers = { [`${OWN}:993`]: names, [`${OWN}:465`]: names };
  const proven = world({ hosts: { [hidden]: OWN, 'cp71.vert-eksempel.net': OWN }, servers });
  assert.equal((await find('firma-eksempel.no', mx(hidden), proven.deps))?.imap.host, 'cp71.vert-eksempel.net');
  const unproven = world({ hosts: { [hidden]: OWN }, servers: { [`${OWN}:993`]: ['*.13539f7bd10d.firma-eksempel.no'], [`${OWN}:465`]: ['*.13539f7bd10d.firma-eksempel.no'] } });
  assert.equal(await find('firma-eksempel.no', mx(hidden), unproven.deps), null);
});

test('real domains one character from a Chinese mail service are looked up', () => {
  for (const domain of ['263.com', '88.com', 'sika.com']) assert.equal(isLookalikeDomain(domain), false, domain);
  for (const domain of ['1163.com', '16.com', 'sinna.com', '136.com']) assert.equal(isLookalikeDomain(domain), true, domain);
});

test('the MX owner\'s own mail names are not tried when it is a free mail service', async () => {
  const free = '203.0.113.20';
  const { deps, asked } = world({
    hosts: { 'imap.163.com': free, 'mail.163.com': free },
    servers: { [`${free}:993`]: ['*.163.com'], [`${free}:465`]: ['*.163.com'] },
  });
  assert.equal(await find('firma-eksempel.no', mx('mx9.newname.163.com'), deps), null);
  const tried = new Set(asked);
  assert.ok(!tried.has('imap.163.com') && !tried.has('mail.163.com'), asked.join(' '));
});
