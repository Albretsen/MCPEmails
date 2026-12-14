import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom, mount, flush } from '../../../scripts/test-dom.mjs';

installDom();
const { createElement } = await import('react');
const { default: Review } = await import('./Review.tsx');
const { GMAIL_AGENT_MARKER, GMAIL_AGENT_SUBJECT, GMAIL_AGENT_BODY } = await import('@/lib/gmail-agent/constants');

async function dashboard(t, replies, connected = true) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options });
    if (options.method === 'POST') return Response.json(replies.shift());
    return Response.json({ email: 'owner@example.invalid', csrf: connected ? 'synthetic-csrf' : undefined });
  });
  const { container, unmount } = await mount(createElement(Review));
  t.after(unmount);
  assert.equal(requests.length, 1);
  assert.equal(requests.shift().url, '/api/gmail-agent');
  const click = (name) => flush(() => {
    const button = [...container.querySelectorAll('button')].find(b => b.textContent === name);
    assert.ok(button && !button.disabled, name);
    button.click();
  });
  return { container, requests, click };
}

test('before consent explains Google screening and exposes only an explicit connect form', async t => {
  const { container } = await dashboard(t, [], false);
  assert.match(container.textContent, /Google Model Armor/);
  assert.match(container.textContent, /threads.*labels.*draft/);
  assert.equal(container.querySelectorAll('button').length, 1);
  const form = container.querySelector('form');
  assert.equal(form.method, 'post');
  assert.equal(form.getAttribute('action'), '/auth/gmail-agent');
  assert.equal(form.elements.namedItem('confirm').value, 'gmail-agent-check');
});

test('each count needs its own confirmed POST and never renders returned mailbox fields', async t => {
  const { container, click, requests } = await dashboard(t, [
    { ok: true, code: 'threads', count: 0, ids: ['hidden-thread'] },
    { ok: true, code: 'labels', count: 7, names: ['hidden-label'] },
  ]);
  assert.equal(container.querySelector('code').textContent, 'subject:"' + GMAIL_AGENT_MARKER + '"');
  await click('Check threads');
  assert.match(container.textContent, /Matching threads · 0/);
  assert.doesNotMatch(container.textContent, /hidden-thread/);
  await click('Count labels');
  assert.match(container.textContent, /System and custom labels · 7/);
  assert.doesNotMatch(container.textContent, /hidden-label/);
  assert.equal(requests.length, 2);
  for (const action of ['threads', 'labels']) {
    const request = requests.shift();
    assert.equal(request.url, '/api/gmail-agent');
    assert.equal(request.method, 'POST');
    assert.equal(request.body, undefined);
    assert.equal(request.redirect, 'error');
    assert.deepEqual(request.headers, {
      'x-gmail-agent-action': action,
      'x-gmail-agent-confirm': 'approve-' + action,
      'x-gmail-agent-csrf': 'synthetic-csrf',
    });
  }
});

test('malformed counts stay hidden, denial makes no request and expiry removes controls', async t => {
  const { container, click, requests } = await dashboard(t, [
    { ok: true, code: 'labels', count: 'hidden-label' }, { code: 'expired' },
  ]);
  await click('Count labels');
  assert.match(container.textContent, /incomplete/);
  assert.doesNotMatch(container.textContent, /hidden-label/);
  await click('Review draft');
  assert.doesNotMatch(container.textContent, /Check threads|Count labels/);
  assert.deepEqual([...container.querySelectorAll('dd')].map(dd => dd.textContent),
    ['No recipients', GMAIL_AGENT_SUBJECT, GMAIL_AGENT_BODY]);
  await click('Deny');
  assert.equal(requests.length, 1);
  await click('Check threads');
  assert.match(container.textContent, /session expired/);
  assert.doesNotMatch(container.textContent, /Check threads|Count labels|Review draft/);
});

function challenge(tool = 'list_labels') {
  return {
    ok: false, code: 'input_required', ticket: 'sample-ticket_123',
    form: {
      tool, title: 'Review <b>Google</b> request',
      message: '**Synthetic** question?\n<img src="https://example.invalid"> [Open](https://example.invalid)',
      choices: [
        { value: 'DENY_ONCE', label: 'Decline this check' },
        { value: 'ALLOW_ONCE', label: 'Only this time' },
        { value: 'ALLOW_TOOL_ALWAYS', label: 'Always allow this tool' },
      ],
    },
  };
}

test('a Google challenge pauses the original action and renders inert text with exact choices', async t => {
  const { container, click, requests } = await dashboard(t, [
    challenge(), { ok: true, code: 'labels', count: 8 },
  ]);
  await click('Count labels');
  assert.equal(requests.length, 1);
  const panel = container.querySelector('section');
  assert.match(panel.textContent, /Google Gmail · list_labels/);
  assert.equal(panel.querySelector('h2').textContent, challenge().form.title);
  assert.match(panel.textContent, /Synthetic question\?\n<img/);
  assert.ok([...panel.querySelectorAll('strong')].some(s => s.textContent === 'Synthetic'));
  assert.equal(panel.querySelector('a, img, b, input'), null);
  assert.doesNotMatch(container.innerHTML, /sample-ticket/);
  const buttons = [...panel.querySelectorAll('button')];
  assert.deepEqual(buttons.map(b => b.textContent), [...challenge().form.choices.map(c => c.label), 'Cancel locally']);
  assert.equal(buttons[2].disabled, true);
  await flush(() => buttons[2].click());
  assert.equal(requests.length, 1);
  await click('Only this time');
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { ...requests[0], headers: {
    ...requests[0].headers, 'x-gmail-agent-ticket': challenge().ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE',
  } });
  assert.match(container.textContent, /System and custom labels · 8/);
  assert.doesNotMatch(container.textContent, /Only this time/);
});

test('cancel stays local, denial is explicit, and disconnect drops a pending challenge', async t => {
  const { container, click, requests } = await dashboard(t, [
    challenge('search_threads'), challenge('list_drafts'), { code: 'denied' }, challenge(), { ok: true },
  ]);
  await click('Check threads');
  await click('Cancel locally');
  assert.equal(requests.length, 1);
  await click('Check draft');
  await click('Decline this check');
  assert.equal(requests[2].headers['x-gmail-agent-action'], 'search');
  assert.equal(requests[2].headers['x-gmail-agent-choice'], 'DENY_ONCE');
  assert.match(container.textContent, /Access denied/);
  await click('Count labels');
  await click('End session');
  assert.equal(requests.length, 5);
  assert.equal(requests.at(-1).headers['x-gmail-agent-ticket'], undefined);
  assert.doesNotMatch(container.textContent, /Only this time|Count labels/);
});

test('incorrect tool, invalid ticket, repeated and stale challenges never cause automatic retries', async t => {
  const { container, click, requests } = await dashboard(t, [
    challenge('create_draft'), { ...challenge(), ticket: 'invalid ticket' }, challenge(), challenge(), challenge(),
  ]);
  for (let i = 0; i < 2; i++) {
    await click('Count labels');
    assert.match(container.textContent, /Approval denied/);
  }
  await click('Count labels');
  await click('Only this time');
  assert.match(container.textContent, /Approval denied/);
  await click('Count labels');
  const later = Date.now() + 111_000;
  t.mock.method(Date, 'now', () => later);
  await click('Only this time');
  assert.match(container.textContent, /Approval denied/);
  assert.equal(requests.length, 5);
});
