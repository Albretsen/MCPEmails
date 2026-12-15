'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from 'next-intl';
import { startVisiblePoll } from '@/lib/polling/visible-poll';
import { Badge, Btn, Icon } from '../Primitives';
import { CollectionForm, ScanForm, destinationName } from './InvoiceSetup';
import { InvoiceRowsSkeleton, InvoiceSkeleton } from './InvoiceSkeleton';
import { invoiceCopy } from './invoice-copy.mjs';

const stagingDeliveryDisabled = () => process.env.NEXT_PUBLIC_APP_ENV === 'staging';
const needsReview = item => ['review', 'failed'].includes(item.status);
const disabledKind = item => ['disabled_kind', 'skipped_kind'].includes(item.reason);
// Exclusions apply to the entire file. Keep the explanation visible but never
// fetch the attachment or include it in an otherwise valid batch of documents.
const excluded = item => item.reason === 'excluded' || disabledKind(item);
const canSkip = item => !excluded(item) && (needsReview(item) || item.status === 'ready');
const canExport = item => !excluded(item) && item.hasFile;
const canSend = item => canExport(item) && canSkip(item);
// Keep duplicates, uncertain retries and skipped files out of select-all.
// They can still be inspected individually. A sent file can join a ZIP only.
const canBatchFile = item => canExport(item) && item.reason !== 'possible_duplicate'
  && (item.status === 'sent' || (['review', 'ready'].includes(item.status) && !item.delivered.length));
const tones = { ready: 'brand', sent: 'live', failed: 'red', review: 'amber' };

function when(value, locale, time = false) {
  const date = new Date(value);
  return Number.isFinite(+date)
    ? date.toLocaleString(locale, { dateStyle: 'medium', ...(time && { timeStyle: 'short' }) })
    : '';
}

function why(item, c) {
  if (item.status === 'duplicate') return c.duplicate;
  if (item.reason === 'preview') return c.previewReason;
  // A conflicting document type or extraction warning can hold a file even
  // when the parser found every field. Do not claim those fields are absent.
  if (item.reason === 'incomplete' && item.number && item.issueDate && item.amount) return c.checkOriginal;
  return Object.hasOwn(c, item.reason) ? c[item.reason] : c[item.status];
}

function sourceLabel(item, c) {
  if (item.sourceType === 'email_body' || item.reason === 'email_body') return c.bodyLabel;
  if (item.sourceType === 'ocr' || item.reason === 'ocr_review') return c.ocrLabel;
  return '';
}

function downloadZip(blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'invoices.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function Sheet({ title, children, close, pending, c, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal?.();
    return () => dialog.close?.();
  }, []);
  return <dialog ref={ref} className={'modal inv-dialog' + (wide ? ' inv-wide' : '')}
    aria-labelledby="invoice-modal-title"
    onCancel={e => { e.preventDefault(); if (!pending) close(); }}>
    <div className="modal-h inv-inline">
      <h2 className="inv-grow" id="invoice-modal-title">{title}</h2>
      <Btn variant="ghost" icon="x" aria-label={c.close} disabled={!!pending} onClick={close} />
    </div>
    {children}
  </dialog>;
}

function Decisions({ items, c, data, run, pending, open }) {
  if (!items.length || data.plan === 'free') return null;
  const ids = items.map(i => i.id);
  const allowed = data.canConfigure !== false || (data.settings.destinations.length && data.settings.destinations.every(d => d.type === 'email'));
  return <>
    {items.every(canSkip) && <Btn variant="secondary" disabled={!!pending} busy={pending === 'skip'}
      onClick={() => run({ action: 'skip', ids })}>{c.skip}</Btn>}
    {items.every(canExport) && <Btn variant="secondary" icon="download" disabled={!!pending} busy={pending === 'zip'}
      onClick={() => run({ action: 'zip', ids })}>{c.zip}</Btn>}
    {!stagingDeliveryDisabled() && allowed && items.every(canSend) && (data.settings.destinations.length
      ? <Btn disabled={!!pending} onClick={() => open({ type: 'confirm', items, targets: data.settings.destinations })}>{c.send}</Btn>
      : <Btn disabled={!!pending} onClick={() => open({ type: 'settings' })}>{c.setup}</Btn>)}
  </>;
}

