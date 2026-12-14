// Operator-only Playwright context. The local DNS override applies only to
// this process. Both the server root and the client leaf are private to this stack.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { isIPv4 } from 'node:net';
import dns from 'node:dns';
import assert from 'node:assert/strict';

const [, , base, mode] = process.argv;
const ip = readFileSync(base + '/server.ip', 'utf8').trim();
assert.ok(isIPv4(ip));
const name = 'eu-staging.mcpemails.com';
const origin = 'https://' + name;
const password = readFileSync(0, 'utf8').trim();
assert.ok(/^[a-f0-9]{48}$/.test(password));
const smoke = mode === 'smoke';
// Playwright's client certificate proxy resolves the origin in Node.
const lookup = dns.lookup;
dns.lookup = function (hostname, ...args) {
  return lookup.call(this, hostname === name ? ip : hostname, ...args);
};
const resolve = dns.promises.lookup;
dns.promises.lookup = (hostname, options) => {
  if (hostname !== name) return resolve(hostname, options);
  if (options?.family === 6) return Promise.resolve([]);
  return resolve(ip, options);
};
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({
  headless: smoke,
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--disable-background-networking'],
});
let stage = 'create private context';
try {
  const context = await browser.newContext({
    locale: 'en-US', serviceWorkers: 'block',
    clientCertificates: [{ origin, certPath: base + '/mtls/operator.crt', keyPath: base + '/mtls/operator.key' }],
  });
  let external = 0;
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    external++;
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  const failures = [];
  page.on('response', res => {
    if (res.status() >= 500) failures.push(res.status());
  });
  stage = 'protected route';
  await page.goto(origin + '/dashboard/inboxes');
  await page.locator('#login-password').waitFor();
  assert.equal(new URL(page.url()).pathname, '/login');
  stage = 'password authentication';
  await page.locator('input[type=email]:visible').fill('eustaging@fixture.invalid');
  await page.locator('#login-password').fill(password);
  await page.locator('button.auth-submit:visible').click();
  stage = 'synthetic mailbox';
  await page.getByText('probe@fixture.invalid', { exact: false }).first().waitFor();
  if (!smoke) {
    console.log('Synthetic dashboard open. Close the browser window when finished.');
    await page.waitForEvent('close', { timeout: 0 });
  } else {
    stage = 'authenticated reload';
    await page.reload();
    await page.getByText('probe@fixture.invalid', { exact: false }).first().waitFor();
    stage = 'logout';
    const revoked = page.waitForResponse(res => res.request().method() === 'POST' && res.url().startsWith(origin + '/auth/v1/logout'));
    await page.getByTitle('Sign out', { exact: true }).click();
    assert.ok((await revoked).ok());
    await page.waitForURL(url => ['/login', '/'].includes(url.pathname));
    await page.goto(origin + '/dashboard/inboxes');
    await page.locator('#login-password').waitFor();
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(external, 0);
    assert.deepEqual(failures, []);
    console.log('Operator sign-in, seeded inbox, reload, sign-out and isolation passed.');
  }
} catch {
  console.error('Operator browser failed at ' + stage);
  process.exitCode = 1;
} finally {
  await browser.close();
}
