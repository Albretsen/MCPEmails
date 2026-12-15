'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { Icon } from '../Primitives';

export default function RecentActivity({ activity }) {
  const t = useTranslations('dashboard.overview');
  const locale = languageTag(useLocale());
  const router = useRouter();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState(false);
  const [more, setMore] = useState(false);
  const failed = activity.filter(item => !item.ok);
  const onlyErrors = errors && failed.length > 0;
  const rows = onlyErrors ? failed : activity;
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' });

  return <section className="card recent-calls" aria-label={t('recentActivityTitle')} aria-busy={pending}>
    <header>
      <h2>{t('recentActivityTitle')}</h2>
      <button type="button" disabled={pending} onClick={() => start(() => router.refresh())}>
        {t('feed.refresh')}
      </button>
    </header>
    {activity.length > 0 ? <>
      <div className="recent-filter">
        <button type="button" aria-pressed={!onlyErrors} onClick={() => { setErrors(false); setMore(false); }}>
          {t('feed.all')} · {activity.length}
        </button>
        <button type="button" aria-pressed={onlyErrors} disabled={!failed.length} onClick={() => { setErrors(true); setMore(false); }}>
          {t('feed.failed')} · {failed.length}
        </button>
        <span>UTC</span>
      </div>
      {(more ? rows : rows.slice(0, 5)).map(item => {
        const when = item.createdAt && new Date(item.createdAt);
        const label = ['email_read','email_compose','email_organize','inbox_list','email_search'].includes(item.tool)
          ? t('feed.' + item.tool) : item.tool.replaceAll('_', ' ');
        return <details key={item.id ?? item.tool + item.time} className="recent-event">
          <summary>
            <span role="img" aria-label={item.ok ? t('feed.success') : t('feed.failure')} data-success={item.ok}>
              <Icon name={item.ok ? 'check' : 'x'} size={15}/>
            </span>
            <span className="recent-action"><strong>{label}</strong>
              <span>{item.account ?? t('recentActivityAllInboxes')}</span>
            </span>
            <time dateTime={item.createdAt}>{when ? clock.format(when) : item.time}</time>
          </summary>
          <div>
            <strong>{item.ok ? t('feed.success') : t('feed.failure')}</strong>
            <code>{item.tool}()</code>
            <span>{item.account ?? t('recentActivityAllInboxes')}</span>
            {when && <time dateTime={item.createdAt}>{date.format(when)} UTC</time>}
          </div>
        </details>;
      })}
      {rows.length > 5 && <button type="button" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? t('feed.less') : t('feed.more')}
      </button>}
    </> : <div className="empty"><h3>{t('noActivityTitle')}</h3><p>{t('noActivityDesc')}</p></div>}
  </section>;
}