function Confirm({ dialog, c, data, close, run, pending, error }) {
  const { items, targets } = dialog;
  const unverified = targets.some(d => d.type === 'email' && !data.verifiedEmails.includes(d.value));
  return <>
    <div className="modal-body">
      <div className="inv-sub">{c.confirmBody}</div>
      <div className="inv-target">
        <strong>{c.destinations}</strong>
        {targets.map(d => <bdi key={destinationName(d)}>
          {destinationName(d)}{data.cloudEmails?.[d.type] ? ' · ' + data.cloudEmails[d.type] : ''}
        </bdi>)}
        {unverified && <div className="inv-warning">{c.unverified}</div>}
      </div>
      {items.map(i => <div key={i.id}>
        <strong><bdi>{i.filename || i.sender}</bdi></strong>
        {sourceLabel(i, c) && <div>{sourceLabel(i, c)}</div>}
        <div className="inv-sub"><bdi>{i.sender}</bdi> · {why(i, c)}</div>
        {!!i.delivered.length && <div>{c.delivered} · {i.delivered.join(', ')}</div>}
      </div>)}
    </div>
    <div className="modal-foot">
      {error && <div role="alert">{error}</div>}
      <Btn variant="ghost" onClick={close} disabled={!!pending}>{c.cancel}</Btn>
      <Btn icon="mail" busy={pending === 'send'} onClick={() => run({
        action: 'send', ids: items.map(i => i.id), destinations: targets,
      })}>{c.send} · {items.length}</Btn>
    </div>
  </>;
}

// Fetch only on explicit inspection. Keep the provider file in memory until
// this sheet closes. Accept only the MIME types served by the invoice API.
function FilePreview({ url, c, filename, summary }) {
  const [file, setFile] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let link;
    fetch(url, { signal: controller.signal, cache: 'no-store' }).then(async response => {
      const type = response.headers.get('content-type')?.split(';')[0];
      if (!response.ok || !['application/pdf', 'image/jpeg', 'image/png'].includes(type)) throw new Error();
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      link = URL.createObjectURL(blob);
      setFile({ type, link });
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (link) URL.revokeObjectURL(link); };
  }, [url]);
  // The server assigns extensions from validated file signatures. Reserve the
  // entire image area before either the attachment or its dimensions arrive.
  const image = /\.(png|jpe?g)$/i.test(filename);
  return <>
    <a className="inv-file" href={file?.link} aria-busy={!file && !failed}
      target="_blank" rel="noopener noreferrer">
      <Icon name="invoice" size={21} />
      <bdi title={filename}>{filename}</bdi>
      {failed ? <span role="alert">{c.loadFileError}</span> :
        <span className="inv-file-action">
          {summary ? c.openSummary : c.file}
          {file ? <Icon name="external" size={14} /> : <span className="cm-check-spinner" role="status" aria-label={c.loading} />}
        </span>}
    </a>
    {image && <div className="inv-preview">
      {file && file.type !== 'application/pdf' ? <img alt={filename} src={file.link} />
        : !failed && <span className="sk" />}
    </div>}
  </>;
}

function Amount({ item, c }) {
  if (item.amount == null || item.amount === '') return null;
  return <strong>{item.amount} {item.currency || <span className="inv-sub">{c.currencyUnknown}</span>}</strong>;
}

