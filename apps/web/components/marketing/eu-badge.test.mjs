import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { routing } from '../../src/i18n/routing.ts';
import { trustPageCopy } from '../../app/[locale]/trust/content.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('every home page language has the EU badge label and a card that explains it', () => {
  for (const locale of routing.locales) {
    const label = JSON.parse(read(`../../messages/${locale}/home.json`)).hero.euBadge;
    assert.ok(label, locale);
    // The badge sits on one line on a 320px phone.
    assert.ok(label.length <= 34, `${locale}: ${label}`);
    assert.ok(trustPageCopy(locale).cards.some(({ id }) => id === 'region'), locale);
  }
});

test('both home page designs link the badge to that card', () => {
  assert.match(read('./Sections.jsx'), /className="eu-badge" href="\/trust#region"/);
  assert.match(read('../../app/lab/air/index.tsx'), /className=\{s\.eu\} href="\/trust#region"/);
});
