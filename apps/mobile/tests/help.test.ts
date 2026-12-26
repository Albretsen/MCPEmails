import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import type { Memory } from '../src/approval/memory.ts';
import { hosted } from '../src/auth/accountTransport.ts';
import { findArticle, helpArticles, helpCenter } from '../src/help/articles.ts';
import { createSupportForm, deviceDetails, messageLimit, supportForm, supportKey, topics, type Send } from '../src/help/form.ts';
import { catalogs } from '../src/i18n/index.ts';
import help from '../src/i18n/help.ts';

const device = { version: '0.2.0 (12)', platform: 'ios', os: '27.2' };
type Body = { id: string; topic: string; message: string; app: typeof device };
function counter() { let n = 0; return () => 'id-' + ++n; }
function filled(timeout?: number) {
  const form = createSupportForm(counter(), undefined, timeout);
  form.edit({ topic: 'bug', message: ' It stopped. \n' });
  return form;
}
const failure = (status?: number) => Object.assign(new Error('Request failed'), status ? { status } : {});
/** What one account has typed. `closed` is the app opened again, with what the phone has a text for. */
function account() {
  let values = new Map<string, unknown>();
  const typed: Memory = {
    get: key => values.get(key) as never, all: () => [],
    set(key, value) { if (value === undefined) values.delete(key); else values.set(key, value); },
  };
  return { typed, closed() { values = new Map(Object.entries(JSON.parse(JSON.stringify(Object.fromEntries(values))))); } };
}

test('a topic and a message are required before anything is sent', async () => {
  const form = createSupportForm(counter());
  const send: Send = async () => assert.fail('sent an incomplete message');
  await form.send(send, device);
  assert.equal(form.snapshot().error, 'topic');
  form.edit({ topic: 'connect' });
  assert.equal(form.snapshot().error, undefined);
  form.edit({ message: ' \n' });
  await form.send(send, device);
  assert.equal(form.snapshot().error, 'message');
});

test('a double tap sends once, locks the text and ends with the reference', async () => {
  const form = filled();
  const sent: Body[] = [];
  const answer = Promise.withResolvers<unknown>();
  const send: Send = (path, options) => {
    assert.equal(path, '/support');
    sent.push(options.body as Body);
    return answer.promise;
  };
  const both = [form.send(send, device), form.send(send, device)];
  assert.equal(form.snapshot().status, 'sending');
  form.edit({ message: 'Changed' });
  form.startOver();
  assert.equal(form.snapshot().message, ' It stopped. \n');
  answer.resolve({ reference: 'MCPE-1' });
  await Promise.all(both);
  assert.deepEqual(sent, [{ id: 'id-1', topic: 'bug', message: 'It stopped.', app: device }]);
  assert.deepEqual(form.snapshot(), { status: 'sent', message: '', reference: 'MCPE-1' });
  await form.send(send, device);
  assert.equal(sent.length, 1);
  form.startOver();
  assert.deepEqual(form.snapshot(), { status: 'editing', message: '' });
});

test('every failure keeps the text, and only the same text repeats its id', async () => {
  const form = filled();
  const ids: string[] = [];
  const fail = (error: Error): Send => async (_, options) => { ids.push((options.body as Body).id); throw error; };
  for (const [status, error] of [[undefined, 'offline'], [429, 'limited'], [503, 'failed'], [400, 'failed']] as const) {
    await form.send(fail(failure(status)), device);
    assert.deepEqual(form.snapshot(), { topic: 'bug', message: ' It stopped. \n', status: 'editing', error });
  }
  form.edit({ message: 'It stopped again.' });
  await form.send(fail(failure()), device);
  form.edit({ topic: 'other' });
  await form.send(fail(failure()), device);
  assert.deepEqual(ids, ['id-1', 'id-1', 'id-1', 'id-1', 'id-2', 'id-3']);
});

test('a request that never answers times out and can be retried', async () => {
  const form = filled(5);
  let signal: AbortSignal | undefined;
  await form.send((_, options) => { signal = options.signal; return new Promise(() => {}); }, device);
  assert.equal(signal?.aborted, true);
  assert.equal(form.snapshot().error, 'offline');
  await form.send(async () => ({}), device);
  assert.equal(form.snapshot().status, 'editing');
  await form.send(async () => ({ reference: 'MCPE-2' }), device);
  assert.equal(form.snapshot().reference, 'MCPE-2');
});

test('the text survives leaving the screen and closing the app, but not another account', async () => {
  const person = account();
  const open = (who = person) => supportForm(counter(), who.typed);
  open().edit({ topic: 'bug', message: 'Half written' });
  assert.equal(open(), open());
  assert.equal(open(account()).snapshot().message, '');
  person.closed();
  assert.deepEqual(open().snapshot(), { topic: 'bug', message: 'Half written', status: 'editing' });
  // Emptied on purpose, or sent: nothing of it is left. A topic alone is not a text.
  open().edit({ message: '' });
  assert.equal(person.typed.get(supportKey), undefined);
  open().edit({ message: 'Another one' });
  await open().send(async () => ({ reference: 'MCPE-4' }), device);
  assert.equal(open().snapshot().status, 'sent');
  assert.equal(person.typed.get(supportKey), undefined);
  person.closed();
  assert.deepEqual(open().snapshot(), { message: '', status: 'editing' });
});

