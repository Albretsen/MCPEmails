// ---------------------------------------------------------------------------
// The dashboard's shared read cache (data/dashboardData.jsx): a remounted
// panel shows its last copy at once and still refetches, `isFresh` waits for
// this visit's fetch, a failed refresh keeps the copy, workspaces never share
// rows, and idle prefetch fills pages not opened yet.
//
// Run with: npm run test:dashboard-data
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement, useState } from 'react';
import { installDom, mount, flush, waitFor } from '../../../scripts/test-dom.mjs';

installDom();

const { DashboardDataProvider, useDashboardData, usePrefetchDashboardData } = await import('./dashboardData.jsx');

/** fetch stub: per-path queue of responders; records every call. */
function stubFetch(t, handlers) {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    const h = handlers[u];
    if (!h) return { ok: false, status: 404, json: async () => ({}) };
    return h(calls.filter((c) => c === u).length);
  };
  t.after(() => { globalThis.fetch = previous; });
  return calls;
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const never = () => new Promise(() => {});

let lastSeen = null;
function Reader({ path, tier }) {
  const r = useDashboardData(path, { tier });
  lastSeen = r;
  if (r.isLoading) return createElement('p', { 'data-testid': 'state' }, 'loading');
  if (r.error) return createElement('p', { 'data-testid': 'state' }, `error ${r.error.status}`);
  return createElement('p', { 'data-testid': 'state' }, `data ${JSON.stringify(r.data)} fresh=${r.isFresh}`);
}

/** A tiny "router": shows the reader or another page, like the sidebar does. */
function Shell({ workspaceId = 'ws-1', path = '/api/thing', tier = 'settled', prefetch = [] }) {
  return createElement(DashboardDataProvider, { workspaceId }, createElement(Pages, { path, tier, prefetch }));
}
let goTo = null;
function Pages({ path, tier, prefetch }) {
  const [page, setPage] = useState('reader');
  goTo = setPage;
  usePrefetchDashboardData(prefetch);
  return page === 'reader' ? createElement(Reader, { path, tier }) : createElement('p', { 'data-testid': 'state' }, 'other page');
}
const text = (view) => view.container.querySelector('[data-testid="state"]').textContent;

test('first visit shows a placeholder, then data; coming back shows the copy at once and refetches', async (t) => {
  let second = false;
  const calls = stubFetch(t, { '/api/thing': (n) => (n === 1 ? ok({ v: 1 }) : (second = true, never())) });
  const view = await mount(createElement(Shell));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'), { message: 'first data' });
  assert.equal(text(view), 'data {"v":1} fresh=true');

  await flush(() => goTo('other'));
  // Outside the dedupe window so the return visit revalidates.
  await new Promise((r) => setTimeout(r, 2_100));
  await flush(() => goTo('reader'));
  assert.equal(text(view), 'data {"v":1} fresh=false', 'cached copy at once, not yet fresh');
  await waitFor(() => second, { message: 'refetch started' });
  assert.equal(calls.filter((c) => c === '/api/thing').length, 2);
});

test('a refresh that answers flips isFresh and swaps in new data', async (t) => {
  stubFetch(t, { '/api/thing': (n) => ok({ v: n }) });
  const view = await mount(createElement(Shell));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'));
  await flush(() => goTo('other'));
  await new Promise((r) => setTimeout(r, 2_100));
  await flush(() => goTo('reader'));
  await waitFor(() => text(view) === 'data {"v":2} fresh=true', { message: 'fresh v2' });
});

test('a failed refresh keeps the cached copy and shows no error', async (t) => {
  stubFetch(t, { '/api/thing': (n) => (n === 1 ? ok({ v: 1 }) : { ok: false, status: 500, json: async () => ({}) }) });
  const view = await mount(createElement(Shell));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'));
  await flush(() => goTo('other'));
  await new Promise((r) => setTimeout(r, 2_100));
  await flush(() => goTo('reader'));
  await flush();
  await new Promise((r) => setTimeout(r, 50));
  await flush();
  assert.match(text(view), /^data \{"v":1\}/);
  assert.equal(lastSeen.error, undefined);
});

test('with no copy, an error is reported (and a 4xx is not retried)', async (t) => {
  const calls = stubFetch(t, { '/api/thing': () => ({ ok: false, status: 403, json: async () => ({}) }) });
  const view = await mount(createElement(Shell));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('error'));
  assert.equal(text(view), 'error 403');
  await new Promise((r) => setTimeout(r, 2_300));
  assert.equal(calls.length, 1);
});

test('two workspaces never share a cached row', async (t) => {
  stubFetch(t, { '/api/thing': () => ok({ v: 'a' }) });
  const view = await mount(createElement(Shell, { workspaceId: 'ws-a' }));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'));
  globalThis.fetch = async () => new Promise(() => {});
  await view.update(createElement(Shell, { workspaceId: 'ws-b' }));
  assert.equal(text(view), 'loading', 'ws-b does not see ws-a data');
});

