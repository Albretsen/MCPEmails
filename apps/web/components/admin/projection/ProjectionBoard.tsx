/**
 * The board at /admin/growth/projection: are we on track, where are we heading,
 * what has the live projection learned, and every month in one table.
 * Money is in kroner. Only the charts run in the browser.
 */

import type { Board, Compared, Status } from '@/lib/analytics/projection/compare';
import type { Measures } from '@/lib/analytics/projection/live';
import { change, clock, count, dayName, monthName, rate, short } from './format';
import { ProjectionCharts } from './ProjectionCharts';

const WORDS: Record<Status, string> = {
  farBehind: 'Far behind', behind: 'Behind', on: 'On track', ahead: 'Ahead', farAhead: 'Far ahead',
};
const TONES: Record<Status, string> = {
  farBehind: 'is-bad', behind: 'is-warn', on: 'is-good', ahead: 'is-good', farAhead: 'is-good',
};

/** A difference in a sentence: "0.4% below the original", or "as projected". */
const apart = (share: number, from: string) => (change(share) === '0%' ? 'as projected'
  : `${change(Math.abs(share)).slice(1)} ${share > 0 ? 'above' : 'below'}${from}`);

const STATS: { key: keyof Board['now']; label: string; figure: (value: number) => string }[] = [
  { key: 'mrr', label: 'MRR', figure: short },
  { key: 'totalCash', label: 'Total cash', figure: short },
  { key: 'paying', label: 'Paying customers', figure: count },
  { key: 'signups', label: 'Signups this month', figure: count },
  { key: 'started', label: 'New customers this month', figure: count },
  { key: 'left', label: 'Cancelled this month', figure: count },
];

/** Fewer signups, sales or renewals than this measure nothing. */
const ENOUGH = 10;
const krone = (value: number) => `${value.toFixed(1)} kr`;
const INPUTS: { key: keyof Measures; label: string; figure: (value: number) => string; seen: string }[] = [
  { key: 'signups', label: 'Signups in a normal week', figure: count, seen: 'signup' },
  { key: 'paying', label: 'Signups who pay within a year', figure: rate, seen: 'new customer' },
  { key: 'priceMonthly', label: 'Monthly plan, average a month', figure: krone, seen: 'sale' },
  { key: 'priceYearly', label: 'Yearly plan, average a month', figure: krone, seen: 'sale' },
  { key: 'yearlyShare', label: 'New customers choosing yearly', figure: rate, seen: 'new customer' },
  { key: 'cancelFirst', label: 'Leave at their first renewal', figure: rate, seen: 'renewal' },
  { key: 'cancelLater', label: 'Leave at a later renewal', figure: rate, seen: 'renewal' },
  { key: 'renewYearly', label: 'Yearly plans that renew', figure: rate, seen: 'renewal' },
];

export function ProjectionBoard({ board }: { board: Board }) {
  return (
    <>
      <Verdict board={board} />
      <div className="gb-cell gb-w12">
        <section className="pj-card">
          <div className="gb-strip">
            {STATS.map(({ key, label, figure }) => <Stat key={key} label={label} figure={figure} now={board.now[key]} />)}
          </div>
        </section>
      </div>
      <ProjectionCharts lines={board.lines} now={board.asOf} />
      <div className="gb-cell gb-w6"><Outlook board={board} /></div>
      <div className="gb-cell gb-w6"><Inputs board={board} /></div>
      <div className="gb-cell gb-w12"><Months board={board} /></div>
      <div className="gb-cell gb-w12"><Meaning board={board} /></div>
    </>
  );
}

function Verdict({ board: { verdict, now, goal, madeAt, asOf } }: { board: Board }) {
  return (
    <section className="pj-verdict">
      <h2 className={TONES[verdict]}>{WORDS[verdict]}</h2>
      <p>
        MRR is <b>{short(now.mrr.actual)} kr</b>, {apart(now.mrr.diff, ' the original projection')}.{' '}
        Total cash is <b>{short(now.totalCash.actual)} kr</b>, {apart(now.totalCash.diff, '')}.{' '}
        The live projection now ends {monthName(goal.month)} at <b>{short(goal.live.mrr)} kr</b> MRR,{' '}
        {apart(goal.live.mrr / goal.original.mrr - 1, ' the original')}.
      </p>
      <small>Original made {dayName(madeAt)}<br />Live data from {clock(asOf)}, {dayName(asOf)}</small>
    </section>
  );
}

function Stat({ label, figure, now }: { label: string; figure: (value: number) => string; now: Compared }) {
  const { actual, projected, diff, status } = now;
  return (
    <div className="gb-stat">
      <p className="gb-stat-label">{label}</p>
      <div className="gb-stat-row">
        <span className="gb-stat-value">{figure(actual)}</span>
        <span className={`pj-status ${status ? TONES[status] : ''}`}>{status ? WORDS[status] : 'Too early to tell'}</span>
      </div>
      <span className="gb-stat-note">{figure(projected)} projected by now{status && `, ${change(diff)}`}</span>
    </div>
  );
}

