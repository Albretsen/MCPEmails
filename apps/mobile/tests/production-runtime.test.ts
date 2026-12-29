import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';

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
// Metro walks even unused exports. The web page loads its translations
// with a computed import that the native bundle cannot resolve.
const webCopy = new URL('../../web/src/lib/connect/chatgpt.mjs', import.meta.url).href;
const setupImports = new Set<string>();
const hook = registerHooks({ resolve(specifier, context, next) {
  const result = next(specifier, context);
  setupImports.add(result.url);
  return result;
} });
const { stagingServer, chatGPT } = await import('../src/onboarding/assistantLinks.ts');
const { desktopInstructions } = await import('../src/onboarding/instructions.ts');
hook.deregister();
const { CHATGPT_DIRECTORY_LISTING_URL } = await import('../../web/src/lib/connect/chatgpt.mjs');
const { consentCallback } = await import('../src/onboarding/consentFlow.ts');

test('native setup links exclude the web-only ChatGPT locale loader', () => {
  assert.equal(setupImports.has(webCopy), false);
});

test('a production build ignores all preview links even with a development caller', async () => {
  const { previewTarget } = await import('../src/onboarding/entry.ts');
  for (const path of ['drafts', 'drafts/drafts', 'welcome', 'attention/walkthrough']) {
    assert.equal(previewTarget('mcpemails-dev://preview/' + path, true), null);
  }
});

test('a production build never accepts a staging setup continuation', async () => {
  const { acceptsWebSetup, parseWebSetup } = await import('../src/onboarding/webSetup.ts');
  assert.equal(acceptsWebSetup({ environment: 'staging', status: 'signedIn', automatic: false }, false), false);
  const path = '://setup/inbox?nonce=' + '0'.repeat(32) + '&account=' + 'a'.repeat(64);
  assert.equal(parseWebSetup('mcpemails-dev' + path, 'android'), undefined);
  assert.equal(parseWebSetup('com.mcpemails.staging' + path, 'ios'), undefined);
  const https = 'https://mcp-emails-web-staging.vercel.app/continue-setup/inbox#' + path.split('?')[1];
  for (const platform of ['ios', 'android']) assert.equal(parseWebSetup(https, platform), undefined);
});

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

test('release dashboard links stay outside the app, privacy and signup avoid dashboard navigation', async () => {
  const { openPasswordRecovery, openSetupPage, openSignupPage } = await import('../src/onboarding/services.ts');
  const opened: string[][] = [];
  const open = async (url: string, kind: string) => { opened.push([url, kind]); };
  const account = {
    environment: 'production', userId: 'account', status: 'signedIn',
    async request<T>(_path: string, options: { body: unknown }) {
      const { target } = options.body as { target: string };
      assert.deepEqual(options.body, { target, workspaceId: 'workspace' });
      return { user: { id: 'account' }, workspaceId: 'workspace', paired: false,
        context: target + '.1900000000000.' + 'r'.repeat(22) + '.' + 'h'.repeat(43) } as T;
    },
  };
  for (const target of ['attention', 'security', 'mailbox', 'keys', 'members', 'automations', 'gmail', 'outlook', 'icloud', 'imap'] as const) {
    assert.ok(await openSetupPage(account, target, open, { workspaceId: 'workspace', external: false }));
    const [url, kind] = opened.pop()!;
    assert.equal(kind, 'external');
    assert.ok(url.startsWith('https://mcpemails.com/api/mobile/handoff?context=' + target + '.'));
  }
  assert.ok(await openSetupPage(account, 'privacy', open));
  assert.ok(await openSignupPage({ ...account, status: 'signedOut', userId: null }, open));
  assert.ok(await openPasswordRecovery({ ...account, status: 'signedOut', userId: null }, 'test@example.com', open));
  assert.deepEqual(opened, [
    ['https://mcpemails.com/privacy?view=reader', 'browser'],
    ['https://mcpemails.com/signup?redirect=%2Fonboarding%2Fmobile%2Freturn', 'browser'],
    ['https://mcpemails.com/forgot-password?from=mobile#email=test%40example.com', 'external'],
  ]);
});
