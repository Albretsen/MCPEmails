import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

const window = installDom();
const { default: ReaderIndex } = await import('../../../app/[locale]/trust/ReaderIndex.jsx');

test('mobile legal sections remain reachable and the index clears the selected text', async t => {
  const view = await mount(h(ReaderIndex, { label: 'Innhold' },
    h('a', { href: '#privacy' }, h('span', {}, 'Personvern'))));
  t.after(() => view.unmount());
  const menu = view.container.querySelector('details');
  const summary = menu.querySelector('summary');
  assert.equal(summary.textContent, 'Innhold');
  assert.equal(menu.closest('nav').getAttribute('aria-label'), 'Innhold');
  await flush(() => summary.click());
  assert.equal(menu.open, true);
  await flush(() => menu.querySelector('span').click());
  assert.equal(menu.open, false);
  await flush(() => summary.click());
  await flush(() => menu.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Escape' })));
  assert.equal(menu.open, false);
  assert.equal(window.document.activeElement, summary);
});