test('idle prefetch fills a page not opened yet, so its first visit is instant', async (t) => {
  stubFetch(t, { '/api/thing': () => ok({ v: 1 }), '/api/later': () => ok({ later: true }) });
  const view = await mount(createElement(Shell, { prefetch: ['/api/later'] }));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'));
  // No requestIdleCallback in jsdom: the fallback timer is 1.5 s.
  await new Promise((r) => setTimeout(r, 1_700));
  await flush();
  await view.update(createElement(Shell, { path: '/api/later', prefetch: ['/api/later'] }));
  assert.match(text(view), /^data \{"later":true\}/);
});

test('a live copy whose refresh fails reports the error (so the panel offers a retry); a settled one stays silent', async (t) => {
  stubFetch(t, { '/api/thing': (n) => (n === 1 ? ok({ v: 1 }) : { ok: false, status: 500, json: async () => ({}) }) });
  const view = await mount(createElement(Shell, { tier: 'live' }));
  t.after(() => view.unmount());
  await waitFor(() => text(view).startsWith('data'));
  await flush(() => goTo('other'));
  await new Promise((r) => setTimeout(r, 2_100));
  await flush(() => goTo('reader'));
  // The 500 is retried twice (2 s, then 4 s) before swr reports it.
  await waitFor(() => lastSeen.error !== undefined, { message: 'live error reported', timeout: 9_000 });
  assert.equal(lastSeen.data.v, 1, 'the copy is still there');
  assert.equal(lastSeen.isFresh, false, 'and still not fresh');
});

test('a tab hidden for a minute comes back with its copy not fresh, until the focus refresh lands', async (t) => {
  let hold = false;
  stubFetch(t, { '/api/thing': () => (hold ? never() : ok({ v: 1 })) });
  const view = await mount(createElement(Shell, { tier: 'live' }));
  t.after(() => view.unmount());
  await waitFor(() => lastSeen.isFresh === true, { message: 'fresh at first' });

  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  t.after(() => { Date.now = realNow; });
  const setVisibility = (state) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new window.Event('visibilitychange'));
  };
  t.after(() => { delete document.visibilityState; });
  hold = true;
  await flush(() => setVisibility('hidden'));
  offset = 61_000;
  await flush(() => setVisibility('visible'));
  assert.equal(lastSeen.isFresh, false, 'not fresh after a long absence');
  assert.equal(lastSeen.data.v, 1, 'the copy still shows');
});

test('idle prefetch never discards a request the page already started', async (t) => {
  let release;
  const calls = stubFetch(t, {
    '/api/thing': (n) => (n === 1 ? new Promise((r) => { release = () => r(ok({ from: 'page' })); }) : ok({ from: 'prefetch' })),
  });
  // The page itself reads /api/thing and also lists it for prefetch.
  const view = await mount(createElement(Shell, { prefetch: ['/api/thing'] }));
  t.after(() => view.unmount());
  await new Promise((r) => setTimeout(r, 1_700)); // past the prefetch timer
  await flush();
  assert.equal(calls.length, 1, 'no second request for a key already in flight');
  await flush(() => release());
  await waitFor(() => text(view).startsWith('data'));
  assert.match(text(view), /"from":"page"/);
});

const { StableBlock } = await import('./dashboardData.jsx');

test('StableBlock reserves the height the content last had while it loads again', async (t) => {
  window.localStorage.clear();
  const realRect = window.HTMLElement.prototype.getBoundingClientRect;
  window.HTMLElement.prototype.getBoundingClientRect = function rect() {
    return this.dataset?.stableBlock ? { height: 137, width: 300, top: 0, left: 0, bottom: 137, right: 300 } : realRect.call(this);
  };
  t.after(() => { window.HTMLElement.prototype.getBoundingClientRect = realRect; });
  const block = (loading) => createElement(DashboardDataProvider, { workspaceId: 'ws-h' },
    createElement(StableBlock, { id: 'list', loading, skeleton: createElement('i', { 'data-testid': 'sk' }) },
      createElement('p', { 'data-testid': 'content' }, 'rows')));

  const view = await mount(block(true));
  t.after(() => view.unmount());
  const first = view.container.querySelector('[data-stable-block="list"]');
  assert.equal(first.style.height, '', 'first load ever: the skeleton sets the height');
  await view.update(block(false));
  await flush();
  assert.equal(window.localStorage.getItem('mcpe.h.ws-h.list'), '137', 'the loaded height is remembered');

  await view.unmount();
  const again = await mount(block(true));
  t.after(() => again.unmount());
  const reserved = again.container.querySelector('[data-stable-block="list"]');
  assert.equal(reserved.style.height, '137px', 'the next load reserves exactly that height');
  assert.equal(reserved.style.overflow, 'hidden');
  assert.ok(again.container.querySelector('[data-testid="sk"]'));
});
