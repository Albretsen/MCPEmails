import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAdding } from '../src/approval/arrivals.ts';
import { maxBytes, maxWithNew, safeName } from '../src/approval/attachmentProtocol.ts';
import { asName, filesProblem, freeName, longSide, photoName, preparePhoto, type Look, type Photo } from '../src/approval/photoUtils.ts';
import { hours } from '../src/i18n/dates.ts';
import { languages } from '../src/i18n/index.ts';

const mega = 1_000_000;
const place = 'GPS 59.91 10.75';
const heic: Photo = { uri: 'ImagePicker/IMG_1.heic', width: 4032, height: 3024, mimeType: 'image/heic' };

/** A phone's files, and an encoder that writes a picture of `bytes(look)` with nothing but the picture in it. */
function phone(photo: Photo, bytes: (look: Look) => number, original = place) {
  const files = new Map([[photo.uri, original]]);
  const looks: Look[] = [];
  return {
    files, looks,
    calls: {
      draw: async (uri: string, look: Look) => {
        assert.ok(files.has(uri), 'draws from the original');
        looks.push(look);
        const drawn = `drawn-${looks.length}.${look.type}`;
        files.set(drawn, 'picture');
        return { uri: drawn, size: bytes(look) };
      },
      read: async (uri: string) => new TextEncoder().encode(files.get(uri)!),
      remove: (uri: string) => { files.delete(uri); },
    },
  };
}

test('a photo from a phone is sent as the largest JPEG that fits', async () => {
  const { calls, looks, files } = phone(heic, () => 900_000);
  assert.deepEqual(await preparePhoto(heic, maxBytes, calls), { uri: 'drawn-1.jpg', size: 900_000, type: 'jpg' });
  assert.deepEqual(looks, [{ type: 'jpg', side: 2048, quality: .8 }]);
  assert.deepEqual([...files.keys()], ['drawn-1.jpg']);
});

test('a photo gets smaller step by step until it fits, and what is not used is deleted', async () => {
  const stepped = phone(heic, ({ side, quality }) => side! * side! * quality! / 3);
  const small = await preparePhoto(heic, 400_000, stepped.calls);
  assert.ok(small.size <= 400_000);
  assert.deepEqual(stepped.looks.map(({ side, quality }) => [side, quality]), [[2048, .8], [2048, .6], [1600, .7], [1280, .7]]);
  assert.deepEqual([...stepped.files.keys()], [small.uri]);
  // Nothing fits: it comes as small as it gets, and the form says that there is no room.
  const none = phone(heic, () => 300_000);
  assert.equal((await preparePhoto(heic, 1000, none.calls)).size, 300_000);
  assert.equal(none.looks.at(-1)!.side, 1024);
  assert.deepEqual([...none.files.keys()], ['drawn-5.jpg']);
});

test('a screenshot stays sharp, also a long one', async () => {
  const shot: Photo = { uri: 'shot.png', width: 1290, height: 2796, mimeType: 'image/png' };
  const { calls, looks } = phone(shot, () => 800_000);
  assert.equal((await preparePhoto(shot, maxBytes, calls)).type, 'png');
  assert.deepEqual(looks, [{ type: 'png' }]);
  // With little room, or a photo saved as a PNG: a JPEG of the same size comes before a smaller one.
  const heavy = phone(shot, ({ type }) => type === 'png' ? 6 * mega : 700_000);
  assert.equal((await preparePhoto(shot, maxBytes, heavy.calls)).type, 'jpg');
  assert.deepEqual(heavy.looks, [{ type: 'png' }, { type: 'jpg', quality: .9 }]);
  // Too many points to draw at once.
  const huge = phone({ ...shot, width: 8000, height: 6000 }, () => 700_000);
  await preparePhoto({ ...shot, width: 8000, height: 6000 }, maxBytes, huge.calls);
  assert.deepEqual(huge.looks, [{ type: 'jpg', side: 2048, quality: .8 }]);
  assert.equal(longSide(2048, { width: 4032, height: 3024 }), 2048);
  assert.equal(longSide(2048, { width: 3024, height: 4032 }), 2048);
  // Ten screens long. At 2048 its text would be 95 points wide.
  assert.ok(longSide(2048, { width: 1290, height: 27960 }) > 8000);
  assert.equal(longSide(2048, { width: 0, height: 0 }), 2048);
});

