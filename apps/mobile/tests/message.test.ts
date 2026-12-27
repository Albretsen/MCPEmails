import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { addressParts, dotted, firstOf } from '../src/approval/addressUtils.ts';
import { noEdit } from '../src/approval/noEdit.ts';
import { parseOpened } from '../src/drafts/contract.ts';
import { sampleRequest } from '../src/drafts/sample.ts';
import { createDrafts } from '../src/drafts/store.ts';
import { leftOut, page, type Look } from '../src/message/document.ts';
import { calm, exchange, offer, start, type Opening, type Step } from '../src/message/exchange.ts';
import { loadFormatted, readFormatted, type Formatted } from '../src/message/formatted.ts';
import type { Link } from '../src/message/links.ts';
import { porcelain } from '../src/ui/porcelain.ts';
import { placeOf } from '../src/ui/bars.ts';
import { base, contrast, least, spread, type Rgb } from '../../web/src/lib/mobile/formatted-style.ts';

const look: Look = { dark: false, scale: 1, ink: '#101010', body: '#202020', blue: '#303030', line: '#404040', wash: '#505050', error: '#606060' };
const email = (html: string, more: Partial<Formatted> = {}): Formatted => ({ html, links: [], colors: false, remote: 0, missing: 0, before: '', after: '', ...more });
const message = (html: string, links: Link[] = []) => {
  const drawn = page(email(html, { links }), look);
  return { links: drawn.links, html: /<main>([\s\S]*)<\/main>/.exec(drawn.html)![1] };
};
const sheet = (colors: boolean, more: Partial<Look> = {}) => /<style>(.*)<\/style>/.exec(page(email('<p>Hi</p>', { colors }), { ...look, ...more }).html)![1];
const native = (name: string) => readFileSync('modules/air-preview/' + name, 'utf8');

