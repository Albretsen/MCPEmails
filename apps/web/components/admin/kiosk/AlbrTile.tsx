/**
 * The ALBR ticker tile: Albretsen AS drawn as if it were a listed stock.
 *
 * The price is a formula on Stripe's subscription history (see
 * lib/analytics/albr-ticker.ts), recomputed every hour of the run, so each
 * candle is a real day of hourly prices. It is a toy for the wall, not a
 * valuation, and the tile is the only place it appears.
 */

import type { AlbrTicker } from '@/lib/analytics/albr-ticker';
import { Tile } from './primitives';

/** Candles that stay legible in a tile three columns wide. */
const CANDLE_DAYS = 45;

const PRICE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COMPACT = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });

function signed(value: number, text: string): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;
}

export function AlbrTile({ ticker }: { ticker: AlbrTicker }) {
  const candles = ticker.candles.slice(-CANDLE_DAYS);
  const reference = ticker.previousClose ?? candles[0].open;
  const change = ticker.last - reference;
  const changePct = reference > 0 ? (change / reference) * 100 : 0;
  const direction = change > 0.005 ? 'up' : change < -0.005 ? 'down' : 'flat';

  const monthAgo = ticker.candles.at(-31)?.close ?? ticker.candles[0].open;
  const month = monthAgo > 0 ? ((ticker.last - monthAgo) / monthAgo) * 100 : null;

  const high = Math.max(...candles.map((c) => c.high));
  const low = Math.min(...candles.map((c) => c.low));
  const span = high - low || 1;
  const width = 300;
  const height = 100;
  const pad = 4;
  const slot = width / candles.length;
  const body = Math.max(1, slot * 0.62);
  const y = (price: number) => pad + (height - pad * 2) * (1 - (price - low) / span);
  const lastY = y(ticker.last);

  return (
    <Tile
      label="ALBR · Albretsen AS"
      aside="NOK · daily"
      span={3}
      className="kiosk-strip kiosk-albr"
      tone={direction === 'up' ? 'good' : direction === 'down' ? 'bad' : 'default'}
    >
      <div className="kiosk-albr-quote">
        <span className="kiosk-albr-price">{PRICE.format(ticker.last)}</span>
        <span className={`kiosk-albr-change is-${direction}`}>
          {direction === 'down' ? '▼' : direction === 'up' ? '▲' : '■'} {signed(change, PRICE.format(Math.abs(change)))}{' '}
          ({signed(changePct, `${Math.abs(changePct).toFixed(2)}%`)})
        </span>
      </div>
      <div className="kiosk-albr-chart">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={width} y1={height * f} y2={height * f} className="kiosk-albr-grid" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2={width} y1={y(reference)} y2={y(reference)} className="kiosk-albr-ref" vectorEffect="non-scaling-stroke" />
          {candles.map((c, i) => {
            const x = i * slot + slot / 2;
            const tone = c.close > c.open ? 'up' : c.close < c.open ? 'down' : 'flat';
            const top = y(Math.max(c.open, c.close));
            const bottom = y(Math.min(c.open, c.close));
            return (
              <g key={c.day} className={`kiosk-albr-candle is-${tone}`}>
                <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} vectorEffect="non-scaling-stroke" />
                <rect x={x - body / 2} y={top} width={body} height={Math.max(0.8, bottom - top)} />
              </g>
            );
          })}
          <line x1="0" x2={width} y1={lastY} y2={lastY} className={`kiosk-albr-last is-${direction}`} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="kiosk-albr-axis is-high">{PRICE.format(high)}</span>
        <span className="kiosk-albr-axis is-low">{PRICE.format(low)}</span>
      </div>
      <dl className="kiosk-facts">
        <div><dt>30d</dt><dd className={month == null ? '' : month >= 0 ? 'is-up' : 'is-down'}>{month == null ? '–' : signed(month, `${Math.abs(month).toFixed(1)}%`)}</dd></div>
        <div><dt>Mkt cap</dt><dd>{COMPACT.format(ticker.marketCapNok)}</dd></div>
        <div><dt>×ARR</dt><dd>{ticker.multiple.toFixed(2)}</dd></div>
      </dl>
    </Tile>
  );
}
