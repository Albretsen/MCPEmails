import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

installDom();
const { KioskReminder } = await import('../../../app/admin/growth/kiosk/KioskReminder.tsx');

test('the board stays mounted and each one-minute reveal keeps changed numbers still', async (t) => {
  const style = document.createElement('style');
  style.textContent = readFileSync(new URL('../../../styles/admin-kiosk.css', import.meta.url), 'utf8');
  document.head.append(style);
  t.after(() => style.remove());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const view = await mount(createElement(KioskReminder, { message: 'Title\n\nBody' },
    createElement('main', { className: 'kiosk-flash is-flash-good' }, 'Stats')));
  t.after(() => view.unmount());
  const board = document.querySelector('main');
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.equal(board.closest('[hidden]') !== null, true);
    assert.equal(document.querySelector('h1').textContent, 'Title');
    assert.equal(document.querySelector('p').textContent, 'Body');
    await flush(() => document.querySelector('button').click());
    await flush(() => { t.mock.timers.tick(59_999); });
    assert.equal(board.isConnected, true);
    assert.equal(window.getComputedStyle(board).animation, 'none');
    assert.equal(board.closest('[hidden]') === null, true);
    await flush(() => { t.mock.timers.tick(1); });
    assert.equal(board.closest('[hidden]') !== null, true);
  }
});
