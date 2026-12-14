import { test } from 'node:test';
import assert from 'node:assert/strict';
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
  assert.equal(POSTHOG_CONFIG.disable_external_dependency_loading, true);
});

test('posthogKey: unset or blank means off', () => {
  assert.equal(posthogKey(undefined), null);
  assert.equal(posthogKey(''), null);
  assert.equal(posthogKey('  '), null);
  assert.equal(posthogKey(' phc_abc '), 'phc_abc');
});

test('sign-in identifies by user id with email', () => {
  const ph = fakePostHog();
  syncPostHogIdentity(ph, 'SIGNED_IN', { id: 'u1', email: 'a@example.com' });
  assert.deepEqual(ph.calls, ['identify:u1:a@example.com']);
});

test('page load with a session identifies', () => {
  const ph = fakePostHog();
  syncPostHogIdentity(ph, 'INITIAL_SESSION', { id: 'u1', email: 'a@example.com' });
  assert.deepEqual(ph.calls, ['identify:u1:a@example.com']);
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
