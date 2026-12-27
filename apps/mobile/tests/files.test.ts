import assert from 'node:assert/strict';
import test from 'node:test';
import { hosted } from '../src/auth/accountTransport.ts';
import { pageCopy, textCopy, textPage } from '../src/files/copy.ts';
import { iconOf, kindOf, mimeOf, refusal, showsElsewhere, showsInside } from '../src/files/kind.ts';
import { beside, createLoader, fromData, largest, listed, type Disk, type FileItem, type Load } from '../src/files/loader.ts';
import { storedName } from '../src/files/names.ts';
import { activityFiles, filesOf, fromServer, type Ask } from '../src/files/server.ts';
import { fileDetail, fileSize } from '../src/files/size.ts';
import { filesIn } from '../src/activity/timeline.ts';
import type { ActivityEntry } from '../src/settings/contract.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (value: Uint8Array | null) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(value!);

test('the ending decides what a file is, whatever its sender says', () => {
  assert.deepEqual(['a.JPG', 'b.heic', 'plan.pdf', 'notes.txt', 'list.csv', 'page.html', 'deck.key', 'a.zip', 'x.dwg', 'none'].map(kindOf),
    ['picture', 'picture', 'pdf', 'text', 'values', 'web', 'slides', 'archive', 'other', 'other']);
  assert.equal(mimeOf('Contract.DOCX'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  assert.equal(mimeOf('x.dwg'), 'application/octet-stream');
  // Names every object has are not types.
  assert.equal(kindOf('a.constructor'), 'other');
});

test('programs and names that hide what a file is are never opened', () => {
  for (const name of ['setup.exe', 'invoice.pdf.exe', 'invoice.pdf      .exe', 'x.exe.', 'x.exe ', 'x.exe\u200b', 'a.apk', 'a.mobileconfig', 'run.js', 'go.url', 'disk.iso'])
    assert.equal(refusal(name), 'program', name);
  for (const name of ['invoice\u202efdp.exe', 'a\u0007.pdf', 'a\n.pdf', 'invoice.pdf.html', 'photo.jpg.htm', 'a\u2066b.pdf'])
    assert.equal(refusal(name), 'disguised', name);
  for (const name of ['invoice.pdf', 'page.html', 'example.com.html', 'data.json', 'archive.tar.gz', 'invoice.pdf.zip', 'Ærlig talt.docx', 'emoji 👨‍👩‍👧.png'])
    assert.equal(refusal(name), undefined, name);
  for (const platform of ['ios', 'android']) for (const name of ['invoice.pdf.exe', 'invoice.pdf.html', 'a\u202e.pdf'])
    assert.equal(showsInside(name, platform) || showsElsewhere(name), false, name);
  assert.deepEqual(iconOf('invoice.pdf.exe'), iconOf('setup.exe'));
});

test('iOS shows nearly everything itself, Android hands documents to other apps', () => {
  const names = ['a.png', 'a.pdf', 'a.txt', 'a.csv', 'a.html', 'a.docx', 'a.mp4', 'a.tiff', 'a.zip', 'a.dwg', 'a.svg'];
  assert.deepEqual(names.filter(name => showsInside(name, 'ios')), names.slice(0, 8));
  assert.deepEqual(names.filter(name => showsInside(name, 'android')), names.slice(0, 5));
  assert.deepEqual(names.filter(showsElsewhere), names.slice(0, 8));
});

test('the second line of a file says its type, and its size like the phone’s own lists', () => {
  assert.deepEqual([null, 0, 20, 999, 1000, 88_400, 999_499, 999_500, 1_000_000, 1_560_000, 4_000_000, 5 * 1024 * 1024].map(fileSize),
    ['', '', '20 B', '999 B', '1 KB', '88 KB', '999 KB', '1 MB', '1 MB', '1.6 MB', '4 MB', '5.2 MB']);
  assert.equal(fileDetail({ name: 'Plan.pdf', bytes: 245_760 }), 'PDF · 246 KB');
  assert.equal(fileDetail({ name: 'Plan.pdf', bytes: null }), 'PDF');
  assert.equal(fileDetail({ name: 'Release 1.2', bytes: 2048 }), '2 KB');
  assert.equal(fileDetail({ name: 'Read me', bytes: null }), '');
});

test('a file keeps its name on the phone, without becoming a path', () => {
  assert.equal(storedName('Q3: plan/draft.pdf'), 'Q3- plan-draft.pdf');
  assert.equal(storedName('../../secret'), '-..-secret');
  assert.equal(storedName('..'), 'file');
  assert.equal(storedName('invoice\u202efdp.exe'), 'invoicefdp.exe');
  const long = storedName('資料'.repeat(120) + '.pdf');
  assert.ok(bytes(long).length <= 180 && long.endsWith('料.pdf') || long.endsWith('資.pdf'), long);
});

test('a web page can neither run anything, load anything nor send the reader on', () => {
  const page = '<HTML><head><meta Http-Equiv="refresh" content="0;url=https://example.com"><LINK rel=preconnect href=//example.com>' +
    '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252"></head><body><script>alert(1)</script>Hi';
  const safe = text(pageCopy(bytes(page)));
  assert.match(safe, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
  assert.equal(/<link/i.test(safe), false);
  assert.deepEqual(safe.match(/http-equiv="?[\w-]+/gi), ['http-equiv="Content-Security-Policy', 'http-equiv="Content-Type']);
  assert.ok(safe.endsWith('<script>alert(1)</script>Hi'));
  // The original is left alone: it is what gets shared.
  const original = bytes(page);
  pageCopy(original);
  assert.deepEqual(original, bytes(page));
});

test('a web page is drawn for the phone, unless it says otherwise itself', () => {
  const safe = text(pageCopy(bytes('<head><meta name="viewport" content="width=600"></head>Hi')));
  const widths = [...safe.matchAll(/name="viewport" content="([^"]+)"/g)].map(match => match[1]);
  // The last one counts.
  assert.deepEqual(widths, ['width=device-width', 'width=600']);
  assert.ok(safe.indexOf('Content-Security-Policy') < safe.indexOf('viewport'));
});

test('the policy stays first whatever the page is written in', () => {
  const wide = (value: string, little: boolean) => {
    const out = [little ? 0xff : 0xfe, little ? 0xfe : 0xff];
    for (const letter of value) { const code = letter.charCodeAt(0); out.push(...(little ? [code & 255, code >> 8] : [code >> 8, code & 255])); }
    return Uint8Array.from(out);
  };
  for (const little of [true, false]) {
    const safe = text(pageCopy(wide('<meta http-equiv=refresh>Ærlig', little)));
    assert.match(safe, /^\ufeff<!doctype html><meta http-equiv="Content-Security-Policy"/);
    assert.ok(safe.endsWith('<meta xttp-equiv=refresh>Ærlig'));
  }
  assert.match(text(pageCopy(bytes('\ufeff<p>Hei'))), /^\ufeff<!doctype html>.*<p>Hei$/);
  assert.match(text(pageCopy(bytes('<p>Så'))), /^\ufeff<!doctype html>/);
  // An old encoding is left for the page itself to name.
  assert.equal(pageCopy(Uint8Array.from([0x53, 0xe5]))[0], 0x3c);
  // The switch inside a word that hides it from a search.
  const split = text(pageCopy(bytes('<meta http\x1b(B-equiv=refresh>')));
  assert.ok(split.endsWith('<meta http (B-equiv=refresh>'));
});

test('a text says its encoding when the viewer would guess wrong', () => {
  assert.equal(textCopy(bytes('plain')), null);
  assert.equal(textCopy(bytes('\ufeffÅ')), null);
  assert.equal(textCopy(Uint8Array.from([0xe5, 0x20])), null);
  assert.equal(text(textCopy(bytes('Ærlig 👋'))), '\ufeffÆrlig 👋');
});

test('a text as a page shows its letters and nothing of it is a tag', () => {
  const colors = { ink: '#000', page: '#fff' };
  const page = text(textPage(bytes('a <b> & "c" ø'), 'en', colors));
  assert.ok(page.endsWith('<body>a &lt;b&gt; &amp; "c" ø'));
  assert.match(page, /charset="utf-8"/);
  assert.match(text(textPage(Uint8Array.from([0x83, 0x65]), 'ja', colors)), /charset="shift_jis"/);
  assert.match(text(textPage(Uint8Array.from([0xe5]), 'nb', colors)), /charset="windows-1252"/);
});

function disk() {
  const stored = new Map<string, number>();
  let next = 0;
  const value: Disk = {
    create(name) {
      const uri = 'file:///' + ++next + '/' + name;
      let size = 0;
      return { write: piece => { size += piece.length; }, keep: () => { stored.set(uri, size); return uri; }, drop: () => { stored.delete(uri); } };
    },
    has: uri => stored.has(uri), remove: uri => { stored.delete(uri); }, clear: () => stored.clear(),
  };
  return { value, stored };
}
const item = (key: string, load: Load, size: number | null = 3): FileItem => ({ key, name: key + '.pdf', bytes: size, load });
const settled = () => new Promise(resolve => setImmediate(resolve));

test('a second tap waits for the first, and an open file opens at once the next time', async () => {
  const { value, stored } = disk();
  const loader = createLoader(value);
  const controller = new AbortController();
  let asked = 0, finish = () => {};
  const file = item('a', async write => { asked++; await new Promise<void>(resolve => { finish = resolve; }); write(bytes('abc'), 3); });
  const both = Promise.all([loader.load(file, controller.signal), loader.load(file, controller.signal)]);
  assert.deepEqual(loader.phase('a'), { state: 'loading', done: 0, total: 3 });
  finish();
  const [first, second] = await both;
  assert.equal(first, second);
  assert.deepEqual(loader.phase('a'), { state: 'ready', uri: first });
  assert.equal(await loader.load(file, controller.signal), first);
  assert.equal(asked, 1);
  // The phone was full and the system emptied the folder.
  stored.clear();
  const again = loader.load(file, controller.signal);
  await settled();
  finish();
  assert.notEqual(await again, first);
  assert.equal(asked, 2);
});

test('leaving stops the download unless somebody else waits for it, and is not a failure', async () => {
  const { value, stored } = disk();
  const loader = createLoader(value);
  const seen: AbortSignal[] = [];
  const file = item('a', (_write, signal) => { seen.push(signal); return new Promise(() => {}); });
  const [one, two] = [new AbortController(), new AbortController()];
  const first = loader.load(file, one.signal), second = loader.load(file, two.signal);
  one.abort();
  assert.equal(seen[0].aborted, false);
  two.abort();
  assert.equal(seen[0].aborted, true);
  // Back before the first try has cleared up after itself.
  const back = new AbortController();
  const third = loader.load(file, back.signal);
  assert.deepEqual([await first, await second], [undefined, undefined]);
  assert.equal(loader.phase('a')?.state, 'loading');
  back.abort();
  await third;
  assert.equal(loader.phase('a'), undefined);
  assert.equal(stored.size, 0);
});

test('a file that was added here is there, and stays for as long as one version of the email has it', async () => {
  const { value, stored } = disk();
  let time = 0;
  const loader = createLoader(value, { now: () => time, room: 30, age: 1000 });
  const { signal } = new AbortController();
  const never = item('1/0', async () => { throw new Error('Asked'); });
  loader.put('1/0', 'plan.png', bytes('0123456789'));
  const phase = loader.phase('1/0');
  assert.deepEqual([phase, await loader.load(never, signal)], [{ state: 'ready', uri: 'file:///1/plan.png' }, 'file:///1/plan.png']);
  loader.also('1/0', '2/0');
  // Of a file that isn't here nothing is said.
  loader.also('1/1', '2/1');
  assert.deepEqual([loader.phase('2/0'), loader.phase('2/1')], [phase, undefined]);
  // One file, however many versions have it. The twelve used last stay.
  for (let i = 0; i < 11; i++) await loader.load(item('small' + i, async write => { write(bytes('a'), null); }), signal);
  assert.deepEqual([loader.phase('1/0'), stored.size], [phase, 12]);
  time = 2000;
  await loader.load(item('last', async write => { write(bytes('a'), null); }), signal);
  assert.deepEqual([loader.phase('1/0'), loader.phase('2/0'), stored.has('file:///1/plan.png')], [undefined, undefined, false]);
  // Neither a full phone nor another file under the same key.
  loader.put('3/0', 'one.png', bytes('one'));
  loader.put('3/1', 'two.png', bytes('two'));
  const two = loader.phase('3/1');
  loader.also('3/0', '3/1');
  assert.deepEqual(loader.phase('3/1'), two);
  value.create = () => { throw new Error('Full'); };
  loader.put('3/2', 'three.png', bytes('three'));
  assert.equal(loader.phase('3/2'), undefined);
});

test('what went wrong is said, and the next tap tries again', async () => {
  const { value, stored } = disk();
  const loader = createLoader(value);
  const { signal } = new AbortController();
  let answer: Load = async () => { throw new Error('Offline'); };
  const file = item('a', (write, stop) => answer(write, stop), null);
  assert.equal(await loader.load(file, signal), undefined);
  assert.deepEqual(loader.phase('a'), { state: 'failed', why: 'failed' });
  answer = async write => { write(bytes('ab'), null); return 'changed'; };
  assert.equal(await loader.load(file, signal), undefined);
  assert.deepEqual(loader.phase('a'), { state: 'failed', why: 'changed' });
  answer = async write => { write(bytes('ab'), largest + 1); };
  assert.equal(await loader.load(file, signal), undefined);
  assert.deepEqual(loader.phase('a'), { state: 'failed', why: 'too_large' });
  assert.equal(stored.size, 0);
  answer = async write => { write(bytes('ab'), null); };
  assert.ok(await loader.load(file, signal));
  // Known to be too large, so it isn't even asked for.
  const large = item('b', async () => { throw new Error('Asked'); }, largest + 1);
  await loader.load(large, signal);
  assert.deepEqual(loader.phase('b'), { state: 'failed', why: 'too_large' });
});

test('a download that stands still ends, and progress is told now and then', async () => {
  const { value } = disk();
  let time = 1000;
  const loader = createLoader(value, { now: () => time, patience: { first: 20, next: 20 } });
  const told: unknown[] = [];
  loader.subscribe(() => told.push(loader.phase('a')));
  const file = item('a', async write => {
    write(new Uint8Array(4), 12);
    write(new Uint8Array(4), 12);
    time += 200;
    write(new Uint8Array(2), 12);
    await new Promise(() => {});
  }, 12);
  assert.equal(await loader.load(file, new AbortController().signal), undefined);
  assert.deepEqual(told, [{ state: 'loading', done: 0, total: 12 }, { state: 'loading', done: 4, total: 12 },
    { state: 'loading', done: 10, total: 12 }, { state: 'failed', why: 'failed' }]);
});

test('old files go by themselves, and all of them when the session ends', async () => {
  const { value, stored } = disk();
  let time = 0;
  const loader = createLoader(value, { now: () => time, room: 30, age: 1000 });
  const { signal } = new AbortController();
  const open = (key: string, size = 1) => loader.load(item(key, async write => { write(new Uint8Array(size), null); }), signal);
  const first = await open('first', 25);
  for (let i = 0; i < 12; i++) await open('file ' + i);
  // More than there is room for, but `first` is only let go once twelve newer ones are there.
  assert.equal(stored.has(first!), false);
  assert.equal(stored.size, 12);
  assert.equal(loader.phase('first'), undefined);
  time = 2000;
  await open('new');
  assert.equal(stored.size, 12);
  const waiting = loader.load(item('late', () => new Promise(() => {})), signal);
  loader.wipe();
  assert.equal(await waiting, undefined);
  assert.equal(stored.size, 0);
  assert.equal(loader.phase('new'), undefined);
  assert.equal(loader.phase('late'), undefined);
});

test('the server’s answer is a file, or why there is none', async () => {
  const meta = { id: '0', name: 'Message.txt', mime: 'text/plain', size: 2 };
  const run = async (answer: unknown, pieces: string[] = [], exact = false) => {
    const got: string[] = [];
    const load = fromServer(async (_path, { onBytes }) => { pieces.forEach(piece => onBytes(bytes(piece), 2)); return answer; }, '/drafts', { op: 'file' }, exact ? meta : undefined);
    return [await load(piece => got.push(text(piece)), new AbortController().signal), got.join('')];
  };
  assert.deepEqual(await run(undefined, ['H', 'i'], true), [undefined, 'Hi']);
  // The size of a file the server keeps itself is exact.
  assert.deepEqual(await run(undefined, ['H'], true), ['failed', 'H']);
  assert.deepEqual(await run(undefined, ['H']), [undefined, 'H']);
  assert.deepEqual(await run({ name: 'Message.txt', mime: 'text/plain', base64: 'SGk=' }, [], true), [undefined, 'Hi']);
  assert.deepEqual(await run({ name: 'Other.txt', mime: 'text/plain', base64: 'SGk=' }, [], true), ['failed', '']);
  for (const [status, why] of [['too_large', 'too_large'], ['changed', 'changed'], ['draft_gone', 'changed'], ['sent', 'changed'],
    ['unavailable', 'failed'], ['something_new', 'failed'], [undefined, 'failed']])
    assert.deepEqual(await run({ status }), [why, '']);
});

test('a file travels as it is, only from the server itself and only when it is complete', async () => {
  const user = '11111111-1111-4111-a111-111111111111';
  const run = async (path: string, { type = 'application/octet-stream', length = '4', header = 'settings-v1', status = 200, encoding = '', take = true } = {}) => {
    const got: [string, number | null][] = [];
    const sent: (string | null)[] = [];
    const transport: typeof fetch = async (input, init) => {
      const url = String(input);
      const probe = !new Headers(init?.headers).has('authorization');
      if (!probe) sent.push(new Headers(init?.headers).get('accept'));
      const stream = new ReadableStream<Uint8Array>({ start(out) { out.enqueue(bytes('ab')); out.enqueue(bytes('cd')); out.close(); } });
      const answer = probe ? Response.json({}, { status: 401 }) : new Response(stream, { status, headers: {
        'content-type': type, ...(length ? { 'content-length': length } : {}), ...(encoding ? { 'content-encoding': encoding } : {}) } });
      answer.headers.set('x-mcpemails-mobile', probe ? 'settings-v1' : header);
      Object.defineProperty(answer, 'url', { value: url });
      return answer;
    };
    const result = await hosted(transport, user, 'test', () => true, path, { method: 'POST', body: {},
      ...(take ? { onBytes: (piece: Uint8Array, total: number | null) => { got.push([text(piece), total]); } } : {}) });
    return { result, got, sent };
  };
  for (const path of ['/drafts', '/original', '/settings/attachment'])
    assert.deepEqual(await run(path), { result: undefined, got: [['ab', 4], ['cd', 4]], sent: ['application/octet-stream'] });
  assert.deepEqual((await run('/drafts', { length: '' })).got, [['ab', null], ['cd', null]]);
  assert.deepEqual((await run('/drafts', { length: '3', encoding: 'gzip' })).got, [['ab', null], ['cd', null]]);
  // The connection broke off, or it isn't our server that answers.
  await assert.rejects(run('/drafts', { length: '5' }));
  await assert.rejects(run('/drafts', { header: 'other' }));
  await assert.rejects(run('/drafts', { type: 'text/html' }));
  await assert.rejects(run('/drafts', { status: 206 }));
  // Nowhere else, and not when nobody asked for one.
  await assert.rejects(run('/allow'));
  await assert.rejects(run('/drafts', { take: false }));
});

test('every list asks for exactly the email and the file it shows', async () => {
  const asked: unknown[] = [];
  const ask: Ask = async (path, { body }) => { asked.push([path, body]); };
  const two = [{ name: 'a.pdf', bytes: 5 }, { name: 'a.pdf', bytes: null, open: false }];
  const { signal } = new AbortController();
  const lists = [
    filesOf(ask, '/drafts', { op: 'file', id: 'x', version: 'v1' }, two),
    filesOf(ask, '/drafts', { op: 'file', id: 'x', version: 'v2' }, two),
    filesOf(ask, '/original', { id: 'x' }, two),
    filesOf(ask, '/settings/attachment', { id: 'x', kind: 'send' }, two),
  ];
  for (const [first, second] of lists) {
    assert.deepEqual([first.name, first.bytes, second.load], ['a.pdf', 5, undefined]);
    await first.load!(() => {}, signal);
  }
  assert.deepEqual(asked, [
    ['/drafts', { op: 'file', id: 'x', version: 'v1', position: 0, name: 'a.pdf' }],
    ['/drafts', { op: 'file', id: 'x', version: 'v2', position: 0, name: 'a.pdf' }],
    ['/original', { id: 'x', file: { position: 0, name: 'a.pdf' } }],
    ['/settings/attachment', { id: 'x', kind: 'send', position: 0, name: 'a.pdf' }],
  ]);
  // Another version, another email and another place are other files, also under the same name.
  const keys = [...lists.flat(), ...listed(two)].map(file => file.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('a file of the sample is written in one go', async () => {
  const { value } = disk();
  const uri = await createLoader(value).load({ key: 's', name: 's.txt', bytes: null, load: fromData(bytes('Hi')) }, new AbortController().signal);
  assert.ok(uri?.endsWith('/s.txt'));
});

test('an email in Activity asks the part of its story that still has the files', async () => {
  const entry = (kind: 'send' | 'approval', files?: ActivityEntry['files'], more: Partial<ActivityEntry> = {}): ActivityEntry => ({ id: kind, mailboxId: 'm', kind, status: 'sent',
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', version: '1', subject: 'S', recipients: ['a@example.com'], attachmentNames: files?.map(({ name }) => name), files, ...more });
  const plan = { name: 'Plan.pdf', bytes: 5 };
  const story = (request: ActivityEntry, send: ActivityEntry) => ({ requests: [request], sends: [send], entry: send });
  const [kept, gone] = [entry('approval', [{ ...plan, open: true }]), entry('send', [plan])];
  assert.equal(filesIn(story(kept, gone)), kept);
  // Other files under the same name are not the ones that were sent.
  assert.equal(filesIn(story(entry('approval', [{ ...plan, bytes: 6, open: true }]), gone)), gone);
  const asked: unknown[] = [];
  const ask: Ask = async (path, { body }) => { asked.push([path, body]); };
  const [file] = activityFiles(ask, kept);
  await file.load!(() => {}, new AbortController().signal);
  assert.deepEqual(asked, [['/settings/attachment', { id: 'approval', mailboxId: 'm', createdAt: kept.createdAt, kind: 'approval', position: 0, name: 'Plan.pdf' }]]);
  assert.equal(activityFiles(ask, gone)[0].load, undefined);
  // An older server only has the names.
  assert.deepEqual(activityFiles(ask, entry('send', undefined, { attachmentNames: ['Plan.pdf'] })).map(({ name, bytes, load }) => [name, bytes, load]), [['Plan.pdf', null, undefined]]);
});

test('the files beside the one on screen are fetched first, then the others, until it would be too much', () => {
  const files = (...sizes: (number | null | 'here')[]) => sizes.map((size, i): FileItem =>
    ({ key: String(i), name: i + '.pdf', bytes: size === 'here' ? null : size, ...(size === 'here' && { uri: 'file:///' + i }) }));
  assert.deepEqual(beside(files(1, 1, 1, 1, 1), 2), [3, 1, 4, 0]);
  assert.deepEqual(beside(files(1), 0), []);
  // A large one doesn't stop the small ones after it, and neither does one whose size nobody knows.
  assert.deepEqual(beside(files(0, 80, null, 30, 'here', 71, 20), 0, 100), [1, 4, 6]);
  assert.deepEqual(beside(files(1, 5 * 1024 * 1024, 5 * 1024 * 1024, 1), 0), [1, 2]);
});
