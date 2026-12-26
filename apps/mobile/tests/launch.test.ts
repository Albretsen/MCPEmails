import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { catalogs, languages, translate } from '../src/i18n/index.ts';
import own from '../src/i18n/launch.ts';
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
test('the Android widget says the same as the app in every language', () => {
  const names = {
    widget_label: 'Attention', widget_description: 'How many emails are waiting for your decision.',
    widget_waiting: 'waiting', widget_one: '1 email waiting', widget_many: '{count} emails waiting', widget_clear: 'All caught up',
    widget_sign_in: 'Open MCPEmails to sign in', widget_open: 'Open to decide what goes out',
    widget_ends_now: 'Expires in less than a minute', widget_ends_minutes: 'Expires in {count} min', widget_ends_hours: 'Expires in {count} h',
    widget_ends_day: 'Expires in 1 day', widget_ends_days: 'Expires in {count} days',
  };
  for (const key of Object.values(names)) assert.ok(translated.has(key), key);
  for (const language of languages) {
    const xml = readFileSync(`${native}res/values${language === 'en' ? '' : '-' + language}/widget_strings.xml`, 'utf8');
    const texts = Object.fromEntries([...xml.matchAll(/<string name="(\w+)">([^<]+)<\/string>/g)].map(([, name, text]) => [name, text]));
    assert.deepEqual(texts, Object.fromEntries(Object.entries(names).map(([name, key]) => [name,
      translate(language, key).replace('{count}', '%1$d').replaceAll('&', '&amp;').replaceAll("'", "\\'")])), language);
  }
});

test('every text of the iPhone widget comes with it, translated', () => {
  const script = readFileSync('scripts/ios-strings.cjs', 'utf8');
  const code = readdirSync('widget-extension').filter(file => file.endsWith('.swift'))
    .map(file => readFileSync('widget-extension/' + file, 'utf8')).join('\n').replace(/\/\/.*/g, '');
  const texts = [...code.matchAll(/\bt\("([^"]+)"/g), ...code.matchAll(/"(Expires [^"]+)"/g)].map(([, text]) => text);
  assert.ok(texts.length > 10);
  for (const text of texts) {
    assert.ok(translated.has(text), text);
    assert.ok(text in own || script.includes(`'${text}'`), text);
  }
});
