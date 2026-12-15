// Integer tick intervals keep low counts legible. Round up only as far as
// the next useful gridline, even with a single very busy day.
export function usageScale(peak) {
  const target = Math.max(1, peak / 4);
  const unit = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].map(n => n * unit).find(n => n >= target && Number.isInteger(n));
  const intervals = Math.max(1, Math.ceil(peak / step));
  return Array.from({ length: intervals + 1 }, (_, index) => (intervals - index) * step);
}

export function dayAtFraction(fraction, length) {
  return Math.max(0, Math.min(length - 1, Math.floor(fraction * length)));
}

export function usageRanges(length) {
  return [...[7, 30, 90].filter(days => days < length), length];
}
