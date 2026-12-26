// Run with: npm run test:reading-lang
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emailFormLeads } from './signin-order.mjs';

test('the email form leads in mainland China only', () => {
  assert.equal(emailFormLeads('CN'), true);
  for (const country of ['HK', 'MO', 'TW', 'SG', 'US', 'NO', 'cn', '', null, undefined]) {
    assert.equal(emailFormLeads(country), false, String(country));
  }
});

test('/signup and /login decide it from the country of the request', () => {
  for (const file of ['../../../app/signup/page.js', '../../../app/(auth)/login/page.js']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(src, /const emailFirst = emailFormLeads\(countryFromHeaders\(await headers\(\)\)\);/, file);
    assert.match(src, /emailFirst=\{emailFirst\}/, file);
  }
});
