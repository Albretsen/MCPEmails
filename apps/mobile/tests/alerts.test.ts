import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createAlerts, settleTime, type AlertButton } from '../src/ui/alerts.ts';

function open() {
  const alerts = createAlerts();
  const app = Symbol('app');
  const close = alerts.host(app, 0);
  const done: string[] = [];
  const discard: AlertButton[] = [
    { text: 'Keep editing', style: 'cancel', onPress: () => done.push('kept') },
    { text: 'Discard', style: 'destructive', onPress: () => done.push('discarded') },
  ];
  return { alerts, app, close, done, discard };
}

test('no question survives leaving the app, and pressing it afterwards does nothing', () => {
  for (const state of ['inactive', 'background']) {
    const { alerts, app, done, discard } = open();
    alerts.show('Discard changes?', undefined, discard);
    const shown = alerts.shown(app)!;
    assert.equal(shown.title, 'Discard changes?');
    alerts.left(state);
    assert.equal(alerts.shown(app), undefined, state);
    alerts.answer(shown, shown.buttons[1]);
    assert.deepEqual(done, ['kept'], state);
  }
});

test('a message stays through a glance at Control Center, and is gone once the app is left', () => {
  const { alerts, app } = open();
  alerts.show('Check your draft', 'Add a recipient.');
  alerts.left('inactive');
  assert.ok(alerts.shown(app));
  alerts.left('active');
  assert.ok(alerts.shown(app));
  alerts.left('background');
  assert.equal(alerts.shown(app), undefined);
});

test('nothing is shown over the lock, not even an answer that arrives late', () => {
  const { alerts, app, done, discard } = open();
  alerts.show('Discard changes?', undefined, discard);
  const unlock = alerts.block();
  assert.equal(alerts.shown(app), undefined);
  alerts.show('Not saved');
  alerts.show('Reject this draft?', undefined, discard);
  unlock();
  assert.equal(alerts.shown(app), undefined);
  assert.deepEqual(done, ['kept', 'kept']);
});

test('the highest sheet shows an alert, and takes its question along when it closes', () => {
  const { alerts, app, close, done, discard } = open();
  const [sheet, file] = [Symbol('sheet'), Symbol('file')];
  const closeSheet = alerts.host(sheet, 1);
  const closeFile = alerts.host(file, 2);
  alerts.show('Check attachments');
  assert.deepEqual([!!alerts.shown(app), !!alerts.shown(sheet), !!alerts.shown(file)], [false, false, true]);
  closeFile();
  assert.ok(alerts.shown(sheet), 'a message can still be read');
  assert.equal(alerts.dismiss(), true);
  alerts.show('Discard changes?', undefined, discard);
  closeSheet();
  assert.equal(alerts.shown(app), undefined);
  assert.deepEqual(done, ['kept']);
  assert.equal(alerts.dismiss(), false);
  close();
  alerts.show('Too late');
  assert.equal(alerts.dismiss(), false);
});

test('one tap is one answer, and the next alert waits for it', () => {
  const { alerts, app, done, discard } = open();
  alerts.show('First', undefined, discard);
  alerts.show('Second');
  const first = alerts.shown(app)!;
  alerts.answer(first, first.buttons[1]);
  alerts.answer(first, first.buttons[1]);
  assert.deepEqual(done, ['discarded']);
  assert.equal(alerts.shown(app)?.title, 'Second');
});

test('the second tap of a double tap does not reach what lay under a dialog or a sheet', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { alerts, app, discard } = open();
  let updates = 0;
  alerts.subscribe(() => updates++);
  assert.equal(alerts.settling(app), false);
  alerts.show('Discard changes?', undefined, discard);
  const shown = alerts.shown(app)!;
  assert.equal(alerts.settling(app), false, 'opening takes no taps');
  alerts.answer(shown, shown.buttons[1]);
  // Gone at once. Only the taps wait.
  assert.equal(alerts.shown(app), undefined);
  assert.equal(alerts.settling(app), true);
  t.mock.timers.tick(settleTime - 1);
  assert.equal(alerts.settling(app), true);
  const before = updates;
  t.mock.timers.tick(1);
  assert.equal(alerts.settling(app), false);
  assert.equal(updates, before + 1);

  // A sheet leaves it to the highest one that is still there.
  const [sheet, prompt] = [Symbol('sheet'), Symbol('prompt')];
  const closeSheet = alerts.host(sheet, 1);
  alerts.host(prompt, 2)();
  assert.deepEqual([alerts.settling(app), alerts.settling(sheet)], [false, true]);
  t.mock.timers.tick(settleTime);
  closeSheet();
  assert.equal(alerts.settling(app), true);
});

