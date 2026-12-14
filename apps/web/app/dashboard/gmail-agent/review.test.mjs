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
  assert.match(container.textContent, /account and email address/);
  assert.match(container.textContent, /read messages, drafts and labels and to create drafts/);
  assert.match(container.textContent, /cannot send mail/);
  assert.match(container.textContent, /Reconnect if you used an earlier version/);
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
  assert.deepEqual([...container.querySelectorAll('code')].map(c => c.textContent),
    ['in:inbox is:unread', 'subject:"' + GMAIL_AGENT_MARKER + '"']);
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

test('draft creation needs local approval and shows the same exact draft for Google approval', async t => {
  const { container, click, requests } = await dashboard(t, [
    challenge('create_draft'), { ok: true, code: 'created', count: 1 },
  ]);
  await click('Review draft');
  assert.equal(requests.length, 0);
  const details = () => [...container.querySelectorAll('dd')].map(dd => dd.textContent);
  const draft = ['No recipients', GMAIL_AGENT_SUBJECT, GMAIL_AGENT_BODY];
  assert.deepEqual(details(), draft);
  await click('Approve and save once');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers['x-gmail-agent-action'], 'create');
  assert.equal(requests[0].headers['x-gmail-agent-ticket'], undefined);
  assert.match(container.textContent, /Google Gmail · create_draft/);
  assert.deepEqual(details(), draft);
  await click('Only this time');
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], { ...requests[0], headers: {
    ...requests[0].headers, 'x-gmail-agent-ticket': challenge().ticket, 'x-gmail-agent-choice': 'ALLOW_ONCE',
  } });
  assert.match(container.textContent, /One draft saved/);
});

test('cancel, denial, mismatched or repeated draft forms always stop and require fresh review', async t => {
  const draft = challenge('create_draft');
  const { container, click, requests } = await dashboard(t, [
    draft, draft, { code: 'denied' }, challenge('list_drafts'), draft, draft,
    { code: 'rate_limited' }, { code: 'rate_limited' },
  ]);
  async function start() {
    await click('Review draft');
    await click('Approve and save once');
  }
  await start();
  await click('Cancel locally');
  assert.equal(requests.length, 1);
  await start();
  await click('Decline this check');
  assert.equal(requests[2].headers['x-gmail-agent-choice'], 'DENY_ONCE');
  assert.match(container.textContent, /Access denied/);
  await start();
  assert.match(container.textContent, /Approval denied/);
  await start();
  await click('Only this time');
  assert.equal(requests.length, 6);
  assert.match(container.textContent, /Approval denied/);
  assert.doesNotMatch(container.textContent, /Only this time|Approve and save once/);
  await start();
  assert.match(container.textContent, /six minutes/);
  await click('Check draft');
  assert.match(container.textContent, /one minute/);
});

function link(t, query) {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/dashboard/gmail-agent' + query);
  t.after(() => {
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/dashboard/gmail-agent');
  });
}

test('a task survives a same-tab consent return as a hint only, then clears on disconnect', async t => {
  link(t, '?task=create');
  const before = await dashboard(t, [], false);
  assert.match(before.container.textContent, /only highlights a button/);
  assert.match(before.container.textContent, /does not connect a full mailbox/);
  assert.match(before.container.textContent, /assistant can request a check and see its status/);
  assert.equal(before.requests.length, 0);
  assert.equal(window.location.search, '');
  assert.equal(window.sessionStorage.length, 1);
  const saved = JSON.parse(window.sessionStorage.getItem(window.sessionStorage.key(0)));
  assert.deepEqual(Object.keys(saved).sort(), ['expiresAt', 'task']);
  assert.equal(saved.task, 'create');
  assert.ok(saved.expiresAt <= Date.now() + 900_000);
  const after = await dashboard(t, [{ ok: true }]);
  assert.equal(after.container.querySelector('[aria-describedby="task-hint"]').textContent, 'Review draft');
  assert.doesNotMatch(after.container.textContent, /Approve and save once/);
  assert.equal(after.requests.length, 0);
  await after.click('End session');
  assert.equal(window.sessionStorage.length, 0);
  assert.equal(after.container.querySelector('aside'), null);
});

for (const [task, label] of [['threads', 'Check threads'], ['labels', 'Count labels'], ['search', 'Check draft']]) {
  test(task + ' link selects only the corresponding read button without calling Gmail', async t => {
    link(t, '?task=' + task);
    const { container, requests } = await dashboard(t, []);
    assert.equal(requests.length, 0);
    assert.deepEqual([...container.querySelectorAll('[aria-describedby="task-hint"]')].map(b => b.textContent), [label]);
  });
}

