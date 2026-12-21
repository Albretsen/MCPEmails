import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';
import { invoiceFilter } from '../../src/lib/invoices/bookkeeping.ts';
import { defaults } from '../../src/lib/invoices/policy.ts';
import { invoiceCopy } from './invoice-copy.mjs';
import { pathSegmentToSection, sectionToPath } from './routes.js';

installDom();
const { NextIntlClientProvider } = await import('next-intl');
const { default: InvoicesPanel } = await import('./InvoicesPanel.jsx');
const c = invoiceCopy('en');
const box = { id: 'box', email: 'orders@example.org' };
const email = { type: 'email', value: 'accounting@example.org' };
const stamp = '2026-10-02T00:00:00Z';
const item = {
  id: 'doc', inboxId: box.id, sender: 'billing@example.org', hasFile: true, filename: 'test.pdf',
  receivedAt: stamp, updatedAt: stamp, status: 'review', reason: 'company_mismatch',
  kind: 'invoice', amount: '7.00', currency: 'EUR', delivered: [],
};
const scanned = { lastScan: stamp, items: [item] };

async function render(t, overrides = {}, userRole = 'owner', delays = {}) {
  const previous = globalThis.fetch;
  const posted = [];
  const reads = [];
  const fileRequests = [];
  const data = {
    plan: 'business', used: 1, limit: 500, historyDays: 730, canManage: true, canConfigure: true,
    cloud: ['google_drive', 'onedrive'], inboxes: [box], settings: structuredClone(defaults),
    verifiedEmails: [], recognizedDomains: ['ebilag.com'], lastScan: null, busy: false,
    items: [], nextCursor: null, ...overrides,
  };
  globalThis.fetch = async (url, options) => {
    assert.match(url, /^\/api\/invoices\?workspaceId=workspace/);
    if (url.includes('&id=')) fileRequests.push(url);
    if (url.includes('&id=') && delays.file) return delays.file;
    if (delays.initial) await delays.initial;
    if (url.includes('&id=')) return new Response('synthetic', { headers: { 'Content-Type': 'application/pdf' } });
    if (!options.body) {
      const search = options.headers?.['X-Invoice-Search'] || '';
      const month = new URL(url, 'https://example.org').searchParams.get('month') ?? '';
      reads.push({ url, search, month });
      if (url.includes('&cursor=')) {
        data.nextCursor = null;
        return Response.json({ ...data, items: [{ ...item, id: 'second' }], missing: [] });
      }
      return Response.json({ ...data, items: data.items?.filter(invoiceFilter(search, month)) });
    }
    const command = JSON.parse(options.body);
    posted.push(command);
    switch (command.action) {
      case 'scan': Object.assign(data, scanned); break;
      case 'verify': data.verifiedEmails.push(command.email); break;
      case 'save': data.settings = command.settings; break;
      case 'pause': data.settings.enabled = false; break;
      case 'zip': return new Response('archive');
      case 'send': data.items = [{ ...item, status: 'sent' }]; break;
      case 'skip': data.items = [{ ...item, status: 'skipped' }]; break;
    }
    return Response.json({ ok: true });
  };
  const panel = dashboardLocale => createElement(NextIntlClientProvider, { locale: 'en', timeZone: 'UTC', messages: {} },
    createElement(InvoicesPanel, { air: delays.air, invoiceSetup: delays.invoiceSetup, currentUserId: delays.userId, plan: data.plan, workspaceId: 'workspace', userRole, dashboardInboxes: delays.boxes ?? data.inboxes.map(i => ({ id: i.id, address: i.email, status: 'active' })),
      dashboardLocale, onConnect: () => posted.push('connect') }));
  const view = await mount(panel());
  t.after(async () => { await view.unmount(); globalThis.fetch = previous; });
  const q = selector => view.container.querySelector(selector);
  const button = label => [...view.container.querySelectorAll('button')].find(b => b.textContent.trim() === label);
  const click = target => flush(() => {
    const element = typeof target === 'string' ? button(target) : target;
    assert.ok(element && !element.disabled, 'missing or disabled control ' + target);
    element.click();
  });
  const fill = (selector, value) => flush(() => {
    const el = q(selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
    el.dispatchEvent(new window.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  if (!delays.initial) await waitFor(() => q('.invoices') && !q('.invoices[aria-busy="true"]'));
  return { q, posted, reads, fileRequests, button, click, fill, chooseLocale: locale => view.update(panel(locale)) };
}

test('invoice dashboard deep link, labels and copy parity', () => {
  assert.equal(pathSegmentToSection('invoices'), 'invoices');
  assert.equal(sectionToPath('invoices'), '/dashboard/invoices');
  for (const locale of ['nb', 'es', 'fr', 'de']) {
    assert.deepEqual(Object.keys(invoiceCopy(locale)), Object.keys(c));
    assert.notEqual(invoiceCopy(locale).title, c.title);
  }
});

test('connect without a mailbox, but never as a viewer', async t => {
  const empty = await render(t, { inboxes: [] });
  await empty.click(c.connect);
  assert.deepEqual(empty.posted, ['connect']);
  const viewer = await render(t, {}, 'viewer');
  assert.equal(viewer.q('.invoices').textContent, c.admin);
});

test('free preview scans only chosen inboxes and has no send, setup or ZIP action', async t => {
  const { posted, button, click, q, fill } = await render(t, {
    plan: 'free', historyDays: 30, inboxes: [box, { ...box, id: 'another' }],
  });
  assert.equal(button(c.scan).disabled, true);
  await click(q('.inv-options input'));
  await fill('input[type="text"]', 'Example');
  await click(c.scan);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].action, 'scan');
  assert.equal(posted[0].company, 'Example');
  assert.deepEqual(posted[0].inboxIds, [box.id]);
  assert.equal((Date.parse(posted[0].to) - Date.parse(posted[0].from)) / 86400000, 29);
  assert.ok(q('.inv-paywall a'));
  await click(q('.inv-row button'));
  assert.ok(q('a.inv-file[href^="blob:"]'));
  for (const name of [c.send, c.setup, c.zip]) assert.equal(!!button(name), false);
});

test('automatic delivery requires confirmation of the exact regional address', async t => {
  const { click, q, fill, posted } = await render(t, scanned);
  await click(c.setup);
  await fill('dialog input[type=text]', 'Example');
  await fill('dialog select', 'automatic');
  await click(c.email);
  await fill('.inv-target select', 'NO');
  assert.ok(['Fiken', 'Tripletex'].includes(q('.inv-target label:nth-child(2) select option:nth-child(2)').textContent));
  await fill('.inv-target label:nth-child(2) select', 'tripletex');
  await fill('.inv-target input[type=email]', 'office@ebilag.com');
  await click(q('.inv-target input[type=checkbox]'));
  await fill('.inv-target input[type=email]', 'new@ebilag.com');
  assert.equal(q('.inv-target input[type=checkbox]').checked, false);
  await click(q('.inv-target input[type=checkbox]'));
  await click('Google Drive');
  await click('OneDrive');
  await click(c.enable);
  assert.deepEqual(posted[0].confirmedEmails, ['new@ebilag.com']);
  assert.deepEqual(posted[0].settings.destinations.map(d => d.type), ['email', 'google_drive', 'onedrive']);
  assert.equal(posted[0].settings.mode, 'automatic');
  await click(c.pause);
  assert.equal(posted[1].action, 'pause');
});

test('personal plan, address OTP, and manually confirmed delivery with settings snapshot', async t => {
  const { click, fill, q, posted, button } = await render(t, { ...scanned, plan: 'personal' });
  await click(c.setup);
  await click(c.email);
  assert.equal(!!button('Google Drive'), false);
  await fill('.inv-target input[type=email]', email.value);
  await click(c.sendCode);
  await fill('.inv-code', '123456');
  await click(c.verify);
  assert.ok(q('.inv-ok'));
  await click(c.enable);
  await click(q('.inv-row input'));
  await click(c.send);
  assert.equal(posted.length, 3);
  assert.match(q('dialog').textContent, /accounting@example.org/);
  await click(c.send + ' · 1');
  assert.deepEqual(posted[3], { action: 'send', ids: ['doc'], destinations: [email] });
  assert.equal(q('.inv-row .badge').textContent, c.sent);
});

test('ZIP and skip are bound to the selected rows, activity follows their status', async t => {
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', () => {});
  const { click, q, posted } = await render(t, {
    ...scanned, nextCursor: 'cursor',
    items: [
      item,
      { ...item, id: 'ignored', reason: 'excluded', status: 'skipped' },
      { ...item, id: 'receipt', reason: 'disabled_kind', status: 'skipped' },
    ],
  });
  await click(c.more);
  assert.equal(q('.inv-list').querySelectorAll('.inv-row').length, 4);
  await click(q('.inv-toolbar input'));
  const originalTimeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => originalTimeout(fn, ms === 30000 ? 1 : ms, ...args));
  await click(c.zip);
  assert.deepEqual(posted[0], { action: 'zip', ids: ['doc', 'second'] });
  await click(c.skip);
  assert.deepEqual(posted[1], { action: 'skip', ids: ['doc', 'second'] });
  await click(c.activity);
  assert.equal(q('.inv-row .badge').textContent, c.skipped);
  await click(c.attention);
  assert.equal(q('.inv-empty').textContent, c.clear);
});

test('a second admin cannot configure or send to another person’s storage', async t => {
  const { button, click, q } = await render(t, { ...scanned, canConfigure: false, settings: {
    ...defaults, inboxIds: [box.id], destinations: [{ type: 'google_drive', value: 'Archive' }],
  } });
  await click(q('.inv-row input'));
  for (const name of [c.setup, c.scan, c.settings, c.send]) assert.equal(!!button(name), false);
  assert.ok(button(c.zip));
});

test('skipped receipts explain how to rescan and cannot bypass review via send', async t => {
  const { q, click, button } = await render(t, {
    ...scanned, items: [{ ...item, status: 'skipped', reason: 'disabled_kind', kind: 'receipt' }],
    settings: { ...defaults, inboxIds: [box.id], destinations: [email] },
  });
  await click(q('.inv-list summary'));
  await click(q('.inv-row button'));
  assert.equal(q('dialog .inv-warning').textContent, c.includeHint);
  assert.equal(!!button(c.send), false);
  assert.equal(!!button(c.zip), false);
  assert.equal(!!q('.inv-toolbar'), false);
  assert.equal(!!q('.inv-file'), false);
});

test('previously scanned sources are preselected without suggesting collection is enabled', async t => {
  const { click, q, button } = await render(t, { ...scanned, configured: false,
    settings: { ...defaults, inboxIds: [box.id], company: 'Example' },
  });
  await click(c.setup);
  assert.equal(q('dialog input[type=text]').value, 'Example');
  assert.equal(q('dialog .inv-options input').checked, true);
  assert.ok(button(c.enable));
});

test('a slow invoice list keeps the localized title and a non-interactive list placeholder', async t => {
  const initial = Promise.withResolvers();
  const { q } = await render(t, scanned, 'owner', { initial: initial.promise });
  assert.equal(q('.invoices[aria-busy="true"] h1').textContent, c.title);
  assert.ok(q('.inv-placeholder'));
  assert.equal(q('button'), null);
  await flush(() => initial.resolve());
  await waitFor(() => q('.inv-row button'));
  assert.equal(q('.inv-placeholder'), null);
});

test('Air opens invoice tools before data and preserves the draft filter and tab', async t => {
  const initial = Promise.withResolvers();
  const { q, click, fill, button } = await render(t, scanned, 'owner', { initial: initial.promise, air: true });
  assert.ok(button(c.scan).disabled);
  await fill('input[type=search]', 'orders');
  await click(c.activity);
  await flush(() => initial.resolve());
  await waitFor(() => !q('.inv-placeholder'));
  assert.equal(q('input[type=search]').value, 'orders');
  assert.equal(button(c.activity).getAttribute('aria-pressed'), 'true');
});

test('Air shows the setup form before the first response when no collector exists', async t => {
  const initial = Promise.withResolvers();
  const { q } = await render(t, {}, 'owner', { air: true, userId: 'first-visit', invoiceSetup: true, initial: initial.promise });
  assert.equal(q('.inv-onboard .inv-options bdi').textContent, box.email);
  assert.ok(q('.inv-pair input').value);
  assert.ok(q('.inv-languages summary').textContent.includes('English'));
  assert.equal(q('.inv-list'), null);
  await flush(() => initial.resolve());
  await waitFor(() => q('.inv-onboard form'));
});

test('refresh previews visible active inboxes and rolling defaults until the server replaces them', async t => {
  const userId = 'returning-owner';
  await render(t, {}, 'owner', { userId });
  const initial = Promise.withResolvers();
  const boxes = [
    { id: 'old', address: 'old@example.org', status: 'active' },
    { id: 'paused', address: 'paused@example.org', status: 'active', parked: true },
    { id: 'broken', address: 'broken@example.org', status: 'error' },
  ];
  const { q, chooseLocale } = await render(t, { settings: { ...defaults, ocrLanguages: ['ja'] } },
    'owner', { userId, boxes, initial: initial.promise });
  await chooseLocale('nb');
  assert.equal(q('.inv-options').querySelectorAll('label').length, 1);
  assert.equal(q('.inv-options bdi').textContent, boxes[0].address);
  assert.ok(q('.inv-options input').checked && q('.inv-options input').disabled);
  assert.ok(q('.inv-onboard button').disabled);
  const names = new Intl.DisplayNames(['nb'], { type: 'language' });
  const language = () => q('.inv-languages summary .inv-sub').textContent;
  assert.ok(language().includes(names.of('nb')));
  const period = () => [...q('.inv-pair').querySelectorAll('input')].map(input => input.value);
  const dates = period();
  assert.equal(Date.parse(dates[1]) - Date.parse(dates[0]), 29 * 86400000);
  await flush(() => initial.resolve());
  await waitFor(() => q('.inv-onboard form'));
  assert.deepEqual(period(), dates);
  assert.equal(q('.inv-options bdi').textContent, box.email);
  assert.ok(language().includes(names.of('ja')));
  assert.equal(q('.inv-onboard button').disabled, false);
});

test('Air remembers only the setup layout for the same user and workspace', async t => {
  const userId = 'setup-owner';
  await render(t, {}, 'owner', { air: true, userId });
  const initial = Promise.withResolvers();
  const { q } = await render(t, {}, 'owner', { air: true, userId, initial: initial.promise });
  assert.equal(q('.inv-onboard h2').textContent, c.preview);
  assert.equal(q('.inv-onboard button').disabled, true);
  assert.ok(q('.inv-pair input[type=date]'));
  assert.equal(q('.inv-list'), null);
  await flush(() => initial.resolve());
  await waitFor(() => q('.inv-onboard form'));
  const next = Promise.withResolvers();
  const other = await render(t, scanned, 'owner', { air: true, userId: 'another-owner', initial: next.promise });
  assert.ok(other.q('.inv-filters + .inv-meta + .inv-list .inv-right'));
  assert.equal(other.q('.inv-onboard'), null);
  await flush(() => next.resolve());
  await waitFor(() => other.q('.inv-row button'));
});

test('Air reserves the connect card for an empty workspace', async t => {
  const initial = Promise.withResolvers();
  const { q } = await render(t, { inboxes: [] }, 'owner', { air: true, userId: 'empty', initial: initial.promise });
  assert.equal(q('.inv-onboard button').textContent, c.connect);
  assert.equal(q('.inv-options'), null);
  await flush(() => initial.resolve());
  await waitFor(() => !q('.inv-onboard button').disabled);
});

test('Air keeps a typed filter even on the first visit before any scan', async t => {
  const initial = Promise.withResolvers();
  const { q, fill } = await render(t, {}, 'owner', { initial: initial.promise, air: true });
  await fill('input[type=search]', 'invoice-203');
  await flush(() => initial.resolve());
  await waitFor(() => !q('.inv-placeholder'));
  assert.equal(q('input[type=search]').value, 'invoice-203');
});

test('attachment metadata is visible before the bytes arrive and keeps the same row on success or failure', async t => {
  for (const filename of ['sample.pdf', 'sample.png']) {
    const file = Promise.withResolvers();
    const { q, click } = await render(t, { ...scanned, items: [{ ...item, filename }] }, 'owner', { file: file.promise });
    await click(q('.inv-row button'));
    const row = q('.inv-file');
    assert.equal(row.querySelector('bdi').textContent, filename);
    assert.equal(row.hasAttribute('href'), false);
    assert.equal(row.getAttribute('aria-busy'), 'true');
    const preview = q('.inv-preview');
    assert.equal(!!preview, filename.endsWith('png'));
    await flush(() => file.resolve(preview ? new Response(null, { status: 404 }) :
      new Response('fixture', { headers: { 'content-type': 'application/pdf' } })));
    await waitFor(() => row.getAttribute('aria-busy') === 'false');
    assert.equal(q('.inv-file'), row);
    if (preview) {
      assert.equal(q('.inv-preview'), preview);
      assert.ok(row.querySelector('[role="alert"]'));
    } else assert.ok(row.href.startsWith('blob:'));
  }
});

test('search uses a private header, carries received month and supplier across pages and clears selection', async t => {
  const supplier = 'Kafé & Co';
  const { q, reads, fill, click } = await render(t, {
    ...scanned, items: [{ ...item, supplier }], nextCursor: 'first',
    missing: [{ supplier: 'monthly@example.org', month: '2026-09', expectedDay: 10 }],
  });
  await click(q('.inv-row input'));
  await fill('input[type=search]', supplier);
  await fill('input[type=month]', '2026-10');
  assert.equal(reads.length, 1);
  await click(c.search);
  assert.ok(q('.inv-row button').textContent.includes(supplier));
  assert.equal(q('.inv-row input').checked, false);
  assert.equal(q('.inv-missing'), null);
  await click(c.more);
  assert.match(reads.at(-1).url, /cursor=first/);
  for (const request of reads.slice(1)) {
    assert.equal(request.month, '2026-10');
    assert.equal(request.search, encodeURIComponent(supplier));
    assert.doesNotMatch(request.url, /Kaf|q=/);
  }
  await click(q('.inv-filters button[aria-label]'));
  assert.equal(reads.at(-1).search, '');
  assert.equal(reads.at(-1).month, '');
  assert.equal(q('input[type=search]').value, '');
  assert.ok(q('.inv-missing'));
});

test('month is UTC, no results are clear, and localized amounts and invoice numbers are searchable', async t => {
  const { q, fill, click } = await render(t, {
    ...scanned, items: [{ ...item, receivedAt: '2026-10-01T00:01:00+02:00', number: 'INV-019' }],
  });
  await fill('input[type=month]', '2026-10');
  await click(c.search);
  assert.equal(q('.inv-empty').textContent, c.noResults);
  await fill('input[type=month]', '2026-09');
  for (const value of ['7,00', 'inv019']) {
    await fill('input[type=search]', value);
    await click(c.search);
    assert.match(q('.inv-row button').textContent, /INV-019/);
  }
});

test('recurring gaps stay visible across paging, link to supplier history and stay hidden while scanning', async t => {
  const missing = [{ supplier: item.sender, month: '2026-02', expectedDay: 31 }];
  const { q, click, reads } = await render(t, { ...scanned, missing, nextCursor: 'first' });
  await click(c.more);
  assert.equal(q('.inv-missing time').dateTime, '2026-02-28');
  await click(c.supplierHistory);
  assert.equal(reads.at(-1).search, encodeURIComponent(item.sender));
  assert.equal(reads.at(-1).month, '');
  assert.equal(q('input[type=search]').value, item.sender);
  assert.equal(q('.inv-missing'), null);
  const busy = await render(t, { ...scanned, missing, busy: true });
  assert.equal(busy.q('.inv-missing'), null);
});

test('a generated email summary is never presented as an original, OCR and CSV are disclosed', async t => {
  const { q, click } = await render(t, { ...scanned, settings: { ...defaults, destinations: [email] }, items: [
    { ...item, reason: 'email_body', sourceType: 'email_body' },
    { ...item, id: 'photo', reason: 'ocr_review', sourceType: 'ocr' },
  ] });
  assert.ok(q('.inv-list').textContent.includes(c.ocrLabel));
  await click(q('.inv-row button'));
  assert.ok(q('.inv-file-action').textContent.includes(c.openSummary));
  assert.equal(q('.inv-file-action').textContent.includes(c.file), false);
  assert.ok(q('dialog').textContent.includes(c.email_body));
  assert.match(q('.modal-foot').textContent, /CSV/);
  await click(c.send);
  assert.ok(q('dialog').textContent.includes(c.bodyLabel));
});

test('OCR follows the selected dashboard locale during catalog loading until explicitly changed', async t => {
  const { q, click, posted, chooseLocale } = await render(t, { settings: { ...defaults, ocrLanguages: undefined } });
  assert.equal(q('.inv-languages').open, false);
  await chooseLocale('nb');
  await click(q('.inv-languages summary'));
  const languages = q('.inv-language-grid').querySelectorAll('input');
  assert.deepEqual([...languages].map(i => i.value), ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko']);
  assert.deepEqual([...languages].filter(i => i.checked).map(i => i.value), ['en', 'nb']);
  assert.equal(languages[0].disabled, true);
  await click(q('.inv-languages input[value=ja]'));
  await chooseLocale('es');
  await click(invoiceCopy('es').scan);
  assert.deepEqual(posted[0].ocrLanguages, ['nb', 'ja']);
});

test('OCR language defaults are localized even with English fallback copy, and English alone is valid', async t => {
  const { q, click, posted, chooseLocale } = await render(t, { settings: { ...defaults, ocrLanguages: [] } });
  await chooseLocale('ko');
  await click(c.scan);
  assert.deepEqual(posted[0].ocrLanguages, ['ko']);
  await click(c.setup);
  await click(q('.inv-languages summary'));
  await click(q('.inv-languages input[value=ko]'));
  await click(c.enable);
  assert.deepEqual(posted[1].settings.ocrLanguages, ['en']);
});

test('saved OCR choices populate both forms and a manual scan can override them without editing the schedule', async t => {
  const { q, click, posted, chooseLocale } = await render(t, {
    ...scanned, configured: true,
    settings: { ...defaults, enabled: true, inboxIds: [box.id], ocrLanguages: ['de', 'fr'] },
  });
  await chooseLocale('es');
  const es = invoiceCopy('es');
  await click(es.scan);
  await click(q('dialog .inv-languages summary'));
  assert.equal(q('.inv-languages input[value=es]').checked, false);
  await click(q('.inv-languages input[value=de]'));
  await click(q('dialog button[type=submit]'));
  assert.deepEqual(posted[0].ocrLanguages, ['fr']);
  await click(es.settings);
  await click(q('dialog .inv-languages summary'));
  assert.equal(q('.inv-languages input[value=de]').checked, true);
  await click(q('.inv-languages input[value=zh]'));
  await click(es.save);
  assert.deepEqual(posted[1].settings.ocrLanguages, ['fr', 'zh', 'de']);
});

test('excluded senders and disabled types cannot enter a file preview, selection or bulk delivery', async t => {
  const restricted = ['excluded', 'disabled_kind'].map(reason => ({
    ...item, id: reason, status: 'skipped', reason, sourceType: 'ocr',
  }));
  const { q, posted, fileRequests, click } = await render(t, {
    ...scanned, items: [...restricted, item], settings: { ...defaults, inboxIds: [box.id], destinations: [email] },
  });
  await click(q('.inv-list summary'));
  const rows = q('.inv-list').querySelectorAll('details .inv-row');
  for (const [index, doc] of restricted.entries()) {
    const row = rows[index];
    assert.equal(row.querySelector('input'), null);
    assert.ok(row.textContent.includes(c[doc.reason]));
    await click(row.querySelector('button'));
    assert.equal(!!q('dialog .inv-file'), false);
    assert.equal(!!q('dialog .modal-foot'), false);
    await click(q('dialog .modal-h button'));
  }
  assert.deepEqual(fileRequests, []);
  await click(q('.inv-toolbar input'));
  assert.equal(q('.inv-list > .inv-row input').checked, true);
  await click(c.send);
  await click(c.send + ' · 1');
  assert.deepEqual(posted, [{ action: 'send', ids: [item.id], destinations: [email] }]);
});

test('select-all on a mixed page picks only unique files, keeping notices and retries individual', async t => {
  const { q, click, button, posted } = await render(t, {
    ...scanned, settings: { ...defaults, destinations: [email] },
    items: [
      { ...item, id: 'copy', status: 'duplicate' },
      { ...item, id: 'link', hasFile: false, reason: 'portal' },
      { ...item, id: 'similar', reason: 'possible_duplicate' },
      { ...item, id: 'uncertain', status: 'failed' },
      { ...item, id: 'ignored', status: 'skipped' },
      { ...item, id: 'in-flight', status: 'sending' },
      item,
    ],
  });
  await click(q('.inv-toolbar input'));
  assert.ok(button(c.zip));
  assert.ok(button(c.send));
  const rows = q('.inv-list').querySelectorAll(':scope > .inv-row');
  assert.deepEqual([...rows].map(r => r.querySelector('input').checked), [false, false, true]);
  const groups = [...q('.inv-list').querySelectorAll('details')];
  assert.deepEqual(groups.map(group => group.querySelector('summary').textContent),
    [c.possibleDuplicates, c.fileNotices, c.duplicateFiles, c.skipped].map(label => label + ' · 1'));
  assert.ok(groups.every(group => !group.open && !group.querySelector('input')));
  await click(c.send);
  await click(c.cancel);
  await click(q('.inv-toolbar input'));
  await click(groups[1].querySelector('summary'));
  await click(groups[1].querySelector('button'));
  assert.ok(button(c.skip));
  await click(q('dialog .modal-h button'));
  await click(groups[3].querySelector('summary'));
  await click(groups[3].querySelector('button'));
  assert.ok(button(c.zip));
  assert.equal(!!button(c.send), false);
  assert.deepEqual(posted, []);
});

test('metadata-only pages support bulk skip without offering ZIP or delivery', async t => {
  const { q, click, button, posted } = await render(t, {
    ...scanned, items: ['a', 'b'].map(id => ({ ...item, id, hasFile: false, reason: 'portal' })),
  });
  assert.equal(q('.inv-list > .inv-toolbar'), null);
  assert.equal(q('.inv-list details').open, false);
  await click(q('.inv-list summary'));
  await click(q('.inv-toolbar input'));
  assert.equal(!!button(c.zip), false);
  assert.equal(!!button(c.send), false);
  await click(q('.inv-list summary'));
  await waitFor(() => !q('.inv-toolbar input').checked);
  await click(q('.inv-list summary'));
  await click(q('.inv-toolbar input'));
  await click(c.skip);
  assert.deepEqual(posted, [{ action: 'skip', ids: ['a', 'b'] }]);
});

test('scan progress reports messages checked without assuming a total and disappears when idle', async t => {
  const unknown = await render(t, { busy: true, progress: { scanned: 1234, total: null } });
  assert.ok(unknown.q('.inv-meta [role="status"]').textContent.includes(c.messagesChecked + ' · 1,234'));
  assert.equal(unknown.q('progress'), null);
  const known = await render(t, { busy: true, progress: { scanned: 0, total: 10 } });
  assert.equal(known.q('progress').value, 0);
  assert.equal(known.q('progress').max, 10);
  assert.ok(known.q('.inv-meta').textContent.includes('0 / 10'));
  const idle = await render(t, { ...scanned, progress: { scanned: 10, total: 10 } });
  assert.equal(idle.q('progress'), null);
  assert.equal(idle.q('.inv-meta').textContent.includes(c.messagesChecked), false);
});

test('review count and bulk selection omit notices and possible duplicates, which still open individually', async t => {
  const { q, click, fileRequests } = await render(t, { items: [
    { ...item, reason: 'company_missing' },
    { ...item, id: 'portal', reason: 'portal', hasFile: false },
    { ...item, id: 'similar', reason: 'possible_duplicate' },
    { ...item, id: 'retry', status: 'failed', reason: 'delivery_failed' },
    { ...item, id: 'excluded', reason: 'excluded' },
  ] });
  await click(c.attention + ' 2');
  assert.equal(q('.inv-list').querySelectorAll(':scope > .inv-row').length, 2);
  assert.ok(q('.inv-list > .inv-row').textContent.includes(c.company_missing));
  assert.notEqual(c.company_missing, c.company_mismatch);
  const groups = [...q('.inv-list').querySelectorAll('details')];
  assert.deepEqual(groups.map(group => group.querySelector('summary').textContent),
    [c.possibleDuplicates + ' · 1', c.fileNotices + ' · 1']);
  assert.ok(groups.every(group => !group.open && !group.querySelector('input')));
  await click(q('.inv-toolbar input'));
  assert.ok(q('.inv-toolbar').textContent.includes('1 / 25'));
  await click(groups[1].querySelector('summary'));
  await click(groups[1].querySelector('button'));
  assert.ok(q('.inv-facts').textContent.includes(c.portal));
  assert.equal(fileRequests.length, 0);
});

test('notice-only review tab stays accessible without a misleading all-clear', async t => {
  const { q, click } = await render(t, { items: [{ ...item, reason: 'possible_duplicate' }] });
  await click(c.attention);
  assert.equal(q('.inv-empty'), null);
  assert.equal(q('.inv-toolbar'), null);
  await click(q('.inv-list summary'));
  await click(q('.inv-list details button'));
  assert.ok(q('.inv-facts').textContent.includes(c.possible_duplicate));
});

test('an incomplete amount remains visible with an explicit unknown currency in both list and review', async t => {
  const { q, click } = await render(t, { items: [{ ...item, reason: 'incomplete', currency: null }] });
  assert.equal(q('.inv-right strong').textContent, item.amount + ' ' + c.currencyUnknown);
  await click(q('.inv-row button'));
  assert.ok(q('.modal-body').textContent.includes(item.amount + ' ' + c.currencyUnknown));
  assert.ok(q('.inv-facts').textContent.includes(c.incomplete));
});

test('activity and search show skipped files, exact copies and notices inline without enabling bulk file actions', async t => {
  const { q, click, fill, button } = await render(t, {
    items: [
      { ...item, id: 'copy', status: 'duplicate' },
      { ...item, id: 'link', hasFile: false, reason: 'portal' },
      { ...item, id: 'skip', status: 'skipped' },
    ],
  });
  assert.equal(q('.inv-list > .inv-row'), null);
  await click(c.activity);
  assert.equal(q('.inv-list').querySelectorAll(':scope > .inv-row').length, 3);
  await click(c.all);
  await fill('input[type=search]', item.sender);
  await click(c.search);
  assert.equal(q('.inv-list').querySelectorAll(':scope > .inv-row').length, 3);
  assert.equal(q('.inv-list details'), null);
  await click(q('.inv-toolbar input'));
  assert.ok(button(c.skip));
  assert.equal(!!button(c.send), false);
  assert.equal(!!button(c.zip), false);
});

test('fully populated documents held for type conflicts do not claim missing fields', async t => {
  const { q, click } = await render(t, {
    items: [{ ...item, reason: 'incomplete', issueDate: '2026-10-01', number: 'EX-201' }],
  });
  assert.ok(q('.inv-row').textContent.includes(c.checkOriginal));
  await click(q('.inv-row button'));
  assert.ok(q('.inv-facts').textContent.includes(c.checkOriginal));
  assert.ok(!q('.inv-facts').textContent.includes(c.incomplete));
});

test('EU staging retains local ZIP downloads and hides delivery controls', async t => {
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...previous, NEXT_PUBLIC_APP_ENV: 'staging' };
  const { q, button, click } = await render(t, { ...scanned });
  await click(q('.inv-toolbar input'));
  assert.match(q('.page-sub').textContent, /disabled on EU staging/);
  assert.ok(button(c.zip));
  assert.ok(!button(c.send) && !button(c.settings) && !button(c.setup));
});

test('approved aliases, refund preferences and exact supplier targets survive setup and manual confirmation', async t => {
  const { click, fill, q, posted } = await render(t, scanned);
  await click(c.setup);
  await fill('.inv-aliases', 'Example, Ltd\n Second Name ');
  await click(c.email);
  await fill('.inv-target input[type=email]', email.value);
  await click('Google Drive');
  await click(c.addRule);
  await fill('.inv-rule input[type=email]', item.sender.toUpperCase());
  await click(q('.inv-rule input[value=refund]'));
  await click(q('.inv-rule fieldset input'));
  await click(q('.inv-advanced summary'));
  const refundLabel = [...q('.inv-advanced').querySelectorAll('label')].find(label => label.textContent === c.refunds);
  await click(refundLabel.querySelector('input'));
  await click(c.enable);
  const settings = posted[0].settings;
  assert.deepEqual(settings.companyAliases, ['Example, Ltd', 'Second Name']);
  assert.equal(settings.refunds, true);
  assert.deepEqual(settings.supplierRules, [{ sender: item.sender, kinds: ['invoice', 'refund'], destinations: [email] }]);
  await click(q('.inv-row input'));
  await click(c.send);
  assert.match(q('dialog').textContent, /accounting@example.org/);
  assert.doesNotMatch(q('dialog').textContent, /Google Drive/);
  await click(c.send + ' · 1');
  assert.deepEqual(posted[1].destinations, [email]);
});

test('editing a target requires explicit reselection in supplier rules', async t => {
  const { click, fill, q, posted } = await render(t, scanned);
  await click(c.setup);
  await click(c.email);
  await fill('.inv-target input[type=email]', email.value);
  await click(c.addRule);
  await fill('.inv-rule input[type=email]', item.sender);
  await click(q('.inv-rule fieldset input'));
  await fill('.inv-target input[type=email]', 'other@example.org');
  assert.equal(q('.inv-rule fieldset input').checked, false);
  await click(c.enable);
  assert.equal(q('dialog [role=alert]').textContent, c.ruleError);
  assert.equal(posted.length, 0);
});

test('a manual batch cannot send multiple suppliers to different destinations in one confirmation', async t => {
  const { click, q, button } = await render(t, {
    ...scanned, items: [item, { ...item, id: 'other', sender: 'other@example.org' }],
    settings: { ...defaults, destinations: [email, { type: 'google_drive', value: 'Archive' }],
      supplierRules: [{ sender: item.sender, kinds: ['invoice'], destinations: [email] }] },
  });
  for (const box of q('.invoices').querySelectorAll('.inv-row input')) await click(box);
  assert.ok(q('.invoices').textContent.includes(c.mixedTargets));
  assert.equal(button(c.send), undefined);
});
