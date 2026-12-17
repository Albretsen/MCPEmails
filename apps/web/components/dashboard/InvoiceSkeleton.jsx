'use client';

import { limitedStagingFeatures } from './limited-staging';
import { useState, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import { Btn, Icon } from '../Primitives';
import { LanguageSummary, scanPeriod } from './InvoiceScanDefaults';
import { invoiceCopy } from './invoice-copy.mjs';

export const stagingNote = 'Invoice delivery and cloud export are disabled on EU staging.';
const staging = limitedStagingFeatures();

// Only remember the layout in this tab, never document or mailbox data.
export const invoiceLayoutKey = (userId, workspaceId) =>
  userId && workspaceId ? 'invoice-layout:' + userId + ':' + workspaceId : null;
const subscribe = () => () => {};
export function useInvoiceSetupHint(key, inboxCount, invoiceSetup = false) {
  return useSyncExternalStore(subscribe, () => {
    if (!key) return false;
    if (inboxCount === 0) return true;
    try {
      const layout = window.sessionStorage.getItem(key);
      return layout === null ? invoiceSetup : layout === 'setup';
    } catch { return invoiceSetup; }
  }, () => !!key && (inboxCount === 0 || invoiceSetup));
}

export const emptyFilters = { q: '', month: '' };
export const hasFilters = filters => !!(filters.q || filters.month);

export function InvoiceFilters({ c, pending, active, search, onEdit }) {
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

function Block({ width, height = 12 }) {
  return <span className="sk" style={{ width, height }} />;
}

export function InvoiceRowsSkeleton({ tabs, c, tab = 'all', selectable = true }) {
  return <div className="card inv-list inv-placeholder" aria-hidden={tabs ? undefined : true}>
    {tabs ?? <div className="inv-tabs">
      {c ? ['all', 'attention', 'activity'].map(id =>
        <button key={id} type="button" disabled aria-pressed={tab === id}>{c[id]}</button>)
        : <><Block width="23%" /><Block width="18%" /><Block width="12%" /></>}
    </div>}
    {selectable && <div className="inv-toolbar inv-inline" aria-hidden="true">
      <span className="inv-grow inv-inline"><Block width={16} height={16} /><Block width={98} /></span>
      <Block width={74} height={30} /><Block width={68} height={30} />
    </div>}
    {[182, 142, 198, 162].map(width =>
      <div className="inv-row" key={width} aria-hidden="true">
        {selectable && <Block width={16} height={16} />}
        <div className="inv-row-body">
          <span className="inv-symbol"><Icon name={tab === 'activity' ? 'activity' : 'invoice'} size={19} /></span>
          <span className="inv-grow">
            <Block width={width} /><Block width={width * .68} height={10} />
          </span>
          <span className="inv-right"><Block width={56} /><Block width={74} height={10} /></span>
          <Block width={82} height={20} />
          <Icon name="chevron" size={15} />
        </div>
      </div>
    )}
  </div>;
}

export function InvoiceLoadingHeader({ c, setup, passive }) {
  return <div className="page-header">
    <div className="grow">
      <div className="inv-inline"><h1 className="page-title">{c.title}</h1></div>
      <div className="page-sub">{staging ? stagingNote : c.intro}</div>
    </div>
    {!setup && <div className="inv-inline">
      {passive ? <Block width={110} height={36} /> : <Btn icon="search" variant="secondary" disabled>{c.scan}</Btn>}
    </div>}
  </div>;
}

export function InvoicePaywall({ c }) {
  return <div className="inv-inline inv-paywall">
    <span className="inv-grow">{c.paid}</span>
    <a className="btn btn-primary" href="/dashboard/settings#settings-billing">{c.upgrade}</a>
  </div>;
}

export function InvoiceLoadingMeta({ c, plan }) {
  return <div className="inv-inline inv-meta">
    <div className="inv-grow inv-inline" role="status">{c.loading}</div>
    {plan !== 'free' && <Block width={120} />}
  </div>;
}

function SetupSkeleton({ c, dashboardInboxes, locale }) {
  // Mirror invoice access using the visible dashboard snapshot until GET confirms it.
  const boxes = dashboardInboxes.filter(box => box.status === 'active' && !box.parked);
  const inboxCount = boxes.length;
  const [period] = useState(() => scanPeriod(Date.now()));
  const names = new Intl.DisplayNames([locale], { type: 'language' });
  return <div className="card inv-onboard inv-placeholder">
    <div className="inv-intro">
      <span className="inv-symbol"><Icon name="invoice" size={22} /></span>
      <h2>{c.preview}</h2>
      {!staging && <div className="inv-sub">{c.setupHint}</div>}
    </div>
    {inboxCount > 0 && <div className="modal-body">
      <fieldset className="inv-options" disabled>
        <legend>{c.inboxes}</legend>
        {boxes.map(box =>
          <label key={box.id}><input type="checkbox" disabled checked={inboxCount === 1} /><bdi>{box.address}</bdi></label>)}
      </fieldset>
      <label>{c.company}<input className="input" disabled placeholder={c.optional} /></label>
      <div>
        <strong>{c.period}</strong>
        <div className="inv-pair">
          <label>{c.from}<input className="input" type="date" value={period.from} disabled /></label>
          <label>{c.to}<input className="input" type="date" value={period.to} disabled /></label>
        </div>
      </div>
      <details className="inv-languages" inert><LanguageSummary c={c} names={names}
        selected={locale === 'en' ? ['en'] : [locale, 'en']} /></details>
      <div className="inv-inline inv-sub"><Icon name="shield" /> {c.safe}</div>
    </div>}
    <div className="modal-foot"><Btn disabled icon={inboxCount ? 'search' : 'plus'}>{inboxCount ? c.scan : c.connect}</Btn></div>
  </div>;
}

export function InvoiceSkeleton({ c, setup, dashboardInboxes, locale, air = false, plan }) {
  return <div className="page invoices" aria-busy="true" aria-label={c.loading}>
    <div className="inv-main">
      <InvoiceLoadingHeader c={c} setup={setup} passive={!air} />
      {setup ? <SetupSkeleton {...{ c, dashboardInboxes, locale }} /> : <>
        {air && <InvoiceFilters c={c} pending="loading" active={emptyFilters} />}
        <InvoiceLoadingMeta c={c} plan={plan} />
        {air && plan === 'free' && <InvoicePaywall c={c} />}
        {!air && <div className="inv-filters" aria-hidden="true">
          <Block width="100%" height={36} /><Block width={185} height={36} /><Block width={80} height={36} />
        </div>}
        <InvoiceRowsSkeleton c={air ? c : null} selectable={plan !== 'free'} />
      </>}
    </div>
  </div>;
}

export default function InvoiceLoading({ invoiceSetup, currentUserId, workspaceId, userRole, dashboardInboxes = [], dashboardLocale, air = true, plan }) {
  const shownLocale = useLocale();
  const locale = dashboardLocale ?? shownLocale;
  const setup = useInvoiceSetupHint(['owner', 'admin'].includes(userRole) && invoiceLayoutKey(currentUserId, workspaceId), dashboardInboxes.length, air && invoiceSetup);
  const c = invoiceCopy(locale);
  // The route boundary has no workspace yet. Render only the shared heading
  // until the dashboard can choose the scan form or results layout.
  if (!workspaceId) return <div className="page invoices" aria-busy="true" aria-label={c.loading}>
    <div className="inv-main"><InvoiceLoadingHeader c={c} setup /></div>
  </div>;
  return <InvoiceSkeleton c={c} {...{ setup, dashboardInboxes, locale, air, plan }} />;
}
