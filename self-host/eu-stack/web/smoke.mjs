// Local synthetic credentials only. The operator password is read from disk
// inside this process and never passed to Chromium on its command line.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createHash, X509Certificate } from 'node:crypto';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright-core');
const state = process.argv[2];
if (!state) throw new Error('Pass the private state directory');
const origin = 'https://localhost:18443';
const front = new X509Certificate(readFileSync(state + '/certs/front/front.crt'));
assert.equal(front.checkHost('localhost'), 'localhost');
const pin = createHash('sha256').update(front.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-background-networking', '--ignore-certificate-errors-spki-list=' + pin],
});
let step = 'open isolated sign-in';
try {
  const context = await browser.newContext({ locale: 'en-US', serviceWorkers: 'block' });
  let external = 0;
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external++;
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const login = page.locator('#login-password');
  const logout = page.getByTitle('Sign out', { exact: true });
  await page.goto(origin + '/dashboard/inboxes');
  await login.waitFor();
  assert.equal(new URL(page.url()).pathname, '/login');
  step = 'password authentication';
  await page.locator('input[type=email]:visible').fill('eustaging@fixture.invalid');
  await login.fill(readFileSync(state + '/admin.password', 'utf8').trim());
  const response = page.waitForResponse(res => res.request().method() === 'POST' && res.url().startsWith(origin + '/auth/v1/token?'));
  await page.locator('button.auth-submit:visible').click();
  assert.equal((await response).status(), 200);
  step = 'authenticated dashboard';
  await logout.waitFor();
  assert.match(new URL(page.url()).pathname, /^\/dashboard/);
  step = 'server session after reload';
  await page.reload();
  await logout.waitFor();
  step = 'synthetic mailbox';
  await page.goto(origin + '/dashboard/inboxes');
  await page.getByText('probe@fixture.invalid', { exact: false }).first().waitFor();
  step = 'local sign-out';
  const revoked = page.waitForResponse(res => res.request().method() === 'POST' && res.url().startsWith(origin + '/auth/v1/logout'));
  await logout.click();
  assert.ok((await revoked).ok());
  await page.waitForURL(origin + '/');
  step = 'access denied after sign-out';
  await page.goto(origin + '/dashboard/inboxes');
  await login.waitFor();
  assert.equal(new URL(page.url()).pathname, '/login');
  step = 'no external browser requests';
  assert.equal(external, 0);
  console.log('Shared dashboard passed sign-in, reload, synthetic inbox, sign-out and isolation checks.');
} catch {
  // Don't let test-runner traces print passwords, cookies or HTML.
  console.error('Shared dashboard smoke failed at ' + step);
  process.exitCode = 1;
} finally {
  await browser.close();
}
