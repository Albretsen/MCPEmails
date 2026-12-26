import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { resetRequest, validAddress } from '../src/onboarding/reset.ts';

const online = async () => false;

test('asking for a new password opens the browser, and says when it did not', async () => {
  assert.equal(await resetRequest(online)(async () => true), 'opened');
  assert.equal(await resetRequest(online)(async () => false), 'failed');
});

test('without a connection the browser stays closed, and the next try starts over', async () => {
  let offline = true;
  const ask = resetRequest(async () => offline);
  assert.equal(await ask(async () => assert.fail('the browser opened')), 'offline');
  offline = false;
  assert.equal(await ask(async () => true), 'opened');
});

test('two quick taps open one browser, also while the first is still looking for a connection', async () => {
  let answer = (_: boolean) => {};
  let opened = 0;
  const ask = resetRequest(() => new Promise(resolve => { answer = resolve; }));
  const open = async () => { opened++; return true; };
  const first = ask(open);
  assert.equal(await ask(open), null);
  answer(false);
  assert.equal(await first, 'opened');
  assert.equal(opened, 1);
  const again = ask(open);
  answer(false);
  assert.equal(await again, 'opened');
  // Something that went wrong doesn't leave the button dead.
  const broken = ask(async () => { throw new Error(); });
  answer(false);
  await assert.rejects(broken);
  const last = ask(open);
  answer(false);
  assert.equal(await last, 'opened');
});

test('an address needs a name, a domain and no spaces', () => {
  for (const address of ['a@example.com', 'a+b@mail.example.com', 'ø@example.com']) assert.equal(validAddress(address), true, address);
  for (const address of ['', 'a', 'a@', '@example.com', 'a@example', 'a b@example.com', 'a@b@example.com']) assert.equal(validAddress(address), false, address);
});

test('the reset page never says that an account exists, or that a password was changed', () => {
  const page = readFileSync('src/ui/ResetPassword.tsx', 'utf8');
  const said = [...page.matchAll(/\bt\('([^']+)'/g)].map(([, text]) => text);
  assert.ok(said.length > 5);
  for (const text of said) assert.doesNotMatch(text, /no account|not found|exists|was changed|has been/i, text);
  // The way back from the browser is only listened to after this page opened it, and only leads to the form.
  assert.match(page, /if \(!opened \|\| !focused\) return;[\s\S]{0,120}addEventListener\('url', \(\{ url \}\) => \{\n\s+if \(url === scheme \+ ':\/\/password\/return'\) onDone\(\);/);
  assert.match(readFileSync('src/onboarding/FirstRun.tsx', 'utf8'), /onDone=\{\(\) => \{ if \(navigation\.isFocused\(\)\) navigation\.goBack\(\); \}\}/);
});