test('unknown, ambiguous and expired task hints do not select or run anything', async t => {
  link(t, '?task=__proto__');
  for (const query of ['?task=__proto__', '?task=create&task=labels', '?task=disconnect', '']) {
    window.history.replaceState(null, '', '/dashboard/gmail-agent' + query);
    window.sessionStorage.setItem('gmail-agent-task', JSON.stringify({ task: 'create', expiresAt: Date.now() - 1 }));
    const { container, requests } = await dashboard(t, []);
    assert.equal(container.querySelector('aside'), null);
    assert.equal(requests.length, 0);
    assert.equal(window.sessionStorage.length, 0);
  }
});

const requestId = '8df12876-f21d-4923-9c89-6ac063570127';
const receipt = 'opaque-receipt_123';
const count = { ok: true, code: 'labels', count: 12, receipt };

test('assistant request survives consent and Google approval before a separate count-only share decision', async t => {
  link(t, '?task=labels#request=' + requestId);
  const disconnected = await dashboard(t, [], false);
  assert.match(disconnected.container.textContent, /decide separately/);
  assert.equal(window.location.hash, '');
  assert.equal(window.location.search, '');
  const hint = JSON.parse(window.sessionStorage.getItem('gmail-agent-task'));
  assert.equal(hint.request, requestId);
  assert.ok(hint.expiresAt <= Date.now() + 600_000);
  assert.equal(disconnected.requests.length, 0);
  const { click, requests, container } = await dashboard(t, [challenge(), count, { ok: true, code: 'shared' }]);
  assert.equal(requests.length, 0);
  await click('Count labels');
  assert.equal(requests.length, 1);
  assert.equal(window.sessionStorage.length, 0);
  await click('Only this time');
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.headers['x-gmail-agent-action'], 'labels');
    assert.equal(request.headers['x-gmail-agent-request'], requestId);
    assert.equal(request.headers['x-gmail-agent-receipt'], undefined);
  }
  assert.equal(requests[1].headers['x-gmail-agent-choice'], 'ALLOW_ONCE');
  assert.deepEqual([...container.querySelectorAll('dd')].map(d => d.textContent), ['Count labels', '12', requestId]);
  assert.match(container.textContent, /collect the count once before expiry/);
  assert.match(container.textContent, /see the refusal without the count/);
  assert.ok(!container.innerHTML.includes(receipt));
  assert.equal(window.sessionStorage.length, 0);
  await click('Share count once');
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[2], {
    url: '/api/gmail-agent', method: 'POST', redirect: 'error', cache: 'no-store',
    headers: { 'x-gmail-agent-action': 'share', 'x-gmail-agent-confirm': 'approve-share',
      'x-gmail-agent-csrf': 'synthetic-csrf', 'x-gmail-agent-request': requestId, 'x-gmail-agent-receipt': receipt },
  });
  assert.match(container.textContent, /one collection/);
  assert.doesNotMatch(container.textContent, /Share count once/);
});

test('declining never sends a receipt and distinguishes a local refusal from confirmation', async t => {
  for (const ok of [true, false]) {
    link(t, '?task=search#request=' + requestId);
    const { click, requests, container } = await dashboard(t, [
      { ...count, code: 'searched', count: 0 }, ok ? { ok, code: 'declined' } : { code: 'unavailable' },
    ]);
    await click('Check draft');
    assert.equal(container.querySelectorAll('dd')[1].textContent, '0');
    await click('Decline sharing');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].body, undefined);
    assert.deepEqual(requests[1].headers, {
      'x-gmail-agent-action': 'decline', 'x-gmail-agent-confirm': 'approve-decline',
      'x-gmail-agent-request': requestId, 'x-gmail-agent-csrf': 'synthetic-csrf',
    });
    assert.match(container.textContent, ok ? /Sharing declined/ : /declined locally/);
    assert.doesNotMatch(container.textContent, /Share count once/);
  }
});