test('nothing that is sent says where, when or with what a photo was taken', async () => {
  const kinds = ['image/heic', 'image/jpeg', 'image/png', 'image/webp', 'image/gif', undefined];
  for (const mimeType of kinds) for (const room of [maxBytes, 100]) {
    const photo = { ...heic, mimeType };
    // The place is in the picture's notes. A GIF has them as "XMP Data".
    const { calls, files } = phone(photo, () => 200_000, 'XMP DataXMP ' + place);
    const { uri } = await preparePhoto(photo, room, calls);
    assert.equal(files.get(uri), 'picture');
    assert.deepEqual([...files.values()].filter(content => content.includes(place)), []);
  }
  // A drawing that fails leaves the original no longer than one that works.
  for (const mimeType of kinds) {
    const { calls, files } = phone({ ...heic, mimeType }, () => 1, 'XMP Data');
    await assert.rejects(preparePhoto({ ...heic, mimeType }, maxBytes, { ...calls, draw: async () => { throw new Error(); } }));
    assert.equal(files.size, 0);
  }
  const unread = phone({ ...heic, mimeType: 'image/gif' }, () => 1);
  await assert.rejects(preparePhoto({ ...heic, mimeType: 'image/gif' }, maxBytes, { ...unread.calls, read: async () => { throw new Error(); } }));
  assert.equal(unread.files.size, 0);
  // A GIF keeps moving when it has no notes at all.
  const moving = phone({ ...heic, mimeType: 'image/gif' }, () => 1, 'GIF89a X and more X');
  assert.deepEqual(await preparePhoto({ ...heic, mimeType: 'image/gif' }, maxBytes, moving.calls), { uri: heic.uri, size: 19, type: 'gif' });
});

