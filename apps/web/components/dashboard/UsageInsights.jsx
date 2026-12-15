'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { Badge, Icon } from '../Primitives';
import { dayAtFraction, usageRanges, usageScale } from './usage-chart.mjs';

function useFormats() {
  const locale = languageTag(useLocale());
  return useMemo(() => {
    const date = options => {
      const formatter = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
      return iso => formatter.format(new Date(iso));
    };
    return {
      short: date({ day: 'numeric', month: 'short' }),
      full: date({ dateStyle: 'medium' }),
      count: new Intl.NumberFormat(locale).format,
      average: new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format,
      tick: new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format,
      share: new Intl.NumberFormat(locale, { style: 'percent', maximumSignificantDigits: 3 }).format,
    };
  }, [locale]);
}

function DailyPlot({ days, peak, format }) {
  const t = useTranslations('dashboard.usage');
  const last = days.length - 1;
  const [index, setIndex] = useState(last);
  const day = days[index];
  const ticks = usageScale(peak);
  const x = i => (i + 0.5) / days.length * 100;
  const y = count => count / ticks[0] * 100;
  const line = days.length > 30;
  const labelCount = Math.min(days.length, 7);
  const value = [format.full(day.date), t('colCalls'), format.count(day.count)].join(' · ');

  function navigate(event) {
    const targets = {
      ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1,
      PageUp: index + 7, PageDown: index - 7, Home: 0, End: last,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    setIndex(Math.max(0, Math.min(targets[event.key], last)));
  }

  function inspect(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    setIndex(dayAtFraction((event.clientX - bounds.left) / bounds.width, days.length));
  }

  return (
    <>
      <div className="calls-axes">
        <div className="calls-scale" aria-hidden="true">
          {ticks.map(tick => <span key={tick}>{format.tick(tick)}</span>)}
        </div>
        <div className="calls-plot" role="slider" tabIndex={0}
          aria-label={t('callsPerDayTitle') + ' (UTC)'} aria-valuemin={1} aria-valuemax={days.length}
          aria-valuenow={index + 1} aria-valuetext={value}
          onKeyDown={navigate} onPointerDown={inspect} onPointerMove={inspect}>
          {ticks.map(tick => <i key={tick} className="calls-rule" style={{ bottom: y(tick) + '%' }} />)}
          {line ? (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                points={days.map((d, i) => x(i) + ',' + (100 - y(d.count))).join(' ')} />
            </svg>
          ) : days.map((d, i) => (
            <div key={d.date} className="calls-slot" data-selected={i === index}>
              <i style={{ height: y(d.count) + '%' }} />
            </div>
          ))}
          {(line || !day.count) && (
            <div className="calls-marker" style={{ left: x(index) + '%' }}>
              <i style={{ bottom: y(day.count) + '%' }} />
            </div>
          )}
        </div>
        <div className="calls-dates" aria-hidden="true">
          {Array.from({ length: labelCount }, (_, pos) => {
            const i = Math.round(pos * last / Math.max(1, labelCount - 1));
            return <span key={i} style={{ left: x(i) + '%' }}>{format.short(days[i].date)}</span>;
          })}
        </div>
      </div>
      <div className="calls-readout">
        <button type="button" aria-label={t('previousDay')} disabled={!index} onClick={() => setIndex(index - 1)}>
          <Icon name="chevron" size={16} />
        </button>
        <output aria-atomic="true">
          <time dateTime={day.date}>{format.full(day.date)}</time>
          <strong>{t('colCalls')} {format.count(day.count)}</strong>
        </output>
        <button type="button" aria-label={t('nextDay')} disabled={index === last} onClick={() => setIndex(index + 1)}>
          <Icon name="chevron" size={16} />
        </button>
      </div>
    </>
  );
}

export function CallsTimeline({ dailyCounts, compact = false, onGoToUsage }) {
  const t = useTranslations('dashboard.usage');
  const format = useFormats();
  const [range, setRange] = useState(null);
  const [table, setTable] = useState(false);
  if (!dailyCounts.length) return <div className="card card-body">{t('noCallData')}</div>;
  const choices = usageRanges(dailyCounts.length);
  const length = choices.includes(range) ? range : dailyCounts.length;
  const days = dailyCounts.slice(-length);
  const total = days.reduce((sum, day) => sum + day.count, 0);
  const peak = days.reduce((best, day) => best.count >= day.count ? best : day);

  return (
    <section className="card calls-timeline" data-compact={compact}>
      <div className="calls-head">
        <div>
          <h3>{t('callsPerDayTitle')}</h3>
          <span>{format.full(days[0].date)} – {format.full(days.at(-1).date)} UTC</span>
        </div>
        {choices.length > 1 && (
          <div className="calls-periods" role="group" aria-label={t('date')}>
            {choices.map(n => (
              <button key={n} type="button" aria-pressed={length === n}
                aria-label={t('callsPerDaySub', { days: n })} onClick={() => setRange(n)}>
                {t('rangeDays', { days: n })}
              </button>
            ))}
          </div>
        )}
      </div>
      <dl className="calls-summary">
        <div><dt>{t('colCalls')}</dt><dd>{format.count(total)}</dd></div>
        <div><dt>{t('dailyAverage')}</dt><dd>{format.average(total / length)}</dd></div>
        <div><dt>{t('busiestDay')}</dt><dd>{total ? format.count(peak.count) : '–'}
          {total > 0 && <small>{length > 365 ? format.full(peak.date) : format.short(peak.date)}</small>}
        </dd></div>
      </dl>
      {table ? (
        <div className="calls-table" tabIndex={0} key={length}>
          <table aria-label={t('callsPerDayTitle')}>
            <thead><tr><th scope="col">{t('date')} (UTC)</th><th scope="col">{t('colCalls')}</th></tr></thead>
            <tbody>{days.slice().reverse().map(day => (
              <tr key={day.date}><th scope="row">{format.full(day.date)}</th><td>{format.count(day.count)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <DailyPlot key={days[0].date + length} days={days} peak={peak.count} format={format} />
      )}
      <div className="calls-links">
        <button type="button" onClick={() => setTable(!table)}>{table ? t('chart') : t('table')}</button>
        {onGoToUsage && <button type="button" onClick={onGoToUsage}>{t('title')} <Icon name="chevron" size={14} /></button>}
      </div>
    </section>
  );
}

// The API supplies breakdowns for the whole window only. Keep them outside
// the timeline controls and calculate shares before rounding for display.
function Breakdown({ rows, inbox, total, length }) {
  const t = useTranslations('dashboard.usage');
  const format = useFormats();
  const [byName, setByName] = useState(false);
  const sorted = rows.slice().sort((a, b) => byName
    ? (inbox ? a.label : a.tool).localeCompare(inbox ? b.label : b.tool)
    : b.count - a.count);
  return (
    <section className="card calls-breakdown">
      <div className="calls-head">
        <div>
          <h3>{t(inbox ? 'callsByInboxTitle' : 'callsByToolTitle')}</h3>
          <span>{t('totalCalls', { days: length })} · {format.count(total)}</span>
        </div>
        {rows.length > 1 && (
          <div className="calls-periods">
            <button type="button" aria-pressed={!byName} onClick={() => setByName(false)}>{t('colCalls')} ↓</button>
            <button type="button" aria-pressed={byName} onClick={() => setByName(true)}>{t(inbox ? 'colInbox' : 'colTool')} ↑</button>
          </div>
        )}
      </div>
      {!rows.length && <p>{t('noToolCallsTitle')}</p>}
      <ol>
        {sorted.map(row => (
          <li key={inbox ? row.inboxId : row.tool}>
            <div>
              {inbox ? <strong>{row.label}</strong> : <code>{row.tool}</code>}
              {row.archived && <Badge tone="neutral">{t('inboxArchived')}</Badge>}
              {row.address && <small>{row.address}</small>}
            </div>
            <span>{format.count(row.count)} <small>{format.share(row.count / total)}</small></span>
            <div className="calls-share" aria-hidden="true"><i style={{ width: row.count / total * 100 + '%' }} /></div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function UsageInsights({ dailyCounts, totalCalls, byTool, byInbox, shownDays }) {
  return (
    <>
      <CallsTimeline dailyCounts={dailyCounts} />
      <div className="calls-breakdowns">
        <Breakdown rows={byTool} total={totalCalls} length={shownDays} />
        {byInbox.length > 0 && <Breakdown rows={byInbox} inbox total={totalCalls} length={shownDays} />}
      </div>
    </>
  );
}
