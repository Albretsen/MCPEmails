'use client';
import { Sk } from '../../../components/dashboard/Skeletons';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { connectionCopy } from './connection-copy.mjs';
import { managementCopy } from './management-copy.mjs';

export function CalendarRows({count = 1, label}) {
  return <div className="calendar-list calendar-placeholder" role="status" aria-busy="true" aria-label={label}>
    {Array.from({length:Math.min(5, Math.max(1,count))}, (_,index) =>
      <div className="calendar-grant" key={index} aria-hidden="true">
        <div className="calendar-name">
          <Sk w={10} h={10} className="sk-circle"/>
          <Sk w={index % 2 ? '28%' : '38%'} h={13}/>
        </div>
        <Sk h={37}/>
      </div>)}
  </div>;
}

// The route fallback, lazy module and first account request share one layout.
export default function CalendarSkeleton() {
  const locale = useAppLocale()?.locale ?? 'en';
  const t = managementCopy(locale);
  return <main className="page calendar-manager" aria-busy="true" aria-label={t.loading}>
    <div className="calendar-main">
      <header className="page-header">
        <div className="grow">
          <h1 className="page-title">{connectionCopy(locale).calendars}</h1>
          <div className="page-sub">{t.loading}</div>
        </div>
        <div className="calendar-actions" aria-hidden="true">
          <Sk w={75} h={36}/><Sk w={78} h={36}/><Sk w={122} h={36}/>
        </div>
      </header>
      <div className="calendar-heading" aria-hidden="true"><Sk w={175} h={18}/></div>
      {[2,1,1].map((count,i) => <article key={i} aria-hidden="true">
        <div className="calendar-identity">
          <Sk w={32} h={32}/>
          <div className="calendar-placeholder-id">
            <Sk w={i === 1 ? '43%' : '55%'} h={15}/><Sk w="80%" h={12}/>
          </div>
        </div>
        <CalendarRows count={count}/>
        <div className="calendar-repair"><Sk w={128} h={14}/></div>
      </article>)}
    </div>
  </main>;
}