function Details({ item, locale, endpoint, error, ...actions }) {
  const { data, c } = actions;
  const box = data.inboxes.find(i => i.id === item.inboxId);
  const url = endpoint + '&id=' + encodeURIComponent(item.id);
  return <>
    <div className="modal-body">
      <div className="inv-inline">
        <strong className="inv-grow">{c[item.kind]} <bdi>{item.number}</bdi></strong>
        <Badge tone={tones[item.status]}>{c[item.status]}</Badge>
        <Amount item={item} c={c} />
      </div>
      <dl className="inv-facts">
        <dt>{c.sender}</dt><dd>{item.supplier && <><bdi>{item.supplier}</bdi> · </>}<bdi>{item.sender}</bdi></dd>
        <dt>{c.source}</dt><dd>{box?.email}</dd>
        <dt>{c.received}</dt><dd>{when(item.receivedAt, locale, true)}</dd>
        {item.issueDate && <><dt>{c.issued}</dt><dd>{item.issueDate}</dd></>}
        <dt>{c.why}</dt><dd>{why(item, c)}</dd>
        {!!item.delivered.length && <><dt>{c.delivered}</dt><dd>{item.delivered.join(', ')}</dd></>}
      </dl>
      {!!item.delivered.length && <div className="inv-sub">{c.sentNote}</div>}
      {disabledKind(item) && data.plan !== 'free' && data.canConfigure !== false && <div className="inv-warning">{c.includeHint}</div>}
      {sourceLabel(item, c) && <div className="inv-sub">{sourceLabel(item, c)}</div>}
      {canExport(item) && <FilePreview {...{ url, c }} filename={item.filename}
        summary={item.sourceType === 'email_body' || item.reason === 'email_body'} />}
    </div>
    {data.plan !== 'free' && (canExport(item) || canSkip(item)) && <div className="modal-foot">
      {error && <div role="alert">{error}</div>}
      <Decisions items={[item]} {...actions} />
    </div>}
  </>;
}

const emptyFilters = { q: '', month: '' };
const hasFilters = filters => !!(filters.q || filters.month);

function InvoiceFilters({ c, pending, active, search, onEdit }) {
  const [draft, setDraft] = useState(active);
  const reset = () => {
    setDraft(emptyFilters);
    if (hasFilters(active)) search(emptyFilters);
  };
  return <form className="inv-filters" onInput={onEdit} role="search" autoComplete="off" onSubmit={event => {
    event.preventDefault();
    if (!pending) search({ ...draft, q: draft.q.trim() });
  }}>
    <label className="inv-search">
      <Icon name="search" size={16} />
      <input className="input" type="search" aria-label={c.searchHint} placeholder={c.searchHint}
        value={draft.q} maxLength={80} disabled={!!pending}
        onChange={e => setDraft({ ...draft, q: e.target.value })} />
    </label>
    <label className="inv-month">{c.receivedMonth}
      <input className="input" type="month" value={draft.month} disabled={!!pending}
        pattern="[0-9]{4}-(0[1-9]|1[0-2])" placeholder="YYYY-MM"
        onChange={e => setDraft({ ...draft, month: e.target.value })} />
    </label>
    <div className="inv-inline">
      <Btn variant="secondary" type="submit" busy={pending === 'search'} disabled={!!pending}>{c.search}</Btn>
      {(hasFilters(active) || hasFilters(draft)) && <Btn variant="ghost" icon="x" title={c.clearSearch}
        aria-label={c.clearSearch} disabled={!!pending} onClick={reset} />}
    </div>
  </form>;
}

function MissingInvoices({ missing, locale, c, pending, search }) {
  // The expected day is an estimate. A bill due on the 31st in a short
  // month belongs in that month, never the following one.
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  return <details className="inv-missing">
    <summary>{c.missingTitle} · {missing.length}</summary>
    <div className="inv-sub">{c.missingHint}</div>
    {missing.map(({ supplier, month, expectedDay }) => {
      const [year, index] = month.split('-').map(Number);
      const date = new Date(Date.UTC(year, index, 0));
      date.setUTCDate(Math.min(expectedDay, date.getUTCDate()));
      return <div className="inv-inline" key={month + ':' + supplier}>
        <strong className="inv-grow"><bdi>{supplier}</bdi></strong>
        <time dateTime={date.toISOString().slice(0, 10)}>{formatter.format(date)}</time>
        <Btn size="sm" variant="secondary" disabled={!!pending}
          onClick={() => search({ q: supplier.slice(0, 80), month: '' }, true)}>{c.supplierHistory}</Btn>
      </div>;
    })}
  </details>;
}

