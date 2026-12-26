// The notice must come before Google's consent on every path into /auth/gmail.
// Run with: npm run test:gmail-data-use
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dataUseSeen, gmailDataUseHtml, noticeLocale } from './gmail-data-use.ts';

const at = 'https://mcpemails.com/auth/gmail';
const connect = JSON.parse(readFileSync(new URL('../../../messages/en/dashboardChrome.json', import.meta.url), 'utf8')).connect;
const copy = {
  title: connect.gmailOauthDataTitle, body: connect.gmailOauthDataBody,
  privacy: connect.gmailOauthDataPrivacy, proceed: connect.connectWithGoogle, cancel: connect.cancel,
};

test('a reconnect has not seen the notice; the page link and the dialog have', () => {
  assert.equal(dataUseSeen(new Request(`${at}?inbox=1`)), false);
  assert.equal(dataUseSeen(new Request(`${at}?inbox=1&data_use=seen`)), true);
});

test('shows the full notice and continues the same request', () => {
  const html = gmailDataUseHtml(`${at}?inbox=abc&view=task`, 'en', copy);
  assert.ok(html.includes(copy.title));
  assert.ok(html.includes(copy.body));
  assert.ok(html.includes('href="/privacy"'));
  assert.ok(html.includes('href="/auth/gmail?inbox=abc&amp;view=task&amp;data_use=seen"'));
  assert.ok(html.includes('href="/dashboard/inboxes?view=task"'));
});

test('a query cannot break out of the page', () => {
  const html = gmailDataUseHtml(`${at}?inbox="><script>x</script>`, 'en', copy);
  assert.ok(!html.includes('<script'));
});

test('picks the first language we have', () => {
  assert.equal(noticeLocale('no,en;q=0.8'), 'nb');
  assert.equal(noticeLocale('sv-SE, de-DE;q=0.9, en;q=0.8'), 'de');
  assert.equal(noticeLocale(null), 'en');
});

test('the route shows the notice before it builds the Google URL', () => {
  const route = readFileSync(new URL('../../../app/auth/gmail/route.ts', import.meta.url), 'utf8');
  const gate = route.indexOf('if (!dataUseSeen(request)) return gmailDataUseNotice(request);');
  assert.ok(gate > 0 && gate < route.indexOf('new URLSearchParams({'));
});
