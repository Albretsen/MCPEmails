/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTicket, prepareConsent, consentCallback } from '../src/onboarding/consentFlow.ts';

const now = 1900000000000;
const token = (letter: string) => letter.repeat(43);
const raw = ['claude', now + 120000, token('A'), token('B'), token('C')].join('.');
const start = 'mcpemails-dev://consent/start?ticket=' + raw;
const ticket = parseTicket(start, now)!;
const challenge = token('N');
const proof = token('P');
const query = '?ticket=' + raw + '&nonce=' + challenge;
const accepted = consentCallback + query + '&proof=' + proof;
const response = { user: {id:'account'}, workspaceId:'workspace', client:'claude' };

function fixture() {
  const states: string[] = [];
  const controller = new AbortController();
  const f = {
    states, controller, elapsed:0, verify:true, foreground:true,
    callback: accepted as string | undefined,
    before: { ...response, prepared:true }, after:{ ...response, paired:true },
    deps: {
      userId:'account', workspaceId:'workspace', signal:controller.signal,
      now: () => now, elapsed: (): number => f.elapsed,
      async nonce() { return challenge; },
      async foreground(): Promise<boolean> { states.push('foreground'); return f.foreground; },
      async verify(): Promise<boolean> { states.push('verify'); return f.verify; },
      async browser(url: string): Promise<string | undefined> {
        states.push('browser');
        assert.equal(url,'https://staging.mcpemails.com/api/mobile/consent' + query);
        return f.callback;
      },
      async request<T>(path: string, options?: {method?:string; body?:unknown;signal?:AbortSignal}) {
        assert.equal(path, '/consent');
        assert.equal(options?.method,'POST');
        assert.equal(options?.signal,controller.signal);
        const prepare = (options?.body as {prepare?:boolean}).prepare;
        states.push(prepare ? 'prepare' : 'pair');
        assert.deepEqual(options?.body, {ticket:raw, nonce:challenge, workspaceId:'workspace', ...(prepare ? {prepare:true} : {proof})});
        return (prepare ? f.before : f.after) as T;
      },
    },
  };
  return f;
}

test('only exact, short-lived connector start links reach preflight', () => {
  assert.equal(ticket.vendor,'claude');
  assert.equal(parseTicket(start.replace('claude','chatgpt'), now)?.vendor,'chatgpt');
  for (const bad of [null, '', accepted, start + '&next=other', start + '#', start + '\n',
    start.replace('start','complete'), start.replace('claude','Claude'), start.replace('claude','other'),
    start.replace('consent','browser'), start.replace('ticket=', 'ticket=%20'), start.replace('dev:', 'dev://bad@')])
    assert.equal(parseTicket(bad, now), undefined);
  assert.equal(parseTicket(start, ticket.expires),undefined);
  assert.equal(parseTicket(start, now - 6000),undefined);
});

test('prepare verifies the requested vendor and scope, only explicit fresh verification can pair once', async () => {
  const f = fixture();
  const prepared = await prepareConsent(ticket, f.deps);
  assert.equal(prepared.vendor,'claude');
  assert.deepEqual(f.states,['prepare']);
  const first = prepared.confirm();
  await assert.rejects(prepared.confirm());
  await first;
  await assert.rejects(prepared.confirm());
  assert.deepEqual(f.states,['prepare','foreground','verify','foreground','browser','foreground','pair']);
});

test('preflight never accepts a different account, workspace, vendor or unprepared response', async () => {
  for (const invalid of [{user:{id:'other'}},{workspaceId:'other'},{client:'chatgpt'},{prepared:false}]) {
    const f = fixture();
    Object.assign(f.before,invalid);
    await assert.rejects(prepareConsent(ticket,f.deps));
    assert.deepEqual(f.states,['prepare']);
  }
});

test('cancellation, stale device checks, lock or timeout cannot submit a proof', async () => {
  for (const reason of ['cancel','lock','before','expired','background','slow','during']) {
    const f = fixture();
    if (reason === 'cancel') f.verify = false;
    if (reason === 'lock') f.foreground = false;
    if (reason === 'during') f.deps.verify = async () => { f.controller.abort(); return true; };
    if (reason === 'slow') f.deps.browser = async () => { f.elapsed = 31000; return accepted; };
    if (reason === 'background') f.deps.browser = async () => { f.controller.abort(); return accepted; };
    const ready = await prepareConsent(ticket,f.deps);
    if (reason === 'before') f.controller.abort();
    if (reason === 'expired') f.elapsed = 60000;
    await assert.rejects(ready.confirm());
    assert.ok(!f.states.includes('pair'));
    if (reason === 'cancel' || reason === 'during') assert.ok(!f.states.includes('browser'));
  }
});

test('system callback and server receipt must match the exact app request', async () => {
  for (const callback of [undefined,'mcpemails-dev://consent/denied', accepted+'#', accepted+'&next=https://example.invalid',
    accepted.replace('complete','start'), accepted.replace('claude','chatgpt'), accepted.replace(challenge, proof),
    accepted.replace(proof, 'short'), accepted.replace('consent', 'auth')]) {
    const f = fixture();
    f.callback = callback;
    await assert.rejects((await prepareConsent(ticket,f.deps)).confirm());
    assert.ok(!f.states.includes('pair'));
  }
  for (const invalid of [{user:{id:'other'}},{workspaceId:'other'},{client:'chatgpt'},{paired:false}]) {
    const f = fixture();
    Object.assign(f.after,invalid);
    await assert.rejects((await prepareConsent(ticket,f.deps)).confirm());
  }
});

test('only a fresh, correctly paired handle can reopen the pinned permissions page', async () => {
  const code = token('r');
  for (const resume of [code, 'https://elsewhere.invalid', code+'?redirect=bad', code+'\n', '', null]) {
    const f = fixture();
    Object.assign(f.after, { resume });
    const prepared = await prepareConsent(ticket, f.deps);
    assert.equal(await prepared.confirm(), resume === code ?
      'https://staging.mcpemails.com/api/mobile/consent?resume=' + code : undefined);
  }
});
