import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

installDom();
const { KioskReminder } = await import('../../../app/admin/growth/kiosk/KioskReminder.tsx');

test('the live board stays mounted and each dismissal lasts one minute', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const view = await mount(createElement(KioskReminder, { message: 'Title\n\nBody' },
    createElement('main', null, 'Stats')));
  t.after(() => view.unmount());
  const board = document.querySelector('main');
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.equal(board.closest('[hidden]') !== null, true);
    assert.equal(document.querySelector('h1').textContent, 'Title');
    assert.equal(document.querySelector('p').textContent, 'Body');
    await flush(() => document.querySelector('button').click());
    await flush(() => { t.mock.timers.tick(59_999); });
    assert.equal(board.isConnected, true);
    assert.equal(board.closest('[hidden]') === null, true);
    await flush(() => { t.mock.timers.tick(1); });
    assert.equal(board.closest('[hidden]') !== null, true);
  }
});