test('a modal in its own window is gone before a render, so what lies under it takes no taps from the start', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { alerts, app } = open();
  const [sheet, modal] = [Symbol('sheet'), Symbol('modal')];
  alerts.host(sheet, 1);
  assert.equal(alerts.settling(app), false, 'on Android the sheet lies in the same window as the app');
  const close = alerts.host(modal, 2, true);
  assert.deepEqual([app, sheet, modal].map(alerts.settling), [true, true, false]);
  const seen: boolean[] = [];
  alerts.subscribe(() => seen.push(alerts.settling(sheet)));
  close();
  assert.ok(seen.length && seen.every(Boolean), 'without a gap');
  t.mock.timers.tick(settleTime);
  assert.deepEqual([app, sheet].map(alerts.settling), [false, false]);
  const again = alerts.host(modal, 2, true);
  alerts.block();
  again();
  assert.deepEqual([app, sheet].map(alerts.settling), [false, false]);
});

test('leaving and locking take that away at once, and do not start it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const how of ['inactive', 'background', 'lock', 'clear']) {
    const { alerts, app } = open();
    alerts.host(Symbol(), 1)();
    assert.equal(alerts.settling(app), true);
    const unlock = how === 'lock' ? alerts.block() : undefined;
    if (how === 'clear') alerts.clear();
    else if (!unlock) alerts.left(how);
    assert.equal(alerts.settling(app), false, how);
    if (how === 'clear') continue;
    alerts.host(Symbol(), 1)();
    assert.equal(alerts.settling(app), false, how);
    unlock?.();
    alerts.left('active');
    alerts.host(Symbol(), 1)();
    assert.equal(alerts.settling(app), true, how);
  }
});

test('what takes those taps is no stop for a screen reader', () => {
  const source = readFileSync('src/ui/AlertHost.tsx', 'utf8');
  const shield = source.slice(source.indexOf('function Shield'), source.indexOf('/** Under the lock'));
  assert.match(shield, /accessible=\{false\} accessibilityElementsHidden\s+importantForAccessibility="no-hide-descendants" onStartShouldSetResponder/);
  assert.doesNotMatch(shield, /accessibilityViewIsModal|useCover/);
  // The card goes with a tap on it, and the row or button under it doesn't get the second one.
  const card = readFileSync('src/attention/DecisionToast.tsx', 'utf8');
  assert.match(card, /const back = \(\) => \{ alerts\.settle\(\); if \(undo\.undo\(id\)\)/);
  assert.equal(card.match(/onPress=\{\(\) => \{ alerts\.settle\(\); haptic\.select\(\); close\(\);/g)?.length, 2);
});

test('every alert in the app is its own', () => {
  let uses = 0;
  for (const file of [...globSync('src/**/*.{ts,tsx}'), 'App.tsx']) {
    const source = readFileSync(file, 'utf8');
    // The system's stays above the app lock, with buttons that work.
    assert.doesNotMatch(source, /\bAlert\.(alert|prompt)\b|import \{[^}]*\bAlert\b[^}]*\} from 'react-native'|ActionSheetIOS/, file);
    uses += source.match(/\bshowAlert\(/g)?.length ?? 0;
  }
  assert.ok(uses > 20);
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /<AlertHost \/>/);
  // The page while the app is out of sight, the lock, and everything before it is known which.
  assert.equal(app.match(/<NoAlerts \/>/g)?.length, 3);
  assert.match(readFileSync('src/ui/Modal.tsx', 'utf8'), /<AlertHost apart \/>/);
  // The sheets that are pages of the navigator, and lie above the app as well.
  assert.deepEqual(globSync('src/**/*.tsx').filter(file => /presentation: '/.test(readFileSync(file, 'utf8'))).sort(),
    ['src/settings/AskFirst.tsx', 'src/settings/RequestScreen.tsx']);
  assert.match(readFileSync('src/settings/AskFirst.tsx', 'utf8'), /<AlertHost sheet \/>/);
  assert.match(readFileSync('src/settings/RequestScreen.tsx', 'utf8'), /sheet && <RequestBanner \/>/);
  assert.match(readFileSync('src/notifications/BannerLayer.tsx', 'utf8'), /<AlertHost sheet \/>/);
});
