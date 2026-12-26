/** How the projection board writes numbers and dates. Money is already in kroner. */

function scale(value: number): [number, string] {
  const size = Math.abs(value);
  return size < 999.5 ? [value, ''] : size < 999_500 ? [value / 1e3, 'k'] : [value / 1e6, 'M'];
}

/** Three figures and a size: 12.3k, 4.56M. */
export function short(value: number): string {
  const [scaled, letter] = scale(value);
  const size = Math.abs(scaled);
  return scaled.toFixed(!letter || size >= 99.95 ? 0 : size >= 9.995 ? 1 : 2) + letter;
}

/** The same for an axis, without the zeros: 50k, 1.5M. */
export function tick(value: number): string {
  const [scaled, letter] = scale(value);
  return Number(scaled.toFixed(2)) + letter;
}

export const count = (value: number) => Math.round(value).toLocaleString('en-US');

/** A signed difference: +0.8%, −14%. */
export function change(share: number): string {
  const size = Math.abs(share * 100);
  const text = size.toFixed(size < 9.95 ? 1 : 0);
  return Number(text) === 0 ? '0%' : `${share > 0 ? '+' : '−'}${text}%`;
}

export const rate = (share: number) => `${(share * 100).toFixed(1)}%`;

const oslo = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', ...options });
  return (unixSeconds: number) => formatter.format(new Date(unixSeconds * 1000));
};
export const dayName = oslo({ day: 'numeric', month: 'short', year: 'numeric' });
export const clock = oslo({ hour: '2-digit', minute: '2-digit' });
const inMonth = (format: (at: number) => string) => (month: string) => format(Date.parse(`${month}-15T12:00:00Z`) / 1000);
/** `2027-01` as Jan 2027. */
export const monthName = inMonth(oslo({ month: 'short', year: 'numeric' }));
const plain = inMonth(oslo({ month: 'short' }));
const withYear = inMonth(oslo({ month: 'short', year: '2-digit' }));
/** For an axis: Feb, and Jan 27 where a year begins. */
export const axisMonth = (month: string) => (month.endsWith('-01') ? withYear : plain)(month);