test('the app asks for no access to all photos and never reads what a photo says about itself', () => {
  const source = readFileSync('src/approval/photos.ts', 'utf8');
  assert.doesNotMatch(source, /MediaLibraryPermission|getPendingResult|base64: true/);
  assert.match(source, /exif: false/);
  // Every photo goes through preparePhoto, and what the system's screens leave behind is deleted before and after.
  assert.match(source, /prepare\(photo, room\) \{\s+const \{ uri, size, type \} = await preparePhoto\(/);
  assert.match(source, /if \(!busy\+\+\) clear\(\);\s+try \{ await adding\.add\(form, room, choose\); \} finally \{ if \(!--busy\) clear\(\); \}/);
});

test('names are free, readable and safe in every language', () => {
  assert.equal(freeName('Plan.pdf', []), 'Plan.pdf');
  assert.equal(freeName('Plan.pdf', ['plan.PDF']), 'Plan (2).pdf');
  assert.equal(freeName('Plan.pdf', ['Plan.pdf', 'Plan (2).pdf', 'Plan (4).pdf']), 'Plan (3).pdf');
  assert.equal(freeName('Notes', ['Notes']), 'Notes (2)');
  assert.equal(freeName('Cafe\u0301.txt', ['Caf\u00e9.txt']), 'Cafe\u0301 (2).txt');
  assert.equal(asName('Photo 26 Dec 14:30'), 'Photo 26 Dec 14.30');
  assert.equal(asName('Foto 26/12 2:30\u202fp.\u00a0m.'), 'Foto 26.12 2.30 p. m');
  // Files from elsewhere can have a name that nobody could send or read.
  assert.equal(asName(' ..Plan\n A\u0000/B.pdf '), 'Plan A.B.pdf');
  assert.equal(safeName(asName('invoice.pdf.ex\u202ee')), false);
  assert.match(photoName(new Date(2026, 11, 26, 14, 30)), /^Photo .*26.* 2\.30 PM$/);
  const at = new Date(2026, 11, 26, 14, 30);
  for (const tag of [...languages, 'en-GB', 'nb-NO', 'fa-IR', 'ar-EG']) {
    const name = asName(at.toLocaleDateString(tag, { day: 'numeric', month: 'short' }) + ' ' + at.toLocaleTimeString(tag, { hour: 'numeric', minute: '2-digit' })) + '.jpg';
    assert.ok(safeName(name), tag + ' ' + name);
    assert.doesNotMatch(name, /\.\.|  /);
  }
});

test('times follow the 24 hour switch of the phone, not only its region', () => {
  const at = new Date(2026, 11, 26, 14, 30);
  const written = (tag: string, day24?: boolean) => at.toLocaleTimeString(tag, hours(tag, day24)).replace(/\s/g, ' ');
  assert.equal(written('en-US'), '2:30 PM');
  assert.equal(written('en-US', false), '2:30 PM');
  assert.equal(written('en-US', true), '14:30');
  assert.equal(new Date(2026, 11, 26, 0, 5).toLocaleTimeString('en-US', hours('en-US', true)), '00:05');
  assert.equal(written('nb-NO', true), '14:30');
  assert.match(written('nb-NO', false), /^2[.:]30 /);
  // Nothing is asked for that the region does by itself.
  assert.deepEqual(hours('nb-NO', true), hours('nb-NO'));
  assert.deepEqual(hours('en-US', false), hours('en-US'));
});

test('files that do not fit say which one it is and how much is left', () => {
  const file = (name: string, size?: number) => ({ name, size, added: true });
  assert.equal(filesProblem([]), null);
  assert.equal(filesProblem([file('a', maxWithNew)]), null);
  assert.equal(filesProblem([file('a', 3 * mega), file('b', mega), file('sample')]), null);
  assert.deepEqual(filesProblem([file('a', 1), file('film.mov', maxWithNew + 1)]),
    { name: 'film.mov', reason: '“film.mov” is too large. Files can be 4 MB in total. Remove it or choose a smaller one.' });
  assert.deepEqual(filesProblem([file('plan.pdf', 2.14 * mega), file('b.jpg', 2 * mega)]),
    { name: 'b.jpg', reason: '“b.jpg” doesn’t fit. 1.8 MB of 4 MB is left. Remove a file or choose a smaller one.' });
  assert.match(filesProblem([file('plan.pdf', maxWithNew - 88_500), file('b.jpg', mega)])!.reason, / 88 KB of 4 MB is left\./);
  assert.match(filesProblem([file('plan.pdf', maxWithNew - 100), file('b.jpg', mega)])!.reason, /already take up all 4 MB/);
  assert.match(filesProblem([file('empty.txt', 0)])!.reason, /is empty/);
  // The next file is only in the way until there is room for it.
  assert.equal(filesProblem([file('b.jpg', 2 * mega)]), null);
  assert.deepEqual(filesProblem(Array.from({ length: 12 }, (_, n) => file(n + '.txt', 1))), { reason: 'An email takes up to 10 files. Remove 2 of them.' });
});

test('files of the assistant can be more than what somebody adds, and are never what is in the way', () => {
  const plan = { name: 'plan.pdf', size: maxBytes };
  assert.equal(filesProblem([plan]), null);
  // Whichever is named first, it is the added one that has no room.
  const photo = { name: 'b.jpg', size: 1000, added: true };
  for (const files of [[plan, photo], [photo, plan]])
    assert.deepEqual(filesProblem(files), { name: 'b.jpg', reason: '“b.jpg” doesn’t fit. The other files already take up all 4 MB. Remove one of them.' });
  assert.match(filesProblem([{ ...photo, size: 2 * mega }, { ...plan, size: 3 * mega }])!.reason, /1 MB of 4 MB is left/);
  assert.equal(filesProblem([{ ...plan, size: maxWithNew - 1000 }, photo]), null);
});

type Copy = { uri: string; size?: number };
const photo = (uri: string): Photo => ({ uri, width: 1, height: 1 });
/** Photos are made ready one at a time, when the test says so. */
function adding() {
  const removed: string[] = [];
  const asked: { uri: string; room: number; done: (size?: number) => Promise<void> }[] = [];
  const store = createAdding<Copy>({
    remove: uri => { removed.push(uri); },
    prepare: ({ uri }, room) => new Promise((resolve, reject) => asked.push({ uri, room, done: async size => {
      if (size === undefined) reject(new Error()); else resolve({ uri: uri + '.jpg', size });
      await new Promise(setImmediate);
    } })),
  });
  return { ...store, removed, asked };
}

test('photos are made ready one after the other and wait until the form takes them', async () => {
  const { add, get, take, asked, removed, subscribe } = adding();
  let told = 0;
  subscribe(() => { told++; });
  const [a, b, c] = ['a', 'b', 'c'].map(photo);
  const done = add('one', 900, async () => ({ photos: [a, b, c] }));
  assert.ok(get('one').open);
  await new Promise(setImmediate);
  assert.deepEqual(get('one'), { open: undefined, photos: [a, b, c], ready: [], failed: false });
  await asked[0].done(100);
  // Taken in between, or later: another form never sees them, and a form that opens again does.
  assert.deepEqual(get('two').ready, []);
  assert.deepEqual(take('one'), [{ uri: 'a.jpg', size: 100 }]);
  assert.deepEqual(take('one'), []);
  await asked[1].done(300);
  await asked[2].done(500);
  await done;
  assert.deepEqual(asked.map(({ uri, room }) => [uri, room]), [['a', 300], ['b', 400], ['c', 500]]);
  assert.deepEqual(take('one').map(({ uri }) => uri), ['b.jpg', 'c.jpg']);
  // Nothing is left behind for the next time.
  assert.equal(get('one'), get('never'));
  assert.deepEqual(removed, []);
  assert.ok(told >= 6);
});

test('files that need no work are there at once, and a second screen is not opened on top of the first', async () => {
  const { add, get, take } = adding();
  let opened = 0;
  const first = add('one', 100, async () => { opened++; return { files: [{ uri: 'plan.pdf', size: 5 }] }; });
  await add('one', 100, async () => { opened++; return {}; });
  await first;
  assert.equal(opened, 1);
  assert.deepEqual(take('one'), [{ uri: 'plan.pdf', size: 5 }]);
  await add('one', 100, async () => ({}));
  assert.equal(get('one'), get('never'));
});

test('what is taken out, saved or left never comes back into an email', async () => {
  const { add, get, leaveOut, end, asked, removed } = adding();
  const [a, b, c] = ['a', 'b', 'c'].map(photo);
  void add('one', 900, async () => ({ photos: [a, b, c] }));
  await new Promise(setImmediate);
  leaveOut('one', a);
  leaveOut('one', b);
  await asked[0].done(100);
  // The first was nearly done: its copy goes. The second is not even begun, and gives its room to the third.
  assert.deepEqual(removed, ['a.jpg', 'b']);
  assert.deepEqual(asked.map(({ uri, room }) => [uri, room]), [['a', 300], ['c', 900]]);
  end('one');
  // The same email is opened again and gets another photo.
  void add('one', 900, async () => ({ photos: [photo('d')] }));
  await new Promise(setImmediate);
  await asked[1].done(100);
  assert.deepEqual(removed, ['a.jpg', 'b', 'c.jpg']);
  assert.deepEqual(get('one').photos.map(({ uri }) => uri), ['d']);
  await asked[2].done(100);
  end('one');
  assert.deepEqual(removed, ['a.jpg', 'b', 'c.jpg', 'd.jpg']);
  // Left while the system still handed them over.
  let hand = (_: { photos: Photo[] }) => {};
  const late = add('one', 900, () => new Promise(resolve => { hand = resolve; }));
  end('one');
  hand({ photos: [photo('e')] });
  await late;
  assert.equal(removed.at(-1), 'e');
  assert.equal(get('one'), get('never'));
});

test('signing out forgets what was on its way, and what comes late is deleted', async () => {
  const { add, get, clear, asked, removed } = adding();
  void add('one', 900, async () => ({ photos: ['a', 'b'].map(photo) }));
  await new Promise(setImmediate);
  clear();
  assert.equal(get('one'), get('never'));
  await asked[0].done(100);
  assert.deepEqual(removed, ['a.jpg', 'b']);
  assert.match(readFileSync('App.tsx', 'utf8'), /auth\.status === 'signedOut'\) \{[^}]*forgetFiles\(\);/);
  assert.match(readFileSync('src/approval/photos.ts', 'utf8'), /function forgetFiles\(\) \{ adding\.clear\(\); clear\(\); empty\('DocumentPicker'\); \}/);
});

test('a form keeps its photos through a lock, and lets go of them when it is saved or left', () => {
  const files = readFileSync('src/approval/localFiles.ts', 'utf8');
  assert.match(files, /assets\.current \?\?= new Map\(stillHere\(remote\?\.kept\?\.\(\)\)/);
  assert.match(files, /keep\(\(remote\?\.kept\?\.\(\) \?\? \[\]\)\.map\(\(\{ name \}\) => name\)\)/);
  const form = readFileSync('src/approval/Sheets.tsx', 'utf8');
  // The references go with the text, and never to the server.
  assert.match(form, /attachments, files: local\.picked\(attachments\)/);
  assert.match(form, /const whole = \(\{ files: _, \.\.\.next \}: Draft\)/);
  // Also while the phone shows its own screen over a form nobody has changed yet.
  assert.match(form, /keep\.current\?\.\(edited \|\| onWay \|\| choosingPerson \? next : undefined\)/);
  // The next editor starts from what was saved, not from what was typed before the lock.
  assert.match(readFileSync('src/approval/Review.tsx', 'utf8'), /if \(!on\) \{ setTyped\(undefined\);/);
});

test('Save waits for what is on its way, and makes no new version of an email that is the same', () => {
  const form = readFileSync('src/approval/Sheets.tsx', 'utf8');
  assert.match(form, /if \(onWay\) return wait\(true\);/);
  assert.match(form, /if \(!waiting \|\| onWay\) return;/);
  assert.match(form, /if \(!onWay && !failed && about === words\(initial\)\) return leave\(\);/);
  // A mistake that was there before is still shown, also when nothing else changed.
  assert.ok(form.indexOf('setWrong({ ...problem, about })') < form.indexOf('about === words(initial)'));
});

test('a photo that could not be added is said until the next try', async () => {
  const { add, get, asked, end } = adding();
  void add('one', 900, async () => ({ photos: ['a', 'b'].map(photo) }));
  await new Promise(setImmediate);
  await asked[0].done();
  assert.ok(get('one').failed);
  await asked[1].done(5);
  // The other one is there, and it still says that something is missing.
  assert.deepEqual([get('one').ready.length, get('one').failed], [1, true]);
  await add('one', 900, async () => ({}));
  assert.equal(get('one').failed, false);
  await add('one', 900, async () => { throw new Error(); });
  assert.deepEqual(get('one'), { photos: [], ready: [{ uri: 'b.jpg', size: 5 }], failed: true, open: undefined });
  end('one');
  assert.equal(get('one'), get('never'));
});
