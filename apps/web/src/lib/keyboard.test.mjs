// ---------------------------------------------------------------------------
// Enter and Escape while a Chinese (or Japanese, Korean) input method is
// composing belong to the input method: Enter picks the word, Escape drops it.
//
// Run with: node --test --experimental-strip-types
//   --import ./scripts/register-dom-tests.mjs src/lib/keyboard.test.mjs
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, mount } from '../../scripts/test-dom.mjs';
import { isComposing, isKey } from './keyboard.mjs';

const window = installDom();

test('a key pressed while composing is not Enter or Escape', () => {
  assert.equal(isKey({ key: 'Enter' }, 'Enter'), true);
  assert.equal(isKey({ key: 'Escape' }, 'Enter'), false);
  assert.equal(isKey({ key: 'Enter', isComposing: true }, 'Enter'), false);
  // React's event does not carry isComposing itself.
  assert.equal(isKey({ key: 'Enter', nativeEvent: { isComposing: true } }, 'Enter'), false);
  // Safari ends the composition first and says 229 on the key that ended it.
  assert.equal(isKey({ key: 'Enter', keyCode: 229 }, 'Enter'), false);
  assert.equal(isComposing({ key: 'Enter', keyCode: 13, nativeEvent: { isComposing: false } }), false);
});

test('Escape closes a dialog, but not while composing', async (t) => {
  const { useEscapeKey } = await import('../../components/dashboard/useEscapeKey.js');
  let closed = 0;
  function Dialog() {
    useEscapeKey(() => { closed += 1; });
    return null;
  }
  const view = await mount(createElement(Dialog));
  t.after(() => view.unmount());
  const press = (init) => document.body.dispatchEvent(
    new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init }),
  );
  press({ isComposing: true });
  press({ keyCode: 229 });
  assert.equal(closed, 0);
  press({});
  assert.equal(closed, 1);
});

test('every Enter and Escape handler goes through isKey or isComposing', () => {
  // Enter on a provider card, which is not a text field.
  const NO_TEXT = ['components/dashboard/ConnectModal.jsx'];
  const web = new URL('../../', import.meta.url);
  const raw = /\bkey\s*[!=]==?\s*['"](?:Enter|Escape)['"]|case ['"](?:Enter|Escape)['"]/;
  const unguarded = [];
  for (const folder of ['app', 'components', 'src']) {
    for (const file of readdirSync(new URL(`${folder}/`, web), { recursive: true })) {
      const path = `${folder}/${file}`;
      if (!/\.(jsx?|tsx?|mjs)$/.test(path) || path.includes('.test.') || path === 'src/lib/keyboard.mjs') continue;
      let source = readFileSync(new URL(path, web), 'utf8');
      if (NO_TEXT.includes(path)) source = source.replace("case 'Enter':", '');
      if (raw.test(source) && !source.includes('isComposing(')) unguarded.push(path);
    }
  }
  assert.deepEqual(unguarded, []);
});
