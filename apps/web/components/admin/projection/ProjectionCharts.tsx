'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { addMonths, monthStart, osloMonth } from '@/lib/analytics/projection/calendar';
import { valueAt, type Board, type OriginalPoint, type Point } from '@/lib/analytics/projection/compare';
import { axisMonth, dayName, monthName, short, tick } from './format';

type Lines = Board['lines'];
/** Which of a point's figures a chart draws. */
type Figure = { title: string; read: (p: Point) => number; low: (p: OriginalPoint) => number; high: (p: OriginalPoint) => number };

const FIGURES: Figure[] = [
  { title: 'MRR', read: (p) => p.mrr, low: (p) => p.mrrLow, high: (p) => p.mrrHigh },
  { title: 'Total cash', read: (p) => p.totalCash, low: (p) => p.cashLow, high: (p) => p.cashHigh },
];
/** Months to look ahead, and as many back. */
const REACH = [{ months: 6, label: '6 months' }, { months: 12, label: '12 months' }, { months: 24, label: 'All' }];

const HEIGHT = 260;
const MARGIN = { top: 12, right: 58, bottom: 24, left: 44 };

/** Three to six round steps from zero to at least `max`. */
function ticks(max: number): number[] {
  const rough = max / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough) ?? rough;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

function monthTicks(from: number, to: number, width: number): string[] {
  const months: string[] = [];
  for (let month = addMonths(osloMonth(from), 1); monthStart(month) <= to; month = addMonths(month, 1)) months.push(month);
  const every = [1, 2, 3, 6, 12].find((step) => (width / (months.length / step)) >= 46) ?? 12;
  return months.filter((month) => (Number(month.slice(5)) - 1) % every === 0);
}

export function ProjectionCharts({ lines, now }: { lines: Lines; now: number }) {
  const [months, setMonths] = useState(6);
  return (
    <>
      <div className="pj-controls">
        <div className="pj-reach" role="group" aria-label="How far to look">
          {REACH.map((option) => (
            <button key={option.months} type="button" aria-pressed={months === option.months} onClick={() => setMonths(option.months)}>
              {option.label}
            </button>
          ))}
        </div>
        <ul className="pj-legend">
          <li><i className="pj-key" />Actual</li>
          <li><i className="pj-key is-live" />Live projection</li>
          <li><i className="pj-key is-original" />Original projection</li>
          <li><i className="pj-key is-range" />Original, low to high</li>
        </ul>
      </div>
      {FIGURES.map((figure) => (
        <div className="gb-cell gb-w6" key={figure.title}>
          <section className="pj-card">
            <h3>{figure.title}<em>kroner</em></h3>
            <Chart figure={figure} lines={lines} now={now} months={months} />
          </section>
        </div>
      ))}
    </>
  );
}

