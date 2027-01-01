/**
 * Reads what /admin/growth/projection compares: the original projection and the
 * daily record from the database, reality from the same Stripe reads the kiosk
 * uses. The real numbers live there and never in this repository.
 */

import { cache } from 'react';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { GROWTH_TAGS, cachedSection, type GrowthResult } from '../growth-queries';
import { fetchCashCollected, fetchFacts } from '../kiosk-revenue';
import { DAY, addMonths, osloDay, osloMonth } from './calendar';
import { buildBoard, type Before, type Board } from './compare';
import { customersFrom, measuredFrom, projectLive, type Customer, type Live, type Original, type People } from './live';

type Reality = { original: Original; live: Live; customers: Customer[]; people: People; totalCash: number; now: number };

const fetchOriginal = cache(() => cachedSection(['growth_projection'], GROWTH_TAGS.revenue, async () => {
  const { data } = await createServiceRoleClient().from('growth_projections')
    .select('payload').order('made_at', { ascending: false }).limit(1).maybeSingle().throwOnError();
  return (data?.payload ?? null) as unknown as Original | null;
}));

/** What a cached read found, or its error thrown. */
function found<T>(read: GrowthResult<T>): T {
  if (!read.ok) throw new Error(read.error);
  return read.data;
}

async function fetchReality(): Promise<Reality | null> {
  const original = found(await fetchOriginal());
  if (original === null) return null;
  const since = new Date(measuredFrom(original, Date.now() / 1000) * 1000).toISOString();
  const reads = await Promise.all([
    fetchFacts(),
    fetchCashCollected(),
    cachedSection(['growth_projection_people_v2', since], GROWTH_TAGS.revenue, async () => {
      const { data } = await createServiceRoleClient().rpc('growth_projection_people', {
        p_from: since, p_ages: original.assumptions.paying.ages,
      }).throwOnError();
      return data as unknown as People;
    }),
  ]);
  const now = Date.parse(reads[0].fetchedAt) / 1000;
  const last = addMonths(original.start.firstMonth, original.months);
  if (osloMonth(now) > last) throw new Error(`The projection ended with ${last}.`);

  const customers = customersFrom(found(reads[0]), now);
  const totalCash = found(reads[1]).allTimeMinor / 100;
  const people = found(reads[2]);
  const live = found(await cachedSection(
    ['growth_projection_live_v2', ...reads.map((read) => read.fetchedAt)], GROWTH_TAGS.revenue,
    () => projectLive(original, customers, people, totalCash, now)));
  return { original, live, customers, people, totalCash, now };
}

/** The board, or null where no projection is stored (staging, local). */
export async function fetchProjectionBoard(): Promise<Board | null> {
  const reality = await fetchReality();
  if (reality === null) return null;
  const days = () => createServiceRoleClient().from('growth_projection_days');
  const [{ data: rows }, { data: earlier }] = await Promise.all([
    days().select('day, mrr_usd, paying, cash_usd').order('day').limit(1_000).throwOnError(),
    days().select('day, live').lte('day', osloDay(reality.now - 7 * DAY)).not('live', 'is', null)
      .order('day', { ascending: false }).limit(1).maybeSingle().throwOnError(),
  ]);
  return buildBoard({
    ...reality,
    days: rows.map((row) => ({ day: row.day, mrr: row.mrr_usd, paying: row.paying, totalCash: row.cash_usd })),
    before: earlier && { day: earlier.day, ...(earlier.live as unknown as Omit<Before, 'day'>) },
  });
}

/** Writes how today stands. Run through the day, so the last one is how it ended. */
export async function recordToday(): Promise<void> {
  const reality = await fetchReality();
  if (reality === null) return;
  const { live, customers, totalCash, now } = reality;
  const paying = customers.filter((customer) => customer.ended === null);
  await createServiceRoleClient().from('growth_projection_days').upsert({
    day: osloDay(now), taken_at: new Date(now * 1000).toISOString(),
    mrr_usd: paying.reduce((total, customer) => total + customer.price, 0), paying: paying.length, cash_usd: totalCash,
    live: { mrr: live.projection.mrr, totalCash: live.projection.totalCash },
  }).throwOnError();
}