test('a message the app was closed over is not filed twice', async () => {
  const person = account();
  const uuid = counter();
  const ids: string[] = [];
  const form = supportForm(uuid, person.typed);
  form.edit({ topic: 'bug', message: 'It stopped.' });
  void form.send((_, options) => { ids.push((options.body as Body).id); return new Promise(() => {}); }, device);
  person.closed();
  const again = supportForm(uuid, person.typed);
  assert.equal(again.snapshot().status, 'editing');
  await again.send(async (_, options) => { ids.push((options.body as Body).id); return { reference: 'MCPE-5' }; }, device);
  assert.deepEqual([ids, again.snapshot().reference], [['id-1', 'id-1'], 'MCPE-5']);
});

test('device details name the Android release instead of its API level', () => {
  assert.deepEqual(deviceDetails('android', '0.2.0', 36, '16'), { platform: 'android', version: '0.2.0', os: '16' });
  assert.deepEqual(deviceDetails('ios', null, '27.2'), { platform: 'ios', version: '', os: '27.2' });
});

test('support requests go to the pinned host and report their status without ending the session', async () => {
  let status = 429;
  let marked = true;
  let lost = 0;
  const transport: typeof fetch = async (url, init) => {
    const request = new Headers(init?.headers).has('authorization');
    if (request) assert.equal(new URL(String(url)).pathname, '/api/mobile/support');
    const reply = Response.json({ user: { id: 'person' }, reference: 'MCPE-3' }, {
      status: request ? status : 401, headers: !request || marked ? { 'x-mcpemails-mobile': 'settings-v1' } : {},
    });
    Object.defineProperty(reply, 'url', { value: String(url) });
    return reply;
  };
  const run = (method: 'GET' | 'POST' = 'POST') =>
    hosted<{ reference: string }>(transport, 'person', 'test', () => true, '/support', { method, body: {} }, () => { lost++; });
  await assert.rejects(run(), { status: 429 });
  status = 403;
  await assert.rejects(run(), { status: 403 });
  marked = false;
  await assert.rejects(run(), error => !('status' in (error as object)));
  marked = true;
  status = 200;
  assert.equal((await run()).reference, 'MCPE-3');
  await assert.rejects(run('GET'), /unavailable/);
  assert.equal(lost, 0);
});

test('articles are short and complete on both platforms', () => {
  for (const ios of [true, false]) {
    const groups = helpArticles(ios);
    const all = groups.flatMap(group => group.articles);
    assert.equal(new Set(all.map(article => article.id)).size, all.length);
    for (const article of all) {
      assert.ok(article.steps.length > 0 && article.steps.length <= 5, article.id);
      assert.ok(topics.includes(article.topic));
      // A leftover brace is a label nobody filled in.
      assert.doesNotMatch([article.title, article.summary, article.note, ...article.steps].join(' '), /[{}]|undefined/, article.id);
      assert.equal(findArticle(groups, article.id), article);
    }
    assert.equal(findArticle(groups, 'unknown'), undefined);
  }
  assert.equal(new URL(helpCenter).pathname, '/help');
  assert.equal(messageLimit, 5000);
});

test('articles only describe what the phone they are read on can do', () => {
  const words = (ios: boolean) => ['quick', 'widget'].flatMap(id => findArticle(helpArticles(ios), id)!.steps).join(' ');
  // An iPhone shows the whole email in a notification that is held. Android's buttons open the app.
  assert.match(words(true), /Hold a notification.*Lock Screen/);
  assert.match(words(false), /Pull the notification open.*The app opens/);
  assert.doesNotMatch(words(false), /Hold a notification|Lock Screen/);
});

test('articles name controls as another screen shows them', () => {
  const texts = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(['"])((?:(?!\1)[^\\\n]|\\.)+)\1/g)].map(match => match[2]);
  const shown = new Set(globSync('src/**/*.{ts,tsx}').filter(file => !/^src\/(help|i18n)\//.test(file)).flatMap(texts));
  // The sentences are in the help catalog. What an article takes from the others is the name of something.
  const known = new Set(catalogs.filter(catalog => catalog !== help).flatMap(catalog => Object.keys(catalog)));
  const names = texts('src/help/articles.ts').filter(text => known.has(text));
  assert.ok(names.length > 25);
  assert.deepEqual(names.filter(name => !shown.has(name)), []);
});

test('help never talks about how the app keeps things', () => {
  for (const text of Object.keys(help)) assert.doesNotMatch(text, /\b(offline|online|sync\w*|stor(?:e|ed|age)|cache|still here|mailbox\w*|AI)\b/i, text);
});

test('help copy follows the public rules in every language', () => {
  assert.ok(catalogs.includes(help));
  for (const [key, values] of Object.entries(help)) for (const text of [key, ...values]) {
    assert.doesNotMatch(text, /—|MCP Emails|SOC ?2|\b30[ -](?:days|dager|días|jours|Tage|dias|giorni)\b/i, text);
  }
});
