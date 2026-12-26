// ---------------------------------------------------------------------------
// Company mailboxes polish (MCPE-13/15).
//
// Run with: npm run test:company-mail-ui
//
//   - textareaRows sizes the AI instructions and company signature fields to
//     their content, inside a minimum and a maximum;
//   - the Security > Team changes row for mail_settings_changed names what
//     changed (AI instructions, company signature, or both) from its details,
//     and an old row without details renders an empty target;
//   - every shipped locale has the new keys, without '<' or an em dash.
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { textareaRows } from './CompanyMailSection.jsx';
import { eventTargetLabel } from './AuditTeamChanges.jsx';

const LOCALES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'nb', 'pt', 'zh'];

function messages(locale) {
  return JSON.parse(readFileSync(new URL(`../../messages/${locale}/dashboard.json`, import.meta.url), 'utf8'));
}

/** A tiny t() over the English dashboard namespace. */
function translator(locale = 'en') {
  const root = messages(locale);
  const t = (key) => key.split('.').reduce((node, part) => node?.[part], root) ?? key;
  t.has = (key) => typeof key.split('.').reduce((node, part) => node?.[part], root) === 'string';
  return t;
}

test('textareaRows: minimum when empty, one spare line past the content, capped at the maximum', () => {
  assert.equal(textareaRows('', { min: 6, max: 14 }), 6);
  assert.equal(textareaRows(null, { min: 6, max: 14 }), 6);
  assert.equal(textareaRows('one line', { min: 6, max: 14 }), 6);
  const template = ['{name}', '{title}', '{phone}', '{email}', 'Example AS', 'Street 1', '0150 Oslo'].join('\n');
  assert.equal(textareaRows(template, { min: 6, max: 14 }), 8);
  assert.equal(textareaRows('x\n'.repeat(40), { min: 6, max: 14 }), 14);
});

test('Team changes: mail_settings_changed names the field that changed, never its text', () => {
  const t = translator('en');
  const row = (details) => ({ kind: 'mail_settings_changed', target: null, details });
  assert.equal(eventTargetLabel(row({ instructions: 'set' }), t), 'AI instructions');
  assert.equal(eventTargetLabel(row({ signature: 'cleared' }), t), 'Company signature');
  assert.equal(eventTargetLabel(row({ instructions: 'cleared', signature: 'set' }), t), 'AI instructions and company signature');
});

test('Team changes: an old mail_settings_changed row without details still renders', () => {
  const t = translator('en');
  assert.equal(eventTargetLabel({ kind: 'mail_settings_changed', target: null, details: {} }, t), '');
  assert.equal(eventTargetLabel({ kind: 'mail_settings_changed', target: null }, t), '');
});

test('every locale has the mail settings labels and a subtitle that names them', () => {
  for (const locale of LOCALES) {
    const events = messages(locale).security.events;
    for (const key of ['instructions', 'signature', 'both']) {
      const value = events.mailSettings?.[key];
      assert.equal(typeof value, 'string', `${locale} mailSettings.${key}`);
      assert.ok(value.length > 0, `${locale} mailSettings.${key} empty`);
      assert.ok(!value.includes('<') && !value.includes('—'), `${locale} mailSettings.${key}`);
    }
    assert.ok(!events.sub.includes('<') && !events.sub.includes('—'), `${locale} sub`);
  }
  assert.match(messages('en').security.events.sub, /company mailbox settings/);
});
