import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { setImmediate as flush } from 'node:timers/promises';
import { dashboard, navScript } from './page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('sidebar navigation survives login, SPA navigation and remounts without duplicates', async t => {
  const dom = new JSDOM('<main></main>', {runScripts:'outside-only'});
  const { document } = dom.window;
  t.after(() => dom.window.close());
  dom.window.eval(navScript());
  assert.equal(document.querySelector('a'), null);
  for (const label of ['Inboxes', 'Postkasser']) {
    document.body.innerHTML = '<aside class="sidebar"><nav class="nav"><a href="/dashboard/inboxes">' + label + '</a></nav></aside>';
    await flush();
    document.querySelector('nav').append(document.createElement('span'));
    await flush();
    const links = document.querySelectorAll('.sidebar a[href="/dashboard/providers"]');
    assert.equal(links.length, 1);
    assert.equal(links[0].textContent, 'Provider access');
  }
});

test('shows configured providers safely, refreshes, confirms disconnect and clears stale data', async t => {
  const calls = [];
  const gmail = {provider:'gmail', email:'<img src=invalid>', status:'connected', verifiedAt:'2026-12-15T10:00:00Z'};
  const outlook = {provider:'outlook', email:'ms@example.test', status:'reconnect', verifiedAt:null};
  let authorized = true;
  const dom = new JSDOM(dashboard(), {
    url:'https://eu-staging.mcpemails.com/dashboard/providers', runScripts:'dangerously',
    beforeParse(win) {
      win.fetch = async (url, options) => {
        calls.push({url, options});
        if (!authorized) return new Response(null, {status:401});
        if (url.endsWith('/disconnect')) outlook.status = 'disconnected';
        if (url.endsWith('/refresh')) gmail.status = 'error';
        return Response.json([gmail, outlook]);
      };
      win.confirm = () => false;
    },
  });
  t.after(() => dom.window.close());
  const { document } = dom.window;
  await flush();
  assert.equal(document.querySelectorAll('article').length, 2);
  assert.equal(document.querySelector('.address').textContent, gmail.email);
  assert.equal(document.querySelector('img'), null);
  assert.match(document.querySelector('code').textContent, /connect outlook$/);
  document.querySelector('button.refresh').click();
  await flush();
  assert.equal(calls[1].url, '/api/eu/gmail/refresh');
  assert.equal(calls[1].options.headers['X-EU-Action'], '1');
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(document.querySelector('.badge').textContent, 'Check failed');
  document.querySelector('article:last-child button.disconnect').click();
  assert.equal(calls.length, 3);
  dom.window.confirm = () => true;
  document.querySelector('article:last-child button.disconnect').click();
  await flush();
  assert.equal(calls[3].url, '/api/eu/outlook/disconnect');
  assert.equal(document.querySelector('article:last-child .badge').textContent, 'Disconnected');
  assert.equal(document.querySelector('article:last-child button'), null);
  authorized = false;
  document.querySelector('#reload').click();
  await flush();
  assert.equal(document.querySelector('article'), null);
  assert.match(document.querySelector('#notice').textContent, /session has expired/);
});
