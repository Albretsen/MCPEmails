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
