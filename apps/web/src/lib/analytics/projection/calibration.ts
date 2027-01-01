import type { Assumptions } from './model.ts';

type Counts = { exposed: number; paid: number };
export type Acquisition = {
  /** Signups by first workspace source over the last four complete weeks. */
  mix: Record<string, number>;
  /** One row per completed age interval, conditional on entering it unpaid. */
  bands: Record<string, Counts>[];
};

export function holiday(day: string): boolean {
  const date = day.slice(5);
  return date >= '12-24' || date <= '01-01';
}

/**
 * Estimate each conditional probability separately. A recent signup can
 * inform the first day without becoming a failure at day 28. Pool sparse
 * channels toward the overall rate and use the current channel mix, since
 * the stored growth curves have no reliable mapping to source names.
 */
export function fitConversion(paying: Assumptions['paying'], { mix, bands }: Acquisition) {
  const total = Object.values(mix).reduce((a, b) => a + b, 0);
  let seen = 0;
  const rates = paying.rates.map((rate, i) => {
    const width = paying.ages[i + 1] - paying.ages[i];
    const prior = -Math.expm1(-rate * width * paying.level);
    const band = bands[i] ?? {};
    let exposed = 0;
    let paid = 0;
    for (const row of Object.values(band)) {
      exposed += row.exposed;
      paid += row.paid;
    }
    seen += paid;
    // Prior weights in expected conversions, so rare late conversions
    // need evidence too. These are smoothing choices, not business metrics.
    const strength = 20 / Math.max(prior, 0.001);
    const pooled = (paid + strength * prior) / (exposed + strength);
    const weight = 10 / Math.max(pooled, 0.001);
    let probability = 0;
    for (const [source, count] of Object.entries(mix)) {
      const row = band[source];
      const chance = row ? (row.paid + weight * pooled) / (row.exposed + weight) : pooled;
      if (total) probability += (count / total) * chance;
    }
    if (!total) probability = pooled;
    return -Math.log1p(-Math.min(probability, 1 - Number.EPSILON)) / width;
  });
  // Today's fitted curve already reflects changes in customer quality.
  return { paying: { ...paying, rates, level: 1, drift: 0 }, seen };
}

/** Live only. Keep today's plan prices and retention unless actual data changes them. */
export function steadyPrices(a: Assumptions): Assumptions {
  return {
    ...a,
    price: { ...a.price, drift: 0 },
    upgrades: { ...a.upgrades, early: 0, later: 0 },
    cancel: { ...a.cancel, improvement: 0 },
  };
}
