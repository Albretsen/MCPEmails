import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createAlerts, type AlertButton } from '../src/ui/alerts.ts';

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
  assert.match(readFileSync('src/ui/Modal.tsx', 'utf8'), /<AlertHost \/>/);
  // The sheets that are pages of the navigator, and lie above the app as well.
  assert.deepEqual(globSync('src/**/*.tsx').filter(file => /presentation: '/.test(readFileSync(file, 'utf8'))).sort(),
    ['src/settings/AskFirst.tsx', 'src/settings/Dashboard.tsx']);
  assert.match(readFileSync('src/settings/AskFirst.tsx', 'utf8'), /<AlertHost sheet \/>/);
  assert.match(readFileSync('src/settings/Dashboard.tsx', 'utf8'), /route\.params\.sheet && <RequestBanner \/>/);
  assert.match(readFileSync('src/notifications/BannerLayer.tsx', 'utf8'), /<AlertHost sheet \/>/);
});
