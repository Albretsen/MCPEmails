import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { addressParts, dotted, firstOf } from '../src/approval/addressUtils.ts';
import { noEdit } from '../src/approval/noEdit.ts';
import { parseOpened } from '../src/drafts/contract.ts';
import { sampleRequest } from '../src/drafts/sample.ts';
import { createDrafts } from '../src/drafts/store.ts';
import { leftOut, page, type Look } from '../src/message/document.ts';
import { exchange, offer, start, type Step } from '../src/message/exchange.ts';
import { loadFormatted, readFormatted, type Formatted } from '../src/message/formatted.ts';
import type { Link } from '../src/message/links.ts';

const look: Look = { dark: false, scale: 1, ink: '#101010', body: '#202020', blue: '#303030', line: '#404040', wash: '#505050', error: '#606060' };
const email = (html: string, more: Partial<Formatted> = {}): Formatted => ({ html, links: [], colors: false, remote: 0, missing: 0, before: '', after: '', ...more });
const message = (html: string, links: Link[] = []) => {
  const drawn = page(email(html, { links }), look);
  return { links: drawn.links, html: /<main>([\s\S]*)<\/main>/.exec(drawn.html)![1] };
};
const native = (name: string) => readFileSync('modules/air-preview/' + name, 'utf8');

test('the page says first of all that nothing may be loaded, and has no address to go to', () => {
  const { html } = page(email('<p>Hi</p>'), look);
  assert.ok(html.startsWith('<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">'));
  assert.doesNotMatch(html, /<script|<link|<base|<form|<iframe|refresh|url\(|https?:|src=/i);
});

test('the web views hold every page to that, whatever it says', () => {
  const ios = native('ios/MessageWeb.swift');
  for (const rule of ['allowsContentJavaScript = false', 'websiteDataStore = .nonPersistent()', 'loadHTMLString(page, baseURL: nil)', 'userContentController.add(rules)',
    'if let rules { self.take(Self.start(rules)) } else { self.onFail?() }', 'if spare == nil, let rules { spare = start(rules) }',
    '["https?:", "wss?:", "ftp:", "file:", "blob:"]', 'decisionHandler(itself ? .allow : .cancel)']) assert.ok(ios.includes(rule), rule);
  assert.equal(ios.match(/WKWebView\(frame/g)?.length, 1);
  // The empty page of one that stands ready, and the email.
  assert.deepEqual(ios.match(/web\??\.load.*/g), ['web.loadHTMLString("", baseURL: nil)', 'web.loadHTMLString(page, baseURL: nil)']);
  const android = native('android/src/main/java/expo/modules/airpreview/MessageWebView.kt');
  for (const rule of ['javaScriptEnabled = false', 'blockNetworkLoads = true', 'allowFileAccess = false', 'allowContentAccess = false', 'domStorageEnabled = false',
    'loadDataWithBaseURL(null, page,', 'if (request.url.scheme == "data" || request.url == Uri.parse("about:blank")) null']) assert.ok(android.includes(rule), rule);
  assert.match(android, /shouldOverrideUrlLoading[^}]*return true\s*}/);
  assert.equal(android.match(/web\.load/g)?.length, 1);
  assert.doesNotMatch(ios + android, /evaluateJavaScript|addJavascriptInterface|WKUserScript|javaScriptEnabled = true/);
});

test('addresses that an email only wrote out can be tapped like the others', () => {
  const given = { text: 'www.example.org', href: 'https://example.org' };
  const { html, links } = message('<p>See example.com/a?b=1&amp;c=2 &amp; call <b>+47 22 33 44 55</b></p><a href="link:0">www.example.org</a>', [given]);
  assert.deepEqual(links, [given, { text: 'example.com/a?b=1&c=2', href: 'https://example.com/a?b=1&c=2' }, { text: '+47 22 33 44 55', href: 'tel:+4722334455' }]);
  assert.equal(html, '<p>See <a class="found" href="link:1">example.com/a?b=1&amp;c=2</a> &amp; call <b><a class="found" href="link:2">+47 22 33 44 55</a></b></p><a href="link:0">www.example.org</a>');
  // Nothing in it is read as a tag, and text without an address is passed on as it is.
  assert.equal(message('<p>1 &lt; 2 &quot;example.com&quot;</p>').html, '<p>1 &lt; 2 &quot;<a class="found" href="link:0">example.com</a>&quot;</p>');
  for (const same of ['<p style="color: red">Hi &lt;b&gt;</p>', '<p>&copy; example.com</p>', '<span class="picture">Image: example.com</span>',
    '<a href="link:0"><span class="picture">Image: example.com</span> example.com</a>']) assert.equal(message(same).html, same);
});

