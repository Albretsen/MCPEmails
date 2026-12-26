import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { watchLeaving } from '../src/ui/leaving.ts';

// A page with a password field, as the phone sees it: it looks at the text in
// the field at the moment the field leaves the screen.
function page(password: string) {
  const listeners = new Map<string, Set<(event: { data?: unknown }) => void>>();
  const state = { text: password, seen: [] as string[] };
  const stop = watchLeaving({
    addListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
      return () => { listeners.get(type)!.delete(listener); };
    },
  }, () => { state.text = ''; }, () => { state.text = password; });
  const send = (type: string, data?: object) => { for (const listener of [...listeners.get(type) ?? []]) listener({ data }); };
  return Object.assign(state, {
    send, stop,
    gone: () => { state.seen.push(state.text); },
    listening: () => [...listeners.values()].some(set => set.size > 0),
  });
}

test('the password is out of its field before the page is gone, whichever way it goes', () => {
  const ways: Record<string, (p: ReturnType<typeof page>) => void> = {
    // iOS starts the header's button and the swipe itself, and tells when they start.
    'back button or swipe on iOS': p => { p.send('transitionStart', { closing: true }); p.gone(); p.send('beforeRemove'); p.send('transitionEnd', { closing: true }); },
    // Android's button, and every other page that takes its place.
    'back button on Android, or another way to sign in': p => { p.send('beforeRemove'); p.gone(); },
    'another page on top': p => { p.send('transitionStart', { closing: true }); p.gone(); },
  };
  for (const [way, leave] of Object.entries(ways)) {
    const p = page('typed');
    p.send('transitionStart', { closing: false });
    p.send('transitionEnd', { closing: false });
    assert.equal(p.text, 'typed', way);
    leave(p);
    assert.deepEqual(p.seen, [''], way);
    assert.equal(p.text, '', way);
  }
});

test('what was typed is back when the page is, and not a moment earlier', () => {
  const p = page('typed');
  p.send('transitionStart', { closing: true });
  p.send('gestureCancel');
  assert.equal(p.text, 'typed');
  // Under another page. Its swipe back starts, and is let go: this page leaves the screen again.
  p.send('transitionStart', { closing: true });
  p.gone();
  p.send('transitionStart', { closing: false });
  p.gone();
  p.send('transitionStart', { closing: false });
  assert.deepEqual(p.seen, ['', '']);
  p.send('transitionEnd', { closing: false });
  assert.equal(p.text, 'typed');
  p.stop();
  assert.equal(p.listening(), false);
});

test('signing in takes the form away as it is, so the phone can still offer to save the password', () => {
  const p = page('right');
  // The whole sign-in stack is taken down. No page in it is told.
  p.stop();
  p.gone();
  assert.deepEqual(p.seen, ['right']);
});

test('the native field is emptied before the state, and a refused password is dropped for good', () => {
  const form = readFileSync('src/ui/Credentials.tsx', 'utf8');
  assert.match(form, /const empty = useCallback\(\(\) => \{\n\s+passwordRef\.current\?\.clear\(\);\n\s+forgetTyped\(\);/);
  assert.match(form, /const forget = useCallback\(\(\) => \{\n\s+empty\(\);\n\s+setPassword\(''\);/);
  assert.match(form, /const leave = useCallback\(\(\) => \{\n\s+empty\(\);\n\s+setAway\(true\);/);
  assert.match(form, /if \(auth\.refused\) forget\(\);/);
  assert.equal(form.match(/setPassword\(''\)/g)?.length, 1);
  assert.match(form, /leave\(\);\n\s+openReset\(email\.trim\(\)\);/);
  // Without any movement iOS takes the page away before the app hears about it.
  assert.match(readFileSync('src/onboarding/FirstRun.tsx', 'utf8'), /name="Credentials"[\s\S]{0,400}animation: reduced \? 'fade' : 'default'/);
  for (const file of ['src/ui/Credentials.tsx', 'src/ui/ResetPassword.tsx', 'src/auth/session.ts', 'src/auth/staging.ts'])
    assert.doesNotMatch(readFileSync(file, 'utf8'), /console\.|SecureStore|AsyncStorage/, file);
});

test('the part that makes Android forget a password is in the build, under the name the app asks for', () => {
  // Without it nothing fails, because older builds don't have it either.
  const module = 'modules/air-preview/';
  assert.match(readFileSync('src/ui/autofill.ts', 'utf8'), /requireOptionalNativeModule<.*>\('Autofill'\)/);
  assert.match(readFileSync(module + 'android/src/main/java/expo/modules/airpreview/AutofillModule.kt', 'utf8'),
    /Name\("Autofill"\)[\s\S]*Function\("cancel"\)[\s\S]*AutofillManager::class\.java\)\?\.cancel\(\)/);
  assert.ok(JSON.parse(readFileSync(module + 'expo-module.config.json', 'utf8')).android.modules.includes('expo.modules.airpreview.AutofillModule'));
});