function Outlook({ board: { outlook, beforeDay } }: { board: Board }) {
  const earlier = beforeDay !== null && outlook.some((row) => row.before);
  const heads = ['Original', 'Live', 'Difference', ...(earlier ? [`Live ${dayName(Date.parse(beforeDay) / 1000).replace(/ \d+$/, '')}`] : [])];
  return (
    <section className="pj-card">
      <h3>Where we are heading<em>end of month, kroner</em></h3>
      <div className="pj-scroll">
        <table>
          <thead>
            <tr><td />{['MRR', 'Total cash'].map((group) => <th key={group} className="is-group" colSpan={heads.length} scope="colgroup">{group}</th>)}</tr>
            <tr>
              <th scope="col">Month</th>
              {['mrr', 'cash'].flatMap((group) => heads.map((head, i) => (
                <th key={group + head} className={i === 0 ? 'is-group' : undefined} scope="col">{head}</th>
              )))}
            </tr>
          </thead>
          <tbody>
            {outlook.map(({ month, original, live, before }) => (
              <tr key={month}>
                <th scope="row">{monthName(month)}</th>
                {(['mrr', 'totalCash'] as const).map((key) => [
                  <td key={key} className="is-group">{short(original[key])}</td>,
                  <td key={`${key} live`} className="is-live">{short(live[key])}</td>,
                  <td key={`${key} difference`}>{change(live[key] / original[key] - 1)}</td>,
                  earlier && <td key={`${key} earlier`}>{before ? short(before[key]) : ''}</td>,
                ])}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Inputs({ board: { measures } }: { board: Board }) {
  return (
    <section className="pj-card">
      <h3>Live assumptions<em>rolling estimates</em></h3>
      <div className="pj-scroll">
        <table>
          <thead>
            <tr>{['', 'Original', 'Estimate', 'Used now', 'Based on'].map((head) => <th key={head} scope="col">{head}</th>)}</tr>
          </thead>
          <tbody>
            {INPUTS.map(({ key, label, figure, seen }) => {
              const { assumed, measured, used, seen: number } = measures[key];
              return (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{figure(assumed)}</td>
                  <td>{measured === null || number < ENOUGH ? '-' : figure(measured)}</td>
                  <td className="is-live">{figure(used)}</td>
                  <td>{count(number)} {seen}{number === 1 ? '' : 's'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const WHEN = { past: 'actual', now: 'so far + live', coming: '' };

function Months({ board: { months } }: { board: Board }) {
  const pairs = [
    ['Cash in', 'cash', short], ['Paying', 'paying', count], ['Signups', 'signups', count],
    ['New customers', 'started', count], ['Cancelled', 'left', count],
  ] as const;
  return (
    <section className="pj-card">
      <h3>Month by month<em>kroner; past months show what happened instead of the live projection</em></h3>
      <div className="pj-scroll">
        <table>
          <thead>
            <tr>
              <td />
              <th className="is-group" colSpan={4} scope="colgroup">MRR</th>
              <th className="is-group" colSpan={3} scope="colgroup">Total cash</th>
              {pairs.map(([title]) => <th key={title} className="is-group" colSpan={2} scope="colgroup">{title}</th>)}
            </tr>
            <tr>
              <th scope="col">Month</th>
              <th className="is-group" scope="col">Original</th><th scope="col">Low to high</th><th scope="col">Live</th><th scope="col">Difference</th>
              <th className="is-group" scope="col">Original</th><th scope="col">Live</th><th scope="col">Difference</th>
              {pairs.map(([title]) => [
                <th key={title} className="is-group" scope="col">Original</th>, <th key={`${title} live`} scope="col">Live</th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {months.map(({ month, when, original, latest }) => (
              <tr key={month} className={`is-${when}`}>
                <th scope="row">{monthName(month)}{WHEN[when] && <em>{WHEN[when]}</em>}</th>
                <td className="is-group">{short(original.mrr)}</td>
                <td>{short(original.mrrLow)} to {short(original.mrrHigh)}</td>
                <td className="is-live">{latest ? short(latest.mrr) : '-'}</td>
                <td>{latest ? change(latest.mrr / original.mrr - 1) : '-'}</td>
                <td className="is-group">{short(original.totalCash)}</td>
                <td className="is-live">{latest ? short(latest.totalCash) : '-'}</td>
                <td>{latest ? change(latest.totalCash / original.totalCash - 1) : '-'}</td>
                {pairs.map(([title, key, figure]) => [
                  <td key={title} className="is-group">{figure(original[key])}</td>,
                  <td key={`${title} live`} className="is-live">{latest ? figure(latest[key]) : '-'}</td>,
                ])}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Meaning({ board: { madeAt, nokPerUsd } }: { board: Board }) {
  const entries = [
    ['Original', `The projection made ${dayName(madeAt)}. It never changes.`],
    ['Live', 'Uses current subscriptions and recent sales. No automatic price hikes, upgrades or retention improvements. Scheduled monthly departures set a minimum for losses at the next renewal.'],
    ['Actual', 'What Stripe and the database say happened.'],
    ['MRR', 'What all paying customers are worth per month on that day. Yearly plans count as a twelfth. Includes overdue subscriptions until they end. Free, paused and our own accounts are left out.'],
    ['Total cash', 'Everything customers have paid since the first sale, after refunds. Yearly plans count in full when paid. Stripe fees and VAT are not taken off, so it is not profit.'],
    ['Low to high', '8 in 10 of the original\'s simulated futures end inside it.'],
    ['On track', 'Within 10% of the original and inside its low to high range, or within 3%. Missing one of the two is ahead or behind, missing both is far. The headline is the worst of three: MRR today, total cash today and the MRR the live projection ends the year with.'],
    ['This month', 'Counts get a verdict after 7 days, with room for the luck of small numbers.'],
    ['Estimate', `Adjusted estimates appear after ${ENOUGH} observations. Signups use up to four of each weekday, excluding Dec 24 through Jan 1. Sales and monthly renewals use up to eight weeks.`],
    ['Conversion', 'The one-year estimate combines completed signup-age intervals from the last 12 weeks with the last four weeks of traffic by source. Short intervals crossing the holidays are omitted. Sparse data still relies on the original assumptions.'],
    ['Kroner', `Always ${nokPerUsd} kr to the dollar, so exchange rates never look like growth.`],
  ];
  return (
    <section className="pj-card">
      <h3>What the numbers mean</h3>
      <dl className="pj-meaning">{entries.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
    </section>
  );
}