test('the page says first of all that nothing may be loaded, and has no address to go to', () => {
  const { html } = page(email('<p>Hi</p>'), look);
  assert.ok(html.startsWith('<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">'));
  assert.doesNotMatch(html, /<script|<link|<base|<form|<iframe|refresh|url\(|https?:|src=/i);
});

test('a page that was drawn again and again is still tried the next time', () => {
  // Only three in a row count, so each one that stays starts the count again.
  assert.match(native('ios/MessageWeb.swift'), /asyncAfter\(deadline: \.now\(\) \+ 1\) {[^{}]*{ self\?\.crashes = 0 }/);
  assert.match(native('android/src/main/java/expo/modules/airpreview/MessageWebView.kt'), /postDelayed\({ if \(this@MessageWebView\.web === web\) crashes = 0 }, 1000\)/);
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
  for (const [text, href, place] of [['bank.example.com', 'https://user@evil.example/login', 'evil.example'], ['boss@example.com', 'mailto:thief@evil.example', 'thief@evil.example'],
    ['+47 22 33 44 55', 'tel:+4790012345', '+4790012345'], ['example.com', 'mailto:thief@evil.example', 'thief@evil.example']])
    assert.equal(message(`<a href="link:0"><b>${text}</b></a>.`, [{ text, href }]).html, `<a href="link:0"><b>${text}</b></a> <span class="place">(${place})</span>.`);
  for (const link of [{ text: 'Our prices', href: 'https://example.com' }, { text: 'example.com', href: 'https://www.example.com/' }, { text: 'maya@example.com', href: 'mailto:Maya@example.com' }, { text: '22 33 44 55', href: 'tel:+4722334455' }])
    assert.doesNotMatch(message('<a href="link:0">x</a>', [link]).html, /class="place"/);
  // The words beside a link can be a part of the address.
  assert.match(message('https://bank.example/<a href="link:0">login</a>', [{ text: 'login', href: 'https://evil.example/' }]).html, /<span class="place">\(evil\.example\)<\/span>/);
});

test('an email with colors of its own stays on white in a dark app, and the others follow the app', () => {
  assert.match(sheet(true, { dark: true }), /main{display:block;color:#0b2445;background:#fff;/);
  for (const [colors, dark] of [[false, true], [true, false], [false, false]]) {
    assert.match(sheet(colors, { dark }), /main{display:block;color:#101010}/);
    assert.doesNotMatch(sheet(colors, { dark }), /background:#fff/);
  }
  assert.match(sheet(false, { scale: 2 }), /html{font:34px\//);
});

test('everything that decides whether a word in an email can be read is what the server counts on', () => {
  // It checks each word with the sizes, distances and colors that it wrote (apps/web/src/lib/mobile/formatted-check.ts).
  // A rule here that gives an email others can hide a word that was readable there. So these are all there are.
  const rules = [...sheet(false).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, style]) => [selector, style]);
  const own = /^(?:html|body|main|img|\.picture(?:,\.place)?|\.place)$/;
  assert.deepEqual(rules.filter(([selector]) => !own.test(selector)), [
    ['main *', 'box-sizing:border-box;margin:0;padding:0;border:0 solid #404040;background:none;color:inherit;font-size:inherit;line-height:inherit;text-decoration:none'],
    ['main>:first-child,main>:first-child>:first-child,main>:first-child>:first-child>:first-child', 'margin-top:0!important'],
    ['main>:last-child,main>:last-child>:last-child,main>:last-child>:last-child>:last-child', 'margin-bottom:0!important'],
    ['p,div,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,caption,pre', 'unicode-bidi:plaintext'],
    ['[dir],[dir] p,[dir] div,[dir] li,[dir] h1,[dir] h2,[dir] h3,[dir] h4,[dir] h5,[dir] h6,[dir] blockquote,[dir] td,[dir] th,[dir] caption,[dir] pre', 'unicode-bidi:isolate'],
    ['table', 'border-spacing:0'], ['td,th,caption', 'overflow-wrap:break-word'],
    ['pre', 'white-space:pre-wrap'], ['pre,code,kbd,samp', 'font-family:ui-monospace,Menlo,monospace'],
    ['a,u,ins,a .picture', 'text-decoration:underline'], ['s,del,strike', 'text-decoration:line-through'],
    ['a', 'color:#303030'], ['a.found', 'color:inherit'], ['.ink', 'color:#101010'], ['.soft', 'color:#202020'],
  ]);
  assert.match(sheet(false), new RegExp(`^html{font:${base}px/${spread} -apple-system`));
  assert.match(sheet(false), /img{max-width:100%;height:auto;max-height:400px;/);
  // What the app writes into an email itself brings its own background, and is large enough.
  assert.match(sheet(false), /\.picture,\.place{[^}]*background:#505050;font-size:\.85rem;line-height:1\.45;/);
  assert.ok(0.85 * base >= least.size);
  // Smaller text on the phone makes nothing smaller than that either.
  assert.match(native('ios/MessageWeb.swift'), new RegExp(`preferences\\.minimumFontSize = ${least.size}\\n`));
  assert.match(native('android/src/main/java/expo/modules/airpreview/MessageWebView.kt'), new RegExp(`\\sminimumFontSize = ${least.size}\\n`));
});

test('the colors of the app can be read on its own pages, light and dark', () => {
  const rgb = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16)) as unknown as Rgb;
  const { day, night } = porcelain;
  for (const theme of [day, night]) {
    for (const ink of [theme.ink, theme.body, theme.blue, theme.error]) {
      assert.ok(contrast(rgb(ink), rgb(theme.page)) >= least.contrast, ink + ' ' + theme.page);
    }
  }
  // On white, whatever the app looks like.
  const box = sheet(true, { dark: true });
  const color = (rule: string) => new RegExp(`${rule}{[^}]*?color:(#[0-9a-f]{6})`).exec(box)![1];
  const white = { ink: color('main'), body: color('\\.soft'), blue: color('}a'), error: color('\\.place'), wash: /background:(#[0-9a-f]{6})/.exec(box)![1], paper: '#ffffff' };
  assert.equal(day.paper, '#ffffff');
  for (const { ink, body, blue, error, wash, paper } of [day, night, white])
    for (const [text, behind] of [[ink, paper], [body, paper], [blue, paper], [body, wash], [error, wash]]) assert.ok(contrast(rgb(text), rgb(behind)) >= least.contrast, text + ' ' + behind);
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

test('nothing takes the place of the text once somebody has touched it, or it has moved', () => {
  const opening: Opening = { at: 1000, place: 116, touched: false, read: false };
  const after = (now: { at?: number; place?: number }, more: Partial<Opening> = {}) => calm({ ...opening, ...more }, { at: 1700, place: 116, ...now });
  assert.equal(after({}), true);
  assert.equal(after({ at: 3100 }), false);
  assert.equal(after({}, { touched: true }), false);
  assert.equal(after({}, { read: true }), false);
  // A line came in above it. And where the page is, nobody knows any more once it was scrolled.
  assert.equal(after({ place: 138 }), false);
  assert.equal(after({ place: undefined }), false);
  assert.equal(after({}, { place: undefined }), false);
  // It opened further down, with the message above the edge of the page.
  assert.equal(after({ place: -40 }, { place: -40 }), false);
  // A moment after a page opened, the phone says how high the bar above it is. That moves the page and all that is on it.
  const [before, then] = [placeOf({ top: 247.33 }, { top: 0 }), placeOf({ top: 363.33 }, { top: 116 })];
  assert.equal(after({ place: then }, { place: before }), true);
  // Only such a page says where something on it stands. On another one the look would wait for a tap.
  for (const name of ['approval/Review.tsx', 'drafts/DraftReview.tsx']) assert.match(readFileSync('src/' + name, 'utf8'), /<PageScroll /);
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
