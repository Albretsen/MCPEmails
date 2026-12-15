import { cache } from 'react';
import { cookies } from 'next/headers';
import { isStaging } from '@/lib/env/app-env';
import { createExperimentStore } from './store.ts';
import { hashUnit } from './bucketing.ts';
import { getExperimentSubjectId, getOwnerOverrides } from './request.ts';

export const JOURNEY_KEY = 'air_journey_v1';
export const DASHBOARD_KEY = 'air_dashboard_v1';

function validArm(value?: string) {
  return value === 'air' || value === 'control' ? value : null;
}

const preferences = cache(async () => {
  const [jar, overrides] = await Promise.all([cookies(), getOwnerOverrides()]);
  return {
    journey: validArm(jar.get(JOURNEY_KEY)?.value) ?? validArm(overrides[JOURNEY_KEY]),
    dashboard: validArm(jar.get(DASHBOARD_KEY)?.value) ?? validArm(overrides[DASHBOARD_KEY]),
  };
});

// Frozen cohorts. Pausing in Growth or changing the allocation returns
// unpinned traffic to Original. The store already has a 30s read cache.
async function running(key: string) {
  try {
    const test = await createExperimentStore().getExperiment(key);
    if (test?.status !== 'running' || test.variants.length !== 2) return false;
    const [control, air] = test.variants;
    return control.id === 'control' && control.weight === 50 && air.id === 'air' && air.weight === 50;
  } catch {
    console.error('[air] experiment unavailable', key);
    return false;
  }
}

export const journeyDecision = cache(async () => {
  const original = { air: false, subject: null };
  if (!isStaging()) return original;
  const { journey, dashboard } = await preferences();
  if (journey) return { air: journey === 'air', subject: null };
  const subject = await getExperimentSubjectId();
  if (!subject || !await running(JOURNEY_KEY)) return original;
  return {
    air: hashUnit(subject, JOURNEY_KEY) >= 0.5,
    subject: dashboard ? null : subject,
  };
});

export async function airJourney() {
  return (await journeyDecision()).air;
}

export const dashboardDecision = cache(async (workspaceId: string | null | undefined) => {
  const original = { air: false, measure: false };
  if (!isStaging()) return original;
  const { dashboard, journey } = await preferences();
  if (dashboard) return { air: dashboard === 'air', measure: false };
  if (!workspaceId || !await running(DASHBOARD_KEY)) return original;
  return { air: hashUnit(workspaceId, DASHBOARD_KEY) >= 0.5, measure: !journey };
});
