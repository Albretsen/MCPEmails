import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { forget } from '../src/onboarding/websites.ts';

const soon = () => new Promise(resolve => setImmediate(resolve));

/** The browser inside the app, with a page that goes when it is told to. */
function browser() {
  const steps: string[] = [];
  let slide!: () => void;
  const gone = new Promise<void>(resolve => { slide = resolve; });
  return { steps, slide, pages: {
    async front() { steps.push('front'); },
    close() { steps.push('close'); return gone; },
    async clear() { steps.push('clear'); },
  } };
}

test('an open page goes before what websites kept is cleared, or it would write its sign-in again', async () => {
  const { steps, slide, pages } = browser();
  const done = forget(pages, 50);
  await soon();
  assert.deepEqual(steps, ['front', 'close']);
  slide();
  await done;
  assert.deepEqual(steps, ['front', 'close', 'clear']);
});

test('without a page it is cleared at once, and a page that never goes doesn’t keep it', async () => {
  for (const close of [
    () => Promise.reject(new Error('No page is open')),
    () => { throw new Error('No such function'); },
    () => new Promise(() => {}),
  ]) {
    const { steps, pages } = browser();
    await forget({ ...pages, close }, 5);
    assert.deepEqual(steps, ['front', 'clear']);
  }
});

test('an app that isn’t in front clears when it is back', async () => {
  const { steps, slide, pages } = browser();
  let back!: () => void;
  const done = forget({ ...pages, front: () => new Promise<void>(resolve => { back = resolve; }) }, 50);
  await soon();
  assert.deepEqual(steps, []);
  back();
  slide();
  await done;
  assert.deepEqual(steps, ['close', 'clear']);
});

test('nothing that goes wrong reaches whoever signs out', async () => {
  const fails = () => Promise.reject(new Error('Browser unavailable'));
  await forget({ front: fails, close: fails, clear: fails }, 5);
  await forget({ front: async () => {}, close: fails, clear: fails }, 5);
});

test('every end of a session clears the websites, and so does a start without one', () => {
  const read = (file: string) => readFileSync(file, 'utf8');
  const auth = read('src/auth/useAuth.ts');
  // Nobody waits for it.
  assert.match(/async remove\(\) \{([^}]+)\}/.exec(auth)![1], /^ +forgetWebsites\(\);$/m);
  assert.match(auth, /const saved = await record\.load\(\);\n(?: +\/\/ .+\n)* +if \(!saved\) forgetWebsites\(\);\n +return saved;/);
  assert.match(read('src/onboarding/browser.ts'), /forget\(\{ front: inFront, close: Browser\.dismissBrowser, clear: \(\) => native\.forgetWebsitesAsync!\(\) \}\)/);
  // iOS only takes it on the main thread.
  assert.match(read('modules/air-preview/ios/AirPreviewModule.swift'),
    /AsyncFunction\("forgetWebsitesAsync"\) \{ self\.settings\.forgetWebsites\(\) \}\.runOnQueue\(\.main\)/);
  const swift = /func forgetWebsites\(\) \{\n([\s\S]+?)\n {2}\}/.exec(read('modules/air-preview/ios/SettingsBrowser.swift'))![1];
  assert.match(swift, /SFSafariViewController\.DataStore\.default\.clearWebsiteData\(/);
  assert.match(swift, /if controller == nil \{ clear\(\) \} else \{ finish\(dismiss: true, then: clear\) \}/);
});
