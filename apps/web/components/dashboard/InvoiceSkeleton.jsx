'use client';

import { useTranslations } from 'next-intl';

function Block({ width, height = 12 }) {
  return <span className="sk" style={{ width, height }} />;
}

// Share the same geometry while the route, panel chunk and mailbox data load.
export function InvoiceRowsSkeleton({ tabs } = {}) {
  return <div className="card inv-list inv-placeholder" aria-hidden={tabs ? undefined : true}>
    {tabs ?? <div className="inv-tabs"><Block width="23%" /><Block width="18%" /><Block width="12%" /></div>}
    <div className="inv-toolbar inv-inline"><Block width={16} height={16} /><Block width={98} /></div>
    {[182, 142, 198, 162].map(width =>
      <div className="inv-row" key={width}>
        <Block width={16} height={16} />
        <span className="inv-placeholder-icon"><Block width={36} height={36} /></span>
        <span className="inv-grow">
          <Block width={width} /><Block width={width * .68} height={10} />
        </span>
        <Block width={70} height={20} />
      </div>
    )}
  </div>;
}

export function InvoiceSkeleton({ title, label }) {
  return <div className="page invoices" aria-busy="true" aria-label={label ?? title}>
    <div className="inv-main">
      <div className="page-header">
        <div className="grow">
          <h1 className="page-title">{title}</h1>
          <div className="page-sub inv-placeholder-line"><Block width={205} /></div>
        </div>
        <div className="inv-inline"><Block width={142} height={36} /><Block width={108} height={36} /></div>
      </div>
      <div className="inv-inline inv-meta inv-placeholder-line"><Block width={170} /><Block width={102} /></div>
      <div className="inv-filters" aria-hidden="true">
        <Block width="100%" height={36} />
        <Block width={185} height={36} />
        <Block width={80} height={36} />
      </div>
      <InvoiceRowsSkeleton />
    </div>
  </div>;
}

export default function InvoiceLoading() {
  const t = useTranslations('dashboardChrome');
  return <InvoiceSkeleton title={t('sidebar.navInvoices')} />;
}
