import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schedulePostHog } from './posthog-idle.ts';
import { POSTHOG_CONFIG, posthogKey, syncPostHogIdentity } from './posthog.ts';

function fakePostHog(userState?: string) {
  const calls: string[] = [];
  return {
    calls,
    identify: (id?: string, props?: Record<string, unknown>) => {
      calls.push(`identify:${id}:${props?.email ?? ''}`);
    },
    reset: () => {
      calls.push('reset');
    },
    get_property: (name: string) => (name === '$user_state' ? userState : undefined),
  };
}

test('config: EU host, recording off, text masked', () => {
  assert.equal(POSTHOG_CONFIG.api_host, 'https://eu.i.posthog.com');
  assert.equal(POSTHOG_CONFIG.disable_session_recording, true);
  assert.equal(POSTHOG_CONFIG.autocapture, true);
  assert.equal(POSTHOG_CONFIG.capture_pageview, 'history_change');
  assert.equal(POSTHOG_CONFIG.mask_all_text, true);
  assert.equal(POSTHOG_CONFIG.persistence, 'memory');
  assert.equal(typeof POSTHOG_CONFIG.before_send, 'function');
  assert.deepEqual(POSTHOG_CONFIG.capture_exceptions, {
    capture_unhandled_errors: true,
    capture_unhandled_rejections: true,
    capture_console_errors: false,
  });
  assert.equal(POSTHOG_CONFIG.disable_external_dependency_loading, true);
  assert.equal(POSTHOG_CONFIG.advanced_disable_flags, true);
  assert.equal(POSTHOG_CONFIG.save_campaign_params, false);
  assert.equal(POSTHOG_CONFIG.save_referrer, false);
  assert.equal(POSTHOG_CONFIG.capture_performance, false);
  assert.equal(POSTHOG_CONFIG.capture_heatmaps, false);
  assert.equal(POSTHOG_CONFIG.disable_scroll_properties, true);
  assert.equal(POSTHOG_CONFIG.disable_surveys, true);
  assert.equal(POSTHOG_CONFIG.request_batching, true);
  assert.equal(POSTHOG_CONFIG.debug, false);
  assert.equal(POSTHOG_CONFIG.on_request_error?.({ statusCode: 503 }), undefined);
});

test('posthogKey: unset or blank means off', () => {
  assert.equal(posthogKey(undefined), null);
  assert.equal(posthogKey(''), null);
  assert.equal(posthogKey('  '), null);
  assert.equal(posthogKey(' phc_abc '), 'phc_abc');
});

test('sign-in identifies by user id only, never the email', () => {
  const ph = fakePostHog();
  syncPostHogIdentity(ph, 'SIGNED_IN', { id: 'u1', email: 'a@example.com' });
  assert.deepEqual(ph.calls, ['identify:u1:']);
});

test('page load with a session identifies', () => {
  const ph = fakePostHog();
  syncPostHogIdentity(ph, 'INITIAL_SESSION', { id: 'u1', email: 'a@example.com' });
  assert.deepEqual(ph.calls, ['identify:u1:']);
});

test('token refresh does nothing', () => {
  const ph = fakePostHog('identified');
  syncPostHogIdentity(ph, 'TOKEN_REFRESHED', { id: 'u1', email: 'a@example.com' });
  assert.deepEqual(ph.calls, []);
});

test('sign-out resets', () => {
  const ph = fakePostHog('identified');
  syncPostHogIdentity(ph, 'SIGNED_OUT', null);
  assert.deepEqual(ph.calls, ['reset']);
});

test('load without session resets only a browser that was identified', () => {
  const identified = fakePostHog('identified');
  syncPostHogIdentity(identified, 'INITIAL_SESSION', null);
  assert.deepEqual(identified.calls, ['reset']);

  const anonymous = fakePostHog('anonymous');
  syncPostHogIdentity(anonymous, 'INITIAL_SESSION', null);
  assert.deepEqual(anonymous.calls, []);
});

test('staging ignores configured analytics keys on server and client', t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  for (const name of ['APP_ENV', 'NEXT_PUBLIC_APP_ENV']) {
    process.env = { ...previous, [name]: 'staging' };
    assert.equal(posthogKey('phc_example'), null);
  }
});