function Chart({ figure, lines, now, months }: { figure: Figure; lines: Lines; now: number; months: number }) {
  const { read, low, high, title } = figure;
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const ahead = lines.original.filter((point) => point.at > now);
  const to = (ahead[months] ?? ahead[ahead.length - 1]).at;
  const from = Math.max(lines.actual[0].at, months === 24 ? 0 : now - (to - now));
  const inView = <P extends { at: number }>(line: P[]) => line.filter((point) => point.at >= from && point.at <= to);
  const top = Math.max(...inView(lines.original).map(high), ...inView(lines.actual).map(read), ...inView(lines.live).map(read));
  const marks = ticks(top);
  const right = width - MARGIN.right;
  const bottom = HEIGHT - MARGIN.bottom;
  const x = (at: number) => MARGIN.left + ((at - from) / (to - from)) * (right - MARGIN.left);
  const y = (value: number) => bottom - (value / marks[marks.length - 1]) * (bottom - MARGIN.top);
  const path = <P extends { at: number }>(line: P[], value: (p: P) => number) =>
    line.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(point.at).toFixed(1)},${y(value(point)).toFixed(1)}`).join('');
  const band = `${path(lines.original, high)}${path([...lines.original].reverse(), low).replace('M', 'L')}Z`;

  // The pointer lands on a day that has been or on the end of a month to come.
  const stops = [...inView(lines.actual), ...ahead.filter((point) => point.at <= to)].map((point) => point.at);
  const stop = picked === null ? null : stops[Math.min(picked, stops.length - 1)];
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const at = from + ((event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left) / (right - MARGIN.left)) * (to - from);
    setPicked(stops.reduce((best, value, i) => (Math.abs(value - at) < Math.abs(stops[best] - at) ? i : best), 0));
  };
  const step = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (by === 0) return;
    event.preventDefault();
    const here = picked ?? stops.findIndex((at) => at >= now);
    setPicked(Math.min(stops.length - 1, Math.max(0, here + by)));
  };

  // The two lines' values at the right edge, kept a line of text apart.
  const ends = [
    { key: 'original', value: valueAt(lines.original, to, read) },
    { key: 'live', value: valueAt(lines.live, to, read) },
  ].map((end) => ({ ...end, at: y(end.value), label: y(end.value) })).sort((a, b) => a.at - b.at);
  const overlap = 15 - (ends[1].at - ends[0].at);
  if (overlap > 0) {
    ends[0].label -= overlap / 2;
    ends[1].label += overlap / 2;
  }
  const clip = `pj-${title.replace(' ', '-')}`;
  const latest = lines.actual[lines.actual.length - 1];

  return (
    <div className="pj-chart" ref={box}>
      <svg
        width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" tabIndex={0}
        aria-label={`${title} in kroner until ${monthName(osloMonth(to - 1))}. Original ${short(valueAt(lines.original, to, read))}, live ${short(valueAt(lines.live, to, read))}. Every month is in the table below.`}
        onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setPicked(null)} onBlur={() => setPicked(null)} onKeyDown={step}
      >
        <clipPath id={clip}><rect x={MARGIN.left} y={0} width={right - MARGIN.left} height={HEIGHT} /></clipPath>
        {marks.map((value) => (
          <g key={value}>
            <line className="pj-grid" x1={MARGIN.left} x2={right} y1={y(value)} y2={y(value)} />
            <text className="pj-tick" x={MARGIN.left - 8} y={y(value) + 3.5} textAnchor="end">{tick(value)}</text>
          </g>
        ))}
        {monthTicks(from, to, right - MARGIN.left).map((month) => (
          <text key={month} className="pj-tick" x={x(monthStart(month))} y={HEIGHT - 6} textAnchor="middle">{axisMonth(month)}</text>
        ))}
        <g clipPath={`url(#${clip})`}>
          <path className="pj-band" d={band} />
          <path className="pj-line is-live" d={path(lines.live, read)} />
          <path className="pj-line is-original" d={path(lines.original, read)} />
          <path className="pj-line" d={path(lines.actual, read)} />
        </g>
        {ends.map((end) => (
          <g key={end.key}>
            <path className={`pj-leader is-${end.key}`} d={`M${right},${end.at}L${right + 9},${end.label}`} />
            <text className={`pj-end is-${end.key}`} x={right + 13} y={end.label + 4}>{short(end.value)}</text>
          </g>
        ))}
        {stop === null
          ? <circle className="pj-dot" cx={x(latest.at)} cy={y(read(latest))} r={4.5} />
          : <line className="pj-cross" x1={x(stop)} x2={x(stop)} y1={MARGIN.top} y2={bottom} />}
      </svg>
      {stop !== null && <Readout figure={figure} lines={lines} now={now} at={stop} x={x(stop)} width={width} />}
    </div>
  );
}

function Readout({ figure: { read, low, high }, lines, now, at, x, width }: {
  figure: Figure; lines: Lines; now: number; at: number; x: number; width: number;
}) {
  const past = at <= now;
  const projected = at >= lines.original[0].at;
  const original = projected ? valueAt(lines.original, at, read) : null;
  return (
    <div className="pj-readout" style={x > width / 2 ? { right: width - x + 10 } : { left: x + 10 }}>
      {/* A day or month ends at midnight, which is already the next one. */}
      <p>{past ? dayName(at - 1) : `End of ${monthName(osloMonth(at - 1))}`}</p>
      <dl>
        <dt><i className={`pj-key ${past ? '' : 'is-live'}`} />{past ? 'actual' : 'live'}</dt>
        <dd>{short(valueAt(past ? lines.actual : lines.live, at, read))}</dd>
        {original !== null && <><dt><i className="pj-key is-original" />original</dt><dd>{short(original)}</dd></>}
        {original !== null && (
          <><dt><i className="pj-key is-range" />range</dt><dd>{short(valueAt(lines.original, at, low))} to {short(valueAt(lines.original, at, high))}</dd></>
        )}
      </dl>
    </div>
  );
}
