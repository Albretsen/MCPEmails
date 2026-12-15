// node --test --experimental-strip-types --import ./scripts/register-dom-tests.mjs components/dashboard/usage-chart-ui.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, mount, flush } from '../../scripts/test-dom.mjs';

installDom();
const { createElement } = await import('react');
const { NextIntlClientProvider } = await import('next-intl');
const { UsageInsights } = await import('./UsageInsights.jsx');
const { default: dashboard } = await import('../../messages/en/dashboard.json', { with: { type: 'json' } });

test('inspect a day, narrow the period and read exact numbers without filtering full-window breakdowns', async () => {
  const dailyCounts = Array.from({ length: 730 }, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10),
    count: i % 10,
  }));
  const view = await mount(createElement(NextIntlClientProvider, {
    locale: 'en', messages: { dashboard }, timeZone: 'UTC',
  }, createElement(UsageInsights, {
    dailyCounts, shownDays: 730, totalCalls: 3285,
    byTool: [{ tool: 'z', count: 3284 }, { tool: 'a', count: 1 }], byInbox: [],
  })));
  const find = selector => view.container.querySelector(selector);
  const click = selector => flush(() => find(selector).click());
  try {
    assert.ok(find('polyline'));
    await click('.calls-periods button');
    assert.equal(view.container.querySelectorAll('.calls-slot').length, 7);
    assert.equal(find('.calls-summary dd').textContent, '42');
    const plot = find('[role="slider"]');
    const key = key => flush(() => plot.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));
    await key('Home');
    assert.equal(find('time').dateTime, dailyCounts.at(-7).date);
    await key('ArrowRight');
    assert.equal(plot.getAttribute('aria-valuenow'), '2');
    await click('.calls-readout button:last-child');
    assert.equal(plot.getAttribute('aria-valuenow'), '3');
    plot.getBoundingClientRect = () => ({ left: 10, width: 700 });
    await flush(() => plot.dispatchEvent(new MouseEvent('pointermove', { clientX: 360, bubbles: true })));
    assert.equal(plot.getAttribute('aria-valuenow'), '4');
    await click('.calls-links button');
    assert.equal(view.container.querySelectorAll('tbody tr').length, 7);
    assert.equal(find('tbody td').textContent, '9');
    assert.match(find('.calls-breakdown').textContent, /3,285/);
    await click('.calls-breakdown button:last-child');
    assert.equal(find('code').textContent, 'a');
  } finally {
    await view.unmount();
  }
});
