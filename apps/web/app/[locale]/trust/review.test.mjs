import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';
import { seedContactForm } from '../../../src/lib/support/help-center-data.mjs';
import { questionnaire, QUESTIONNAIRE_LOCALES } from './questionnaire.mjs';
import { trustPageCopy, TRUST_LOCALES } from './content.mjs';
import { reviewCopy, REVIEW_CONTACT } from './review.mjs';

test('the Trust center, questionnaire and location disclosure cover the same locales', () => {
  assert.deepEqual(TRUST_LOCALES.toSorted(), QUESTIONNAIRE_LOCALES.toSorted());
  for (const locale of TRUST_LOCALES) {
    const copy = reviewCopy(locale);
    const page = trustPageCopy(locale);
    assert.ok(page.meta.description.length <= 160);
    assert.ok(copy.sectors.every(([name, description]) => name && description));
    assert.ok(copy.docs.every(([label, href]) => label && href.startsWith('/')));
    assert.ok(copy.included && copy.ask && copy.preview);
    const region = page.cards.find(card => card.id === 'region');
    const locations = questionnaire(locale).sections[1];
    for (const i of [0, 1, 3]) assert.ok(region.body.includes(locations.items[i].a));
  }
});

test('the inquiry link opens the existing form with an explicit security review source', () => {
  const link = new URL(REVIEW_CONTACT, 'https://example.org');
  assert.equal(link.hash, '#contact');
  const seed = seedContactForm(Object.fromEntries(link.searchParams), {});
  assert.equal(seed.open, true);
  assert.equal(seed.meta.from, 'trust');
  assert.equal(seed.meta.code, 'security-review');
  assert.equal(seed.initialCategory, 'other');
});

test('search matches across topics and accents, handles no results and clears when switching topics', async t => {
  const win = installDom();
  const { default: Answers } = await import('./Answers.jsx');
  const copy = reviewCopy('fr');
  const { sections } = questionnaire('fr');
  const view = await mount(createElement(Answers, { ...copy, sections, signingPath: '/fr/dpa/sign' }));
  assert.ok(view.container.querySelector('a[href="/fr/dpa/sign"]'));
  assert.ok(view.container.querySelector('a[href="mailto:privacy@mcpemails.com"]'));
  t.after(() => view.unmount());
  const input = view.container.querySelector('input');
  const type = value => flush(() => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  await type('sante');
  assert.match(view.container.querySelector('details[open]').textContent, /santé/i);
  await type('ISO 27001');
  assert.equal(view.container.querySelectorAll('details[open]').length, 1);
  await type('zzzzzzzz');
  assert.equal(view.container.querySelector('.review-matches').textContent, copy.empty);
  await flush(() => view.container.querySelectorAll('button')[2].click());
  assert.equal(input.value, '');
  assert.equal(view.container.querySelector('[data-active="true"] h3').textContent, sections[2].title);
});