function ScanProgress({ progress, c, locale }) {
  const { scanned, total } = progress ?? {};
  const knownTotal = total > 0 && total >= scanned;
  const numbers = new Intl.NumberFormat(locale);
  return <>
    <span className="cm-check-spinner" />
    {c.scanning}
    {scanned != null && <span>{c.messagesChecked} · {numbers.format(scanned)}
      {knownTotal && <> / {numbers.format(total)}</>}
    </span>}
    {knownTotal && <progress aria-label={c.messagesChecked} value={scanned} max={total} />}
  </>;
}

function Documents({ locale, selected, select, tab, changeTab, loadMore, filtered, ...actions }) {
  const { c, data, open, pending } = actions;
  const activity = tab === 'activity';
  const reviewOnly = tab === 'attention';
  const grouped = !activity && !filtered;
  const buckets = { possibleDuplicates: [], fileNotices: [], duplicateFiles: [], skipped: [] };
  const rows = [];
  let reviewCount = 0;
  for (const item of data.items) {
    const review = needsReview(item) && !excluded(item);
    if (reviewOnly && !review) continue;
    let group;
    if (excluded(item) || item.status === 'skipped') group = 'skipped';
    else if (item.status === 'duplicate') group = 'duplicateFiles';
    else if (review && !item.hasFile) group = 'fileNotices';
    else if (review && item.reason === 'possible_duplicate') group = 'possibleDuplicates';
    else if (review) reviewCount++;
    if (grouped && group) buckets[group].push(item);
    else rows.push(item);
  }
  if (activity) rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const groups = Object.entries(buckets).filter(([, items]) => items.length);
  // Never mix file actions with metadata-only skip. If only notices can
  // be selected, keep the entire toolbar inside their disclosure.
  const files = rows.filter(canBatchFile);
  const noticeBatch = !reviewOnly && !files.length && buckets.fileNotices.length > 0;
  const candidates = noticeBatch ? buckets.fileNotices : files.length ? files : rows.filter(i => !i.hasFile && canSkip(i));
  const eligible = new Set(candidates.map(i => i.id));
  const picked = candidates.filter(i => selected.includes(i.id));
  const pickedIds = picked.map(i => i.id);
  const selectable = data.plan !== 'free' && !activity;
  const choices = candidates.slice(0, 25);
  const toolbar = selectable && !!choices.length && <div className="inv-inline inv-toolbar">
    <label className="inv-check inv-grow">
      <input type="checkbox" checked={choices.every(i => selected.includes(i.id))}
        onChange={e => select(e.target.checked ? choices.map(i => i.id) : [])} />
      {c.selected} · {picked.length} / 25
    </label>
    <Decisions items={picked} {...actions} />
  </div>;
  function row(item, secondary = false) {
    const checked = pickedIds.includes(item.id);
    return <div className="inv-row" key={item.id}>
      {selectable && !secondary && <input type="checkbox" checked={checked} aria-label={item.filename || item.sender}
        disabled={(!checked && picked.length >= 25) || !eligible.has(item.id)}
        onChange={() => select(checked ? pickedIds.filter(id => id !== item.id) : [...pickedIds, item.id])} />}
      <button type="button" onClick={() => open({ type: 'details', item })}>
        <span className="inv-symbol"><Icon name={activity ? 'activity' : 'invoice'} size={19} /></span>
        <span className="inv-grow">
          <strong><bdi>{item.sender}</bdi></strong>
          <span className="inv-sub">
            {item.supplier && <><bdi>{item.supplier}</bdi> · </>}
            {item.number && <><bdi>{item.number}</bdi> · </>}
            {excluded(item) ? why(item, c) : sourceLabel(item, c) || (activity || needsReview(item) ? why(item, c) : item.filename || c[item.kind])}
          </span>
        </span>
        <span className="inv-right">
          {!activity && <Amount item={item} c={c} />}
          <span className="inv-sub">{when(activity ? item.updatedAt : item.receivedAt, locale, activity)}</span>
        </span>
        <Badge tone={tones[item.status]}>{c[item.status]}</Badge>
        <Icon name="chevron" size={15} />
      </button>
    </div>;
  }
  return <div className="card inv-list">
    <div className="inv-tabs">
      {['all', 'attention', 'activity'].map(t =>
        <button type="button" key={t} aria-pressed={tab === t}
          onClick={() => { changeTab(t); select([]); }}>
          {c[t]} {t === 'attention' && reviewCount > 0 && <span>{reviewCount}{data.nextCursor ? '+' : ''}</span>}
        </button>)}
    </div>
    {!noticeBatch && toolbar}
    {!rows.length && !groups.length && !data.nextCursor && <div className="inv-empty">
      <Icon name={filtered ? 'search' : tab === 'attention' ? 'check' : 'invoice'} size={24} />
      {filtered ? c.noResults : tab === 'attention' ? c.clear : c.empty}
    </div>}
    {rows.map(item => row(item))}
    {groups.map(([group, items]) => {
      const selectableNotices = noticeBatch && group === 'fileNotices';
      return <details key={tab + group} onToggle={event => {
        if (selectableNotices && !event.currentTarget.open) select([]);
      }}>
        <summary>{c[group]} · {items.length}{data.nextCursor ? '+' : ''}</summary>
        {selectableNotices && toolbar}
        {items.map(item => row(item, !selectableNotices))}
      </details>;
    })}
    {data.nextCursor && <div className="inv-more"><Btn variant="ghost" busy={pending === 'more'} disabled={!!pending} onClick={loadMore}>{c.more}</Btn></div>}
  </div>;
}

