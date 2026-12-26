import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { catalogs, languages } from '../src/i18n/index.ts';
import { pressedRequest, readPress, shortcuts } from '../src/launch/shortcuts.ts';
import { widgetValue } from '../src/launch/widget.ts';
import { tabIcons } from '../src/navigation/tabs.ts';
import { badgeCount } from '../src/notifications/badge.ts';
import type { AppData } from '../src/settings/contract.ts';

const item = (id: string, subject: string, more: object = {}) => ({ id, mailboxId: 'box', kind: 'approval', subject,
  createdAt: '2026-12-22T09:00:00Z', recipients: ['maya@example.com'], revision: 1, canDecide: true,
  draft: { subject, body: 'Hello', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null }, ...more });
const data = (attention: object[], more: object = {}) => ({ user: { id: 'sam' }, workspaceId: 'studio', canWrite: true, noDelivery: false,
  mailboxes: [{ id: 'box', notifications: { payloadMode: 'rich' } }, { id: 'quiet', notifications: { payloadMode: 'private' } }],
  attention, ...more }) as unknown as AppData;
const now = Date.parse('2026-12-22T10:00:00Z');

test('the widget has a number and no words while subjects are not shown', () => {
  const waiting = data([item('1', 'Friday’s design review', { expiresAt: '2026-12-22T12:00:00Z', assistant: 'Claude' }), item('2', 'Paper samples')]);
  const value = widgetValue(waiting, false, now);
  assert.deepEqual(value, { v: 1, at: now, count: 2, items: [], expires: ['2026-12-22T12:00:00.000Z', null] });
  assert.doesNotMatch(JSON.stringify(value), /Friday|Paper|maya|Claude|Hello/);
});

test('with subjects it has the first three, what they are about and who asks', () => {
  const waiting = data([1, 2, 3, 4].map(n => item(String(n), 'Subject ' + n, n === 1 ? { expiresAt: '2026-12-22T12:00:00Z', assistant: 'Claude' } : {})));
  const value = widgetValue(waiting, true, now);
  assert.equal(value.count, 4);
  assert.equal(value.expires.length, 4);
  assert.deepEqual(value.items.map(row => row.id), ['1', '2', '3']);
  assert.deepEqual(value.items[0], { id: '1', subject: 'Subject 1', to: 'maya@example.com', assistant: 'Claude', expiresAt: '2026-12-22T12:00:00.000Z' });
  assert.deepEqual(value.items[1], { id: '2', subject: 'Subject 2', to: 'maya@example.com', assistant: '', expiresAt: null });
  assert.doesNotMatch(JSON.stringify(value), /Hello/);
});

test('a mailbox with private notifications counts, and never says what about', () => {
  const value = widgetValue(data([item('1', 'Salary', { mailboxId: 'quiet' }), item('2', 'Paper samples')]), true, now);
  assert.equal(value.count, 2);
  assert.deepEqual(value.items.map(row => row.subject), ['Paper samples']);
  assert.doesNotMatch(JSON.stringify(value), /Salary/);
});

test('a request that has expired is not waiting', () => {
  const value = widgetValue(data([item('1', 'One', { expiresAt: '2026-12-22T10:00:00Z' }), item('2', 'Two', { expiresAt: '2026-12-22T10:01:00Z' })]), true, now);
  assert.deepEqual([value.count, value.expires, value.items.map(row => row.id)], [1, ['2026-12-22T10:01:00.000Z'], ['2']]);
});

test('the widget counts what the app icon counts', () => {
  const mixed = [item('1', 'One'), item('2', 'Two', { canDecide: false }), item('3', 'Three', { kind: 'failed', draft: undefined })];
  for (const shown of [data(mixed), data(mixed, { canWrite: false }), data([])])
    assert.equal(widgetValue(shown, true, now).count, badgeCount(shown));
  assert.deepEqual(widgetValue(data([]), true, now), { v: 1, at: now, count: 0, items: [], expires: [] });
});

