import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setupLink, setupSchemeLink } from '../../web/components/phone/continue-setup.mjs';
import { acceptsWebSetup, parseWebSetup, webSetupLinks, webSetupPage } from '../src/onboarding/webSetup.ts';
import { firstScreen } from '../src/onboarding/entry.ts';

const auth = { userId: 'one', status: 'signedIn', environment: 'staging', automatic: false };
const workspace = { user: { id: auth.userId }, workspaceId: 'here', noDelivery: false };
const digest = async (value: string) => createHash('sha256').update(value).digest('hex');
const url = async (platform: string, step: string, assistant?: string) => {
  const link = await setupLink(platform, { step, assistant, userId: auth.userId, workspaceId: workspace.workspaceId });
  assert.ok(link);
  return link;
};

for (const platform of ['ios', 'android']) {
  test(platform + ': a web link survives normal sign-in and can only show native setup pages once', async () => {
    for (const [step, client] of [['inbox'], ['assistant'], ['assistant', 'Claude'], ['assistant', 'ChatGPT'], ['assistant', 'Muse']]) {
      const links = webSetupLinks(platform);
      const https = await url(platform, step, client?.toLowerCase());
      const parsed = new URL(https);
      assert.equal(parsed.origin, 'https://mcp-emails-web-staging.vercel.app');
      assert.equal(parsed.search, '');
      assert.equal(parsed.pathname, '/continue-setup/' + step + (client ? '/' + client.toLowerCase() : ''));
      const fallback = setupSchemeLink(platform, https);
      assert.ok(fallback);
      assert.deepEqual(parseWebSetup(fallback, platform), parseWebSetup(https, platform));
      links.receive(https, true);
      const link = links.current()!;
      assert.ok(link);
      assert.equal(firstScreen('Welcome', 'existing'), 'SignIn');
      for (const status of ['restoring', 'signedOut', 'submitting', 'locked', 'unlocking']) {
        assert.ok(acceptsWebSetup({ ...auth, status }, false));
        assert.equal(await webSetupPage(link, { ...auth, status }, workspace, digest), undefined);
      }
      // A provider return belongs to the normal authentication mechanism.
      links.receive('mcpemails-dev://auth/callback?code=sample');
      assert.equal(links.current(), link);
      const page = await webSetupPage(link, auth, workspace, digest);
      assert.deepEqual(page, step === 'inbox'
        ? { name: 'Setup', params: { signedIn: true, step: 'mailbox', assistant: null, revisit: true } }
        : { name: 'Assistants', params: client ? { client } : undefined });
      assert.equal(link.take(), true);
      assert.equal(link.take(), false);
      assert.equal(links.current(), undefined);
    }
  });
}

test('wrong account or workspace gives no navigation, even with valid sign-in', async () => {
  const links = webSetupLinks('ios');
  links.receive(await url('ios', 'assistant', 'claude'));
  const link = links.current()!;
  assert.equal(await webSetupPage(link, auth, { ...workspace, workspaceId: 'there' }, digest), 'mismatch');
  assert.equal(await webSetupPage(link, { ...auth, userId: 'two' }, { ...workspace, user: { id: 'two' } }, digest), 'mismatch');
  assert.equal(await webSetupPage(link, auth, { ...workspace, user: { id: 'two' } }, digest), undefined);
  assert.equal(await webSetupPage(link, auth, { ...workspace, noDelivery: true }, digest), undefined);
  assert.equal(await webSetupPage(link, auth, { ...workspace, noDelivery: undefined }, digest), undefined);
});

test('a later warm request wins over cold delivery or a slow comparison, with no replay on logout or timeout', async () => {
  let now = 0;
  const links = webSetupLinks('ios', () => now);
  const inbox = await url('ios', 'inbox');
  links.receive(inbox);
  const first = links.current()!;
  links.receive(await url('ios', 'assistant', 'muse'));
  const second = links.current()!;
  links.receive(inbox, true);
  assert.equal(first.take(), false);
  assert.equal(links.current(), second);
  links.clear();
  assert.equal(second.take(), false);
  links.receive(inbox, true);
  assert.equal(links.current(), undefined);
  links.receive(inbox);
  now += 10 * 60_000;
  assert.equal(links.current()!.take(), false);
  assert.equal(links.current(), undefined);
});

test('strict scheme and shape reject credentials, extra fields and unsupported actions', async () => {
  const good = await url('ios', 'assistant', 'chatgpt');
  for (const bad of [
    null, good + '\n', good + '#fragment', good + '&token=sample', good + '&nonce=another',
    good.replace('nonce=', 'nonce=0'), good.slice(0, -1), good.replace('account=', 'account=%'),
    good.replace('https:', 'http:'), good.replace('https://', 'https://other@'),
    good.replace('.app/', '.app.example.org/'), good.replace('.app/', '.app:443/'),
    good.replace('#', '?'), good.replace('continue-setup/', 'setup/'),
    ...['../inbox', 'inbox/chatgpt', 'assistant/cursor', 'assistant/__proto__', 'assistant/%63hatgpt',
      'assistant/unknown', 'settings', 'approve', 'assistant/'].map(path => good.replace('assistant/chatgpt', path)),
  ]) assert.equal(parseWebSetup(bad, 'ios'), undefined);
  assert.equal(parseWebSetup(good, 'desktop'), undefined);
  const ios = setupSchemeLink('ios', good)!;
  const android = setupSchemeLink('android', good)!;
  assert.equal(parseWebSetup(ios, 'android'), undefined);
  assert.equal(parseWebSetup(android, 'ios'), undefined);
  assert.equal(parseWebSetup(ios.replace('com.mcpemails.staging:', 'mcpemails:'), 'ios'), undefined);
  assert.equal(parseWebSetup(android.replace('?', '#'), 'android'), undefined);
});

test('preview, automatic test sessions, production and logout are ineligible', () => {
  assert.equal(acceptsWebSetup(auth, true), false);
  assert.equal(acceptsWebSetup({ ...auth, automatic: true }, false), false);
  assert.equal(acceptsWebSetup({ ...auth, status: 'signingOut' }, false), false);
  for (const environment of ['fixture', 'unconfigured', 'production'])
    assert.equal(acceptsWebSetup({ ...auth, environment }, false), false);
});
