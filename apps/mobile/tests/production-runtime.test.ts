import assert from 'node:assert/strict';
import test from 'node:test';

// This test file runs in its own Node process. Import after setting the Expo
// release inputs so the same module initializers run as in the signed app.
const project = 'swvaxorwumispmjaaszb';
const url = 'https://' + project + '.supabase.co';
const key = 'sb_publishable_test';
const config = { project, url, key };
Object.assign(process.env, {
  EXPO_PUBLIC_MOBILE_PROFILE: 'production-release', EXPO_PUBLIC_AUTH_ENV: 'production',
  EXPO_PUBLIC_SUPABASE_URL: url, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
  EXPO_PUBLIC_TEST_SIGN_IN: 'disabled',
});
delete process.env.EXPO_PUBLIC_STAGING_PROJECT_REF;
delete process.env.EXPO_PUBLIC_PAIRED_FIXTURE;
delete process.env.EXPO_PUBLIC_MOBILE_ATTENTION;
const { production, isHosted } = await import('../src/auth/deployment.ts');
const { callbackCode, oauthUrl, stagingAuth, assertPinnedProject } = await import('../src/auth/staging.ts');
const { deployed } = await import('../src/auth/accountTransport.ts');
const { CHATGPT_DIRECTORY_LISTING_URL } = await import('../../web/src/lib/connect/chatgpt.mjs');
const { stagingServer, chatGPT } = await import('../src/onboarding/assistantLinks.ts');
const { desktopInstructions } = await import('../src/onboarding/instructions.ts');
const { consentCallback } = await import('../src/onboarding/consentFlow.ts');

test('production release rejects staged identities, projects and callbacks', async () => {
  assert.equal(production, true);
  assert.equal(isHosted('production'), true);
  assert.equal(isHosted('staging'), false);
  assert.equal(stagingServer, 'https://mcpemails.com/api/mcp');
  assert.equal(chatGPT.href, CHATGPT_DIRECTORY_LISTING_URL);
  assert.doesNotMatch(desktopInstructions('ChatGPT'), /staging|custom plugin/i);
  assert.equal(consentCallback, 'mcpemails://consent/complete');
  const oauth = new URL(oauthUrl(config, 'github', 'challenge'));
  assert.equal(oauth.origin, url);
  assert.equal(oauth.searchParams.get('redirect_to'), 'mcpemails://auth/callback');
  assert.throws(() => callbackCode('mcpemails-dev://auth/callback?code=' + 'a'.repeat(16)));
  await assert.rejects(assertPinnedProject('eustaging', async () => ''));
  const other = 'a'.repeat(20);
  for (const bad of [
    { ...config, project: other, url: 'https://' + other + '.supabase.co' },
    { ...config, url: 'https://staging.mcpemails.com' },
    { ...config, key: 'sb_secret_test' },
  ]) assert.throws(() => oauthUrl(bad, 'github', 'challenge'));
});

test('production probes settings before attaching a bearer and admits only a matching account', async () => {
  const settings = 'https://mcpemails.com/api/mobile/settings';
  const access = 'header.' + Buffer.from(JSON.stringify({
    sub: 'account', role: 'authenticated', session_id: 'current',
  })).toString('base64url') + '.sig';
  const response = (status: number, id = 'account') => Object.defineProperty(
    Response.json({ user: { id } }, { status, headers: { 'x-mcpemails-mobile': 'settings-v1' } }), 'url', { value: settings });
  assert.equal(await deployed(async input => {
    assert.equal(input, settings);
    return response(401);
  }), true);
  for (const id of ['account', 'other']) {
    const calls: (string | null)[] = [];
    const api = stagingAuth(config, async (target, init) => {
      assert.equal(init.redirect, 'error');
      if (target === url + '/auth/v1/token?grant_type=password') return Response.json({
        user: { id: 'account', email: 'test@example.com' }, access_token: access,
        expires_in: 3600, refresh_token: 'refresh',
      });
      if (target === url + '/auth/v1/logout?scope=local') return new Response(null, { status: 204 });
      assert.equal(target, settings);
      calls.push(new Headers(init.headers).get('Authorization'));
      return response(calls.length === 1 ? 401 : 200, id);
    });
    const result = api.authenticate(false, 'test@example.com', 'test');
    if (id === 'account') assert.equal((await result).id, id);
    else await assert.rejects(result);
    assert.deepEqual(calls, [null, 'Bearer ' + access]);
  }
});