test('nothing outside the app goes by a decision that the server hasn’t heard of', () => {
  const read = (file: string) => readFileSync('src/' + file, 'utf8');
  // How it is worked out is in decision-queue.test.ts. The screens only say what they have read, and only while that is fresh.
  assert.match(read('settings/Dashboard.tsx'), /useLaunch\(useMemo\(\(\) => untouched && !stale && !state\.revalidating && foreground \? \{ request, data: untouched, view: state\.view \} : undefined,\s+\[request, untouched, data, /);
  assert.match(read('launch/useLaunch.ts'), /outside\.know\(known\);\s+return \(\) => outside\.know\(\);/);
  assert.match(read('launch/useLaunch.ts'), /if \(state !== 'active'\) outside\.again\(\);\s+outside\.know\(\);/);
  // Behind the app lock there are no screens, so whoever shows it listens by itself.
  assert.match(read('launch/useLaunch.ts'), /^outside\.subscribe\(\(\{ waiting \}\) => \{[\s\S]{0,120}widgetValue\(waiting, /m);
  assert.match(read('notifications/useApprovalPush.ts'), /^outside\.subscribe\(\(\{ waiting, open \}\) => \{\s+badge\.show\(waiting\);[\s\S]{0,400}stillOpen\(open\)/m);
});

test('a subject is one line of a sensible length, and never empty', () => {
  const subjects = (...list: string[]) => widgetValue(data(list.map((subject, i) => item(String(i), subject))), true, now).items.map(row => row.subject);
  const [long, broken, empty] = subjects('👋🏽'.repeat(200), ' Two\r\n\tlines ', ' ');
  assert.equal([...long].length, 120);
  assert.equal(broken, 'Two lines');
  assert.equal(empty, 'No subject');
  // Half an emoji, as a tool leaves it that cuts a subject in the middle.
  assert.deepEqual(subjects('Party 🎉'.slice(0, -1), '\ude00 again 🎉', '\ud83d'), ['Party ', ' again 🎉', 'No subject']);
});

test('the menu of the app icon says how many wait, and only when some do', () => {
  assert.deepEqual(shortcuts(0), [
    { id: 'attention', title: 'Attention', icon: 'bell' },
    { id: 'drafts', title: 'Drafts', icon: 'square.and.pencil' },
    { id: 'activity', title: 'Activity', icon: 'clock.arrow.circlepath' },
  ]);
  assert.deepEqual(shortcuts(2).map(row => row.subtitle), ['2 waiting', undefined, undefined]);
  assert.equal(shortcuts(250)[0].subtitle, '99+ waiting');
  // Native code takes text only.
  assert.ok(shortcuts(0).every(row => Object.values(row).every(value => typeof value === 'string')));
});

test('a press leads to a tab, and to a request while it still waits', () => {
  assert.deepEqual(readPress({ to: 'drafts' }), { tab: 'Drafts' });
  assert.deepEqual(readPress({ to: 'attention', id: '2' }), { tab: 'Attention', id: '2' });
  assert.deepEqual(readPress({ to: 'activity', id: '2' }), { tab: 'Activity' });
  assert.deepEqual(shortcuts(0).map(({ id }) => readPress({ to: id })?.tab), ['Attention', 'Drafts', 'Activity']);
  for (const other of [undefined, null, {}, 'attention', { to: 'settings' }, { to: 'constructor' }, { to: ['drafts'] }])
    assert.equal(readPress(other), undefined);
  const waiting = data([item('1', 'One'), item('2', 'Two', { kind: 'failed', draft: undefined })]);
  assert.equal(pressedRequest({ tab: 'Attention', id: '1' }, waiting), waiting.attention[0]);
  for (const id of ['2', '3', undefined]) assert.equal(pressedRequest({ tab: 'Attention', id }, waiting), undefined);
});

const native = 'modules/air-preview/android/src/main/';
test('Android has an icon for every action on the app icon', () => {
  const code = readFileSync(native + 'java/expo/modules/airpreview/ShortcutsModule.kt', 'utf8');
  for (const { id } of shortcuts(0)) {
    assert.match(code, new RegExp(`"${id}" to R\\.drawable\\.ic_shortcut_${id}\\b`));
    for (const folder of ['drawable', 'drawable-v26']) assert.ok(existsSync(`${native}res/${folder}/ic_shortcut_${id}.xml`));
  }
  assert.ok(Object.values(tabIcons).every(({ android }) => existsSync(`${native}res/drawable/${android}.xml`)));
});

const translated = new Set(catalogs.flatMap(catalog => Object.keys(catalog)));
const load = createRequire(import.meta.url);
const { androidStrings, folder } = load('../scripts/android-strings.cjs') as { androidStrings(language: string): Record<string, string>; folder(language: string): string };
const { iosStrings } = load('../scripts/ios-strings.cjs') as { iosStrings(language: string): Record<string, string> };
test('what Android shows outside the app says the same as the app in every language', () => {
  for (const language of languages) for (const [file, text] of Object.entries(androidStrings(language))) {
    assert.equal(readFileSync(`${folder(language)}/${file}`, 'utf8'), text, `${language}: run node scripts/android-strings.cjs`);
    assert.doesNotMatch(text, /[{}@]|undefined|></, language);
  }
  const names = [...Object.values(androidStrings('en')).join('').matchAll(/name="(\w+)"/g)].map(([, name]) => name);
  const used = readdirSync(native, { recursive: true, encoding: 'utf8' }).filter(file => /\.kt$|\.xml$/.test(file) && !/_strings\.xml$/.test(file))
    .flatMap(file => [...readFileSync(native + file, 'utf8').matchAll(/(?:R\.string\.|@string\/)((?:widget|mcp)_\w+)/g)].map(([, name]) => name));
  assert.deepEqual([...new Set(used)].sort(), names.sort());
});

test('every text in the native code of the iPhone app comes with it, translated', () => {
  const swift = ['widget-extension', 'notification-extension', 'notify-extension', 'modules/air-preview/ios'].flatMap(place =>
    readdirSync(place).filter(file => file.endsWith('.swift')).map(file => readFileSync(`${place}/${file}`, 'utf8'))).join('\n').replace(/^\s*\/\/.*/gm, '');
  const texts = [/\bt\("([^"\\]+)"/g, /"(Expires [^"]+)"/g, /NSLocalizedString\("([^"]+)"/g, /Self\.text\("([^"]+)"/g]
    .flatMap(call => { const found = [...swift.matchAll(call)].map(([, text]) => text); assert.ok(found.length > 1, String(call)); return found; });
  for (const language of languages) {
    const strings = iosStrings(language);
    for (const text of texts) assert.ok(strings[text]?.trim(), `${language} ${text}`);
  }
  for (const text of texts) assert.ok(translated.has(text), text);
});