test('words that name one place and go to another have the real one behind them', () => {
  const fake = { text: 'bank.example.com', href: 'https://user@evil.example/login' };
  assert.equal(message('<a href="link:0"><b>bank.example.com</b></a>.', [fake]).html,
    '<a href="link:0"><b>bank.example.com</b></a> <span class="place">(evil.example)</span>.');
  for (const link of [{ text: 'Our prices', href: 'https://example.com' }, { text: 'example.com', href: 'https://www.example.com/' }])
    assert.doesNotMatch(message('<a href="link:0">x</a>', [link]).html, /class="place"/);
});

test('an email with colors of its own stays on white in a dark app, and the others follow the app', () => {
  const css = (colors: boolean, dark: boolean) => /<style>(.*)<\/style>/.exec(page(email('<p>Hi</p>', { colors }), { ...look, dark }).html)![1];
  assert.match(css(true, true), /main{display:block;color:#0b2445;background:#fff;/);
  for (const [colors, dark] of [[false, true], [true, false], [false, false]]) {
    assert.match(css(colors, dark), /main{display:block;color:#101010}/);
    assert.doesNotMatch(css(colors, dark), /background:#fff/);
  }
  assert.match(page(email('<p>Hi</p>'), { ...look, scale: 2 }).html, /html{font:34px/);
});

test('pictures that are left out are said, one line for each reason', () => {
  assert.deepEqual(leftOut({ remote: 0, missing: 0 }), []);
  assert.deepEqual(leftOut({ remote: 2, missing: 0 }), ['Pictures from the internet aren’t shown.']);
  assert.equal(leftOut({ remote: 1, missing: 1 }).length, 2);
});

test('the formatted email is asked for by the version on screen, and only a whole answer is shown', async () => {
  const key = { id: 'a', mailboxId: 'b', createdAt: 'c', revision: 2 };
  const sent: unknown[] = [];
  const answer = email('<p>Hi</p>', { links: [{ text: 'a', href: 'b' }] });
  const load = (reply: object) => loadFormatted((async (path: string, { body }: { body: unknown }) => { sent.push([path, body]); return reply; }) as never,
    { userId: 'u', workspaceId: 'w' }, { ...key, extra: 1 } as never, new AbortController().signal);
  assert.deepEqual(await load({ user: { id: 'u' }, workspaceId: 'w', formatted: answer }), answer);
  assert.deepEqual(sent, [['/formatted', { ...key, workspaceId: 'w' }]]);
  await assert.rejects(load({ user: { id: 'other' }, workspaceId: 'w', formatted: answer }));
  await assert.rejects(load({ user: { id: 'u' }, workspaceId: 'other', formatted: answer }));
  // Nothing to show is an answer. A broken one is not.
  assert.equal(readFormatted(null), null);
  for (const patch of [{ html: '' }, { html: 7 }, { html: 'a'.repeat(1_000_001) }, { links: undefined }, { links: [{ text: 'a' }] }, { colors: 'yes' }, { remote: -1 }, { missing: 1.5 }, { before: null }, { after: undefined }])
    assert.throws(() => readFormatted({ ...answer, ...patch }), JSON.stringify(patch));
  assert.throws(() => readFormatted(undefined));
});

test('a saved draft is asked for by the version on screen too', async () => {
  const sent: unknown[] = [];
  const stored = { id: 'd1', mailboxId: 'box', mailbox: 'sam@example.com', version: 'v1', writtenAt: null, from: 'sam@example.com', replyTo: [], to: [], cc: [], bcc: [],
    subject: '', text: 'Hi', attachments: [], edit: null };
  const store = createDrafts(async (_path, options) => { sent.push(options!.body); return { workspaceId: 'w', formatted: email('<b>Hi</b>') }; }, 'w');
  assert.ok(!('formatted' in parseOpened(stored)));
  const draft = parseOpened({ ...stored, formatted: true });
  assert.equal(draft.formatted, true);
  assert.deepEqual(await store.look(draft), email('<b>Hi</b>'));
  assert.deepEqual(sent, [{ op: 'look', workspaceId: 'w', mailboxId: 'box', id: 'd1', version: 'v1' }]);
  // The sample has one as well.
  const samples = createDrafts(sampleRequest('w', 'drafts', 0), 'w');
  await samples.refresh();
  const reading = await samples.read(samples.get().drafts!.find(row => row.subject === 'Formatted text')!);
  assert.ok(reading.status === 'ok' && reading.draft.formatted);
  assert.match((await samples.look(reading.draft))!.html, /<b>/);
  // One that changed meanwhile is no answer. It never counts as an email without a look.
  await assert.rejects(samples.look({ ...reading.draft, version: 'older' }));
});

test('the look takes the place of the text by itself only before anybody can be reading', () => {
  const after = (...steps: Step[]) => { const now = steps.reduce(exchange, start); return [now.shows, now.look, offer(now)]; };
  assert.deepEqual(after(), ['text', 'waiting', 'Show with formatting']);
  assert.deepEqual(after('early'), ['look', 'ready', 'Show as text']);
  assert.deepEqual(after('late'), ['text', 'ready', 'Show with formatting']);
  assert.deepEqual(after('late', 'press'), ['look', 'ready', 'Show as text']);
  assert.deepEqual(after('early', 'press'), ['text', 'ready', 'Show with formatting']);
  // Somebody who tapped for it gets it, however long it took.
  assert.deepEqual(after('press', 'late'), ['look', 'ready', 'Show as text']);
  // Drawn again after the phone was turned: what was chosen stays.
  assert.deepEqual(after('early', 'press', 'early'), ['text', 'ready', 'Show with formatting']);
  assert.deepEqual(after('early', 'late'), ['look', 'ready', 'Show as text']);
  // A saved draft got another version. A look that isn't its own never stays.
  assert.deepEqual(after('early', 'none'), ['text', 'none', 'The formatting can’t be shown here.']);
  assert.deepEqual(after('early', 'failed'), ['text', 'failed', 'Show with formatting']);
  assert.deepEqual(after('none', 'late'), ['text', 'ready', 'Show with formatting']);
});

test('without the look the text simply stays, and only somebody who asked is told', () => {
  const after = (...steps: Step[]) => steps.reduce(exchange, start);
  assert.equal(offer(after('failed')), 'Show with formatting');
  assert.equal(offer(after('press', 'failed')), 'Couldn’t show the formatting. Try again.');
  // Each tap after that asks for it again.
  const again = after('failed', 'press');
  assert.deepEqual([again.look, again.asked, again.tries], ['waiting', true, 2]);
  assert.equal(after('failed', 'press', 'late').shows, 'look');
  assert.equal(after('press', 'press').tries, 1);
  // A page that iOS threw away for good.
  assert.deepEqual([after('early', 'failed').shows, after('early', 'failed').look], ['text', 'failed']);
  assert.equal(offer(after('none')), 'The formatting can’t be shown here.');
  assert.deepEqual(after('none', 'press'), after('none'));
});

test('every reason without Edit says what can be done, and an unknown one says nothing', () => {
  const open = () => {};
  const known = ['formatting', 'forward', 'draft', 'requester', 'mailbox'].map(code => noEdit(code, open)!);
  assert.equal(new Set(known.map(({ why }) => why)).size, 5);
  // The website has no editor for a request that waits.
  assert.ok(known.every(({ why }) => /\.$/.test(why) && !/website/i.test(why)));
  assert.deepEqual(known.map(({ inbox }) => inbox === open), [false, false, false, false, true]);
  for (const code of [undefined, '', 'something_new']) assert.equal(noEdit(code, open), undefined);
});

test('an address breaks behind its "@" first, then behind a dot, and never inside a word', () => {
  assert.deepEqual(addressParts('a.long.name@mail.example.com'), ['a.long.name@', 'mail.example.com']);
  assert.deepEqual(addressParts('a.long.name@mail.example.com').map(dotted), [['a.', 'long.', 'name@'], ['mail.', 'example.', 'com']]);
  for (const odd of ['', '.', '..a', 'a..b.', 'no-dots']) assert.equal(dotted(odd).join(''), odd);
});

test('many recipients are folded, but never the one that is wrong', () => {
  const all = Array.from({ length: 16 }, (_, i) => `guest${i}@example.com`);
  assert.equal(firstOf(all.slice(0, 5)).length, 5);
  // One line for a single address more would hide it and save nothing.
  assert.equal(firstOf(all.slice(0, 6)).length, 4);
  assert.equal(firstOf(all).length, 4);
  assert.equal(firstOf(all, 'guest2@example.com').length, 4);
  assert.equal(firstOf(all, 'GUEST9@example.com').length, 16);
});