test('redaction errors drop the event and SDK errors never escape the auth callback', () => {
  const fail = (): never => { throw new Error('blocked'); };
  const beforeSend = POSTHOG_CONFIG.before_send;
  assert.ok(typeof beforeSend === 'function');
  const event = new Proxy({}, { get: fail });
  assert.equal(beforeSend(event as Parameters<typeof beforeSend>[0]), null);
  const ph = { identify: fail, reset: fail, get_property: fail };
  syncPostHogIdentity(ph, 'SIGNED_IN', { id: 'u1' });
  syncPostHogIdentity(ph, 'SIGNED_OUT', null);
  syncPostHogIdentity(ph, 'INITIAL_SESSION', null);
});

function fakeWindow(readyState = 'complete', navigator = {}, fallback = false) {
  const pending = new Map<number, () => void>();
  let next = 1;
  const queue = (callback: () => void) => {
    pending.set(next, callback);
    return next++;
  };
  const cancel = (id: number) => pending.delete(id);
  const browser = {
    navigator, document: { readyState },
    addEventListener: (_: string, cb: () => void) => pending.set(0, cb),
    removeEventListener: () => cancel(0),
    requestIdleCallback: fallback ? undefined : queue,
    cancelIdleCallback: cancel,
    setTimeout: (cb: () => void, ms: number) => { assert.equal(ms, 1000); return queue(cb); },
    clearTimeout: cancel,
  } as unknown as Window;
  return {
    browser, pending,
    run(id: number) {
      const task = pending.get(id);
      assert.ok(task);
      cancel(id);
      task();
    },
  };
}

test('skip missing key, low-data and privacy-preferring browsers before scheduling', () => {
  for (const prefs of [null, { connection: { saveData: true } }, { globalPrivacyControl: true }, { doNotTrack: '1' }]) {
    const { browser, pending } = fakeWindow('loading', prefs ?? {});
    assert.equal(schedulePostHog(browser, prefs ? 'key' : null, async () => assert.fail()), undefined);
    assert.equal(pending.size, 0);
  }
});

for (const fallback of [false, true]) {
  test('loading, import and initialization are separated by ' + (fallback ? 'timers' : 'idle windows'), async () => {
    const { browser, pending, run } = fakeWindow('loading', {}, fallback);
    const calls: string[] = [];
    const cleanup = schedulePostHog(browser, 'key', async (key) => {
      calls.push('import ' + key);
      return () => {
        calls.push('initialize');
        return () => { calls.push('unsubscribe'); };
      };
    });
    assert.deepEqual([...pending.keys()], [0]);
    run(0);
    assert.deepEqual(calls, []);
    run(1);
    await Promise.resolve();
    assert.deepEqual(calls, ['import key']);
    run(2);
    cleanup?.();
    assert.deepEqual(calls, ['import key', 'initialize', 'unsubscribe']);
    assert.equal(pending.size, 0);
  });
}

test('unmount cancels load, idle and pending import work', async () => {
  for (const phase of ['load', 'idle', 'import', 'init']) {
    const { browser, pending, run } = fakeWindow('loading');
    let starts = 0;
    const cleanup = schedulePostHog(browser, 'key', async () => () => {
      starts++;
      return () => {};
    });
    if (phase !== 'load') run(0);
    if (phase === 'import' || phase === 'init') run(1);
    if (phase === 'init') await Promise.resolve();
    cleanup?.();
    await Promise.resolve();
    assert.equal(pending.size, 0);
    assert.equal(starts, 0);
  }
});

test('blocked import, init, teardown and browser scheduling fail silently', async () => {
  const fail = (): never => { throw new Error('blocked'); };
  for (const phase of ['scheduling', 'import', 'init', 'cleanup']) {
    const { browser, run } = fakeWindow();
    if (phase === 'scheduling') browser.requestIdleCallback = fail;
    const cleanup = schedulePostHog(browser, 'key', async () => {
      if (phase === 'import') fail();
      return phase === 'init' ? fail : () => fail;
    });
    if (phase !== 'scheduling') run(1);
    await Promise.resolve();
    if (phase === 'init' || phase === 'cleanup') run(2);
    cleanup?.();
  }
});