test('only the matching read may offer a receipt, never a write or a malformed request', async t => {
  for (const query of [
    '?task=create#request=' + requestId, '?task=labels#request=' + requestId.toUpperCase(),
    '?task=labels#request=' + requestId + '&request=' + requestId, '?task=labels&request=' + requestId,
    '?task=labels#request=free-text', '?task=labels#request=' + requestId.replace('-4923', '-1923'),
  ]) {
    link(t, query);
    const { container, requests } = await dashboard(t, []);
    assert.equal(container.querySelector('aside'), null);
    assert.equal(window.sessionStorage.length, 0);
    assert.equal(window.location.hash, '');
    assert.equal(requests.length, 0);
  }
  link(t, '?task=threads#request=' + requestId);
  const { container, click, requests } = await dashboard(t, [count]);
  await click('Count labels');
  assert.equal(requests[0].headers['x-gmail-agent-request'], undefined);
  assert.doesNotMatch(container.textContent, /Share count once/);
});

test('invalid receipts, expiry and disconnect stop sharing without any retries', async t => {
  for (const invalid of [undefined, 'bad receipt', 'x'.repeat(1025)]) {
    link(t, '?task=labels#request=' + requestId);
    const { container, click, requests } = await dashboard(t, [{ ...count, receipt: invalid }]);
    await click('Count labels');
    assert.doesNotMatch(container.textContent, /Share count once/);
    assert.equal(requests.length, 1);
  }
  link(t, '?task=threads#request=' + requestId);
  const ended = await dashboard(t, [{ ...count, code: 'threads' }, { ok: true }]);
  await ended.click('Check threads');
  await ended.click('End session');
  assert.doesNotMatch(ended.container.textContent, /Share count once/);
  assert.equal(ended.requests[1].headers['x-gmail-agent-request'], undefined);
  link(t, '?task=labels#request=' + requestId);
  const { container, click, requests } = await dashboard(t, [count]);
  await click('Count labels');
  const later = Date.now() + 121_000;
  t.mock.method(Date, 'now', () => later);
  await click('Share count once');
  assert.match(container.textContent, /Sharing expired/);
  assert.equal(requests.length, 1);
});

test('rejected permissions explain how to reconnect without automatically requesting a grant', async t => {
  link(t, '?error=consent');
  const { container, requests } = await dashboard(t, [], false);
  assert.match(container.textContent, /Reconnect with the test account and approve the listed permissions/);
  assert.equal(requests.length, 0);
});

test('owner-only unread check counts the first page without sharing or rendering mailbox fields', async t => {
  link(t, '?task=threads#request=' + requestId);
  const { container, click, requests } = await dashboard(t, [
    challenge('search_threads'), { ok: true, code: 'unread', count: 50, receipt, subject: 'private-subject' },
    { ok: true, code: 'unread', count: 0 },
  ]);
  assert.match(container.textContent, /first page of up to 50 threads/);
  assert.match(container.textContent, /no message text and leaves read status unchanged/);
  assert.match(container.textContent, /Google Model Armor screens the count/);
  assert.equal(requests.length, 0);
  await click('Check unread inbox');
  assert.equal(requests.length, 1);
  assert.match(container.textContent, /Google Gmail · search_threads/);
  await click('Only this time');
  assert.equal(requests.length, 2);
  assert.equal(requests[1].headers['x-gmail-agent-choice'], 'ALLOW_ONCE');
  for (const request of requests) {
    assert.equal(request.headers['x-gmail-agent-action'], 'unread');
    assert.equal(request.headers['x-gmail-agent-confirm'], 'approve-unread');
    assert.equal(request.headers['x-gmail-agent-csrf'], 'synthetic-csrf');
    assert.equal(request.headers['x-gmail-agent-request'], undefined);
    assert.equal(request.headers['x-gmail-agent-receipt'], undefined);
    assert.equal(request.body, undefined);
  }
  assert.match(container.textContent, /Unread inbox threads on the first page · 50/);
  assert.doesNotMatch(container.textContent, /Share count once|private-subject|opaque-receipt/);
  await click('Check unread inbox');
  assert.match(container.textContent, /Unread inbox threads on the first page · 0/);
});

test('unread links are ignored and malformed or mismatched counts stay hidden', async t => {
  for (const suffix of ['', '#request=' + requestId]) {
    link(t, '?task=unread' + suffix);
    const { container, click, requests } = await dashboard(t, [
      { ok: true, code: 'unread', count: 51 }, { ok: true, code: 'threads', count: 3 },
    ]);
    assert.equal(container.querySelector('aside'), null);
    assert.equal(window.sessionStorage.length, 0);
    assert.equal(requests.length, 0);
    for (let i = 0; i < 2; i++) {
      await click('Check unread inbox');
      assert.match(container.textContent, /incomplete result/);
      assert.doesNotMatch(container.textContent, /Unread inbox threads on the first page ·/);
    }
  }
});
