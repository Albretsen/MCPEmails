// The routines on the Workflows page (components/dashboard/workflow-routines-copy.mjs).
// Run: npm run test:screen-language-ui
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WORKFLOW_ROUTINES, WORKFLOW_ROUTINE_COPY as COPY, workflowRoutineCopy } from './workflow-routines-copy.mjs';
import { APP_LOCALES } from '../../src/i18n/reading-lang.mjs';

const IDS = WORKFLOW_ROUTINES.map(({ id }) => id);

test('every language has every routine, translated', () => {
  assert.deepEqual(Object.keys(COPY).sort(), [...APP_LOCALES].sort());
  for (const locale of APP_LOCALES) {
    assert.deepEqual(Object.keys(COPY[locale]), IDS, locale);
    for (const id of IDS) {
      const { title, prompt } = COPY[locale][id];
      assert.ok(title.trim() && prompt.trim(), `${locale}.${id}`);
      if (locale !== 'en') assert.notEqual(prompt, COPY.en[id].prompt, `${locale}.${id} is translated`);
    }
  }
});

test('no em dashes, angle brackets or curly quotes; what the user fills in keeps its brackets', () => {
  const blanks = (text) => (text.match(/\[[^[\]]+\]/g) ?? []).length;
  for (const [locale, routines] of Object.entries(COPY)) {
    for (const [id, { title, prompt }] of Object.entries(routines)) {
      const where = `${locale}.${id}`;
      assert.doesNotMatch(title + prompt, /[—<>‘’“”]/, where);
      assert.equal(blanks(prompt), blanks(COPY.en[id].prompt), where);
      assert.equal(blanks(title), 0, where);
    }
  }
});

test('the access each routine needs has a label, and a language we do not have reads English', () => {
  const { access } = JSON.parse(readFileSync(new URL('../../messages/en/dashboard.json', import.meta.url), 'utf8')).workflows;
  assert.deepEqual([...new Set(WORKFLOW_ROUTINES.map((routine) => routine.access))].sort(), Object.keys(access).sort());
  assert.equal(workflowRoutineCopy('sv'), COPY.en);
});