export default function InvoicesPanel({ air = false, workspaceId, userRole, inboxCount, onConnect, dashboardLocale }) {
  // During catalog loading next-intl can still show the previous language.
  const shownLocale = useLocale();
  const locale = dashboardLocale ?? shownLocale;
  const c = invoiceCopy(locale);
  const endpoint = '/api/invoices?workspaceId=' + encodeURIComponent(workspaceId);
  const [data, setData] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [selected, select] = useState([]);
  const [tab, changeTab] = useState('all');
  const [active, setActive] = useState(emptyFilters);
  const [startedBrowsing, setStartedBrowsing] = useState(false);
  const appliedFilters = useRef(emptyFilters);
  const generation = useRef(0);
  const moreLoaded = useRef(false);
  const polling = !!data?.busy || !!data?.items?.some(i => i.status === 'sending');
  const canManage = ['owner', 'admin'].includes(userRole);

  const refresh = useCallback(async (cursor = null) => {
    const filters = appliedFilters.current;
    const request = ++generation.current;
    try {
      // Keep supplier names, amounts and identifiers out of URL/access logs.
      // Use the same filter snapshot for paging, polling and manual refreshes.
      const query = new URLSearchParams();
      if (filters.month) query.set('month', filters.month);
      if (cursor) query.set('cursor', cursor);
      const response = await fetch(endpoint + (query.size ? '&' + query : ''), {
        cache: 'no-store',
        headers: filters.q ? { 'X-Invoice-Search': encodeURIComponent(filters.q) } : {},
      });
      if (!response.ok) throw new Error();
      const body = await response.json();
      if (request !== generation.current) return;
      setLoadFailed(false);
      if (!body.canManage) { setData(body); return; }
      moreLoaded.current = !!cursor;
      setData(prev => {
        if (!cursor || !prev?.items) return body;
        const merged = new Map([...prev.items, ...body.items].map(i => [i.id, i]));
        return { ...body, missing: prev.missing, items: [...merged.values()] };
      });
    } catch {
      if (request === generation.current) setLoadFailed(true);
    }
  }, [endpoint]);

  useEffect(() => {
    if (!canManage) return;
    moreLoaded.current = false;
    const start = setTimeout(() => refresh(), 0);
    return () => clearTimeout(start);
  }, [refresh, canManage, inboxCount]);

  useEffect(() => {
    if (!canManage || pending === 'search') return;
    const poll = startVisiblePoll({
      poll: () => !moreLoaded.current || polling || dialog?.type === 'settings' ? refresh() : undefined,
      intervalMs: () => polling ? 3000 : 60000,
    });
    return () => poll.stop();
  }, [refresh, canManage, polling, dialog?.type, pending]);

  const search = async (filters, showAll = false) => {
    if (pending) return;
    select([]);
    setPending('search');
    setError('');
    if (showAll) changeTab('all');
    appliedFilters.current = filters;
    setActive(filters);
    await refresh();
    setPending(null);
  };

  const open = next => { setError(''); setDialog(next); };
  const close = () => open(null);
  const run = async command => {
    if (pending) return false;
    const { action } = command;
    setPending(action);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        if (response.status === 429 || body?.error === 'Try again later.') { setError(c.slowDown); return false; }
        throw new Error();
      }
      if (action === 'zip') downloadZip(await response.blob());
      else {
        if (!(await response.json()).ok) throw new Error();
        if (!['requestCode', 'verify'].includes(action)) {
          close();
          select([]);
          if (action === 'scan') changeTab('all');
        }
        await refresh();
      }
      return true;
    } catch {
      setError(({ send: c.sendError, verify: c.codeError, save: c.saveError, zip: c.zipError })[action] ?? c.error);
      if (action === 'send') await refresh();
      return false;
    } finally { setPending(null); }
  };

  if (!canManage || data?.canManage === false) return <div className="page invoices">{c.admin}</div>;
  const retry = <div className="inv-inline" role="alert">{c.loadError}
    <Btn variant="secondary" onClick={() => refresh()}>{c.retry}</Btn></div>;
  if (!data && (!air || loadFailed)) return loadFailed ? <div className="page invoices"><div className="inv-main">{retry}</div></div>
    : <InvoiceSkeleton title={c.title} label={c.loading} />;
  // Paint the real filters and view controls while the initial read is in
  // flight. Keep the form mounted so that a slow response cannot eat a draft.
  const loading = !data;
  const filters = <InvoiceFilters key={JSON.stringify(active)} {...{ c, pending, active, search }}
    onEdit={air && loading ? () => setStartedBrowsing(true) : undefined} />;
  const stagingNote = 'Invoice delivery and cloud export are disabled on EU staging.';
  if (loading) return <div className="page invoices" aria-busy="true">
    <div className="inv-main">
      <div className="page-header">
        <div className="grow">
          <h1 className="page-title">{c.title}</h1>
          <div className="page-sub">{stagingDeliveryDisabled() ? stagingNote : c.intro}</div>
        </div>
        <Btn icon="search" variant="secondary" disabled>{c.scan}</Btn>
      </div>
      {filters}
      <div className="inv-inline inv-meta" role="status">{c.loading}</div>
      <InvoiceRowsSkeleton tabs={<div className="inv-tabs">
        {['all', 'attention', 'activity'].map(id => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setStartedBrowsing(true); changeTab(id); }}>{c[id]}</button>
        ))}
      </div>} />
    </div>
  </div>;
  const { settings, plan, items, lastScan } = data;
  const canConfigure = data.canConfigure !== false;
  const first = (!air || (!startedBrowsing && !hasFilters(active))) && canConfigure && !lastScan && !items.length && !settings.enabled && !data.busy && !settings.inboxIds.length;
  const configured = data.configured ?? !!settings.inboxIds.length;
  const paid = plan !== 'free';
  const actions = { c, data, locale, run, pending, open };
  const form = { ...actions, close, error };
  const mode = settings.mode === 'review' ? c.manual : c[settings.mode];
  const configure = <Btn variant={configured ? 'secondary' : 'primary'} icon="settings"
    onClick={() => open({ type: 'settings' })} disabled={!!pending || data.busy}>
    {configured ? c.settings : c.setup}
  </Btn>;
  return <div className="page invoices">
    <div className="inv-main">
      <div className="page-header">
        <div className="grow">
          <div className="inv-inline">
            <h1 className="page-title">{c.title}</h1>
            {!stagingDeliveryDisabled() && paid && configured && (settings.enabled
              ? <Badge tone="live" dot="live">{c.running}</Badge> : <Badge>{c.paused}</Badge>)}
          </div>
          <div className="page-sub">{stagingDeliveryDisabled() ? stagingNote
            : first ? c.intro : !configured ? c.safe
            : [mode, ...settings.destinations.map(destinationName)].join(' · ')}</div>
        </div>
        {!first && <div className="inv-inline">
          {settings.enabled && <Btn variant="ghost" busy={pending === 'pause'} disabled={!!pending} onClick={() => run({ action: 'pause' })}>{c.pause}</Btn>}
          {!stagingDeliveryDisabled() && paid && canConfigure && configure}
          {canConfigure && <Btn icon="search" variant={configured ? 'primary' : 'secondary'}
            disabled={!!pending || data.busy || !data.inboxes.length} onClick={() => open({ type: 'scan' })}>{c.scan}</Btn>}
        </div>}
      </div>
      {loadFailed && retry}
      {data.errorCode && <div className="inv-warning" role="alert">{c[data.errorCode] || c.error}</div>}
      {!dialog && error && !first && <div role="alert">{error}</div>}
      {!canConfigure && <div className="inv-sub">{c.reviewer}</div>}
      {canConfigure && (first || !data.inboxes.length) && <div className="card inv-onboard">
        <div className="inv-intro">
          <span className="inv-symbol"><Icon name="invoice" size={22} /></span>
          <h2>{c.preview}</h2>
          {!stagingDeliveryDisabled() && <div className="inv-sub">{c.setupHint}</div>}
        </div>
        {data.inboxes.length ? <ScanForm {...actions} error={error} />
          : <div className="modal-foot"><Btn icon="plus" onClick={onConnect}>{c.connect}</Btn></div>}
      </div>}
      {air && !first && filters}
      {!first && <>
        <div className="inv-inline inv-meta">
          <div className="inv-grow inv-inline" role="status">
            {data.busy || pending === 'scan' ? <ScanProgress progress={data.busy ? data.progress : null} {...{ c, locale }} /> : <>
              {lastScan && <span>{c.checked} · {when(lastScan, locale, true)}</span>}
              <Btn icon="refresh" variant="ghost" size="sm" aria-label={c.retry} disabled={!!pending}
                onClick={() => { select([]); refresh(); }} />
            </>}
          </div>
          {paid && <span>{c.month} · {data.used} / {data.limit}</span>}
        </div>
        {!paid && <div className="inv-inline inv-paywall">
          <span className="inv-grow">{c.paid}</span>
          <a className="btn btn-primary" href="/dashboard/settings#settings-billing">{c.upgrade}</a>
        </div>}
        {paid && canConfigure && items.some(disabledKind) && <div className="inv-warning">{c.includeHint}</div>}
        {!loadFailed && !pending && !data.busy && !hasFilters(active) && !!data.missing?.length &&
          <MissingInvoices {...{ c, locale, pending, search }} missing={data.missing} />}
        {!air && filters}
        {!loadFailed && ((data.busy && !items.length) || pending === 'search' ? <InvoiceRowsSkeleton /> : <Documents {...actions} {...{ selected, select, tab, changeTab }}
          filtered={hasFilters(active)}
          loadMore={async () => { setPending('more'); await refresh(data.nextCursor); setPending(null); }} />)}
      </>}
    </div>
    {dialog && <Sheet key={dialog.type} title={dialog.type === 'settings' ? c.settings : c[dialog.type]}
      {...{ close, pending, c }} wide={dialog.type === 'details'}>
      {dialog.type === 'scan' && <ScanForm {...form} />}
      {dialog.type === 'settings' && <CollectionForm {...form} />}
      {dialog.type === 'details' && <Details {...form} item={dialog.item} endpoint={endpoint} />}
      {dialog.type === 'confirm' && <Confirm {...form} dialog={dialog} />}
    </Sheet>}
  </div>;
}
