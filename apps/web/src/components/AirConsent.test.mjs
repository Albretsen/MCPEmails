// node --test --import ./scripts/register-dom-tests.mjs src/components/AirConsent.test.mjs
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { flush, installDom, mount } from '../../scripts/test-dom.mjs';

const window = installDom();
const { createElement } = await import('react');
// The shared navigation stub always returns /dashboard. Model client route changes.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'next/navigation') {
      return { shortCircuit: true, url: 'data:text/javascript,export const usePathname=()=>window.location.pathname' };
    }
    if (specifier === './AirConsent.module.css') {
      return { shortCircuit: true, url: 'data:text/javascript,export default {}' };
    }
    return next(specifier, context);
  },
});
const { default: AirConsent } = await import('./AirConsent.tsx');
hooks.deregister();

function render(path, choice = 'ask', locale = 'en') {
  window.history.replaceState({}, '', path);
  return createElement(AirConsent, { choice, locale });
}

test('only marketing pages prompt, and previous choices remain editable on privacy', async () => {
  const { update, container, unmount } = await mount(render('/'));
  try {
    assert.equal(container.querySelectorAll('button:enabled').length, 2);
    for (const path of ['/admin', '/dashboard', '/login', '/signup', '/auth/error', '/onboarding', '/invite', '/lab', '/upload', '/billing']) {
      await update(render(path));
      assert.equal(container.childElementCount, 0, path);
    }
    await update(render('/nb/pricing', 'ask', 'nb'));
    assert.equal(container.querySelector('a').getAttribute('href'), '/nb/privacy#air-consent');
    for (const choice of ['accepted', 'declined']) {
      await update(render('/pricing', choice));
      assert.equal(container.childElementCount, 0);
      await update(render('/privacy', choice));
      assert.equal(container.querySelector('button:enabled').textContent, choice === 'accepted' ? 'Decline' : 'Accept');
    }
  } finally {
    await unmount();
  }
});

test('only a click saves a choice, and failed requests allow a retry', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 409 }));
  const { container, unmount } = await mount(render('/'));
  try {
    assert.equal(request.mock.callCount(), 0);
    for (const [index, value] of ['accept', 'decline'].entries()) {
      await flush(() => container.querySelectorAll('button')[index].click());
      const [url, options] = request.mock.calls[index].arguments;
      assert.equal(url, '/api/air-exposure?choice=' + value);
      assert.equal(options.method, 'POST');
      assert.ok(container.querySelector('[role=alert]')?.textContent);
      assert.equal(container.querySelectorAll('button:enabled').length, 2);
    }
  } finally {
    await unmount();
  }
});
