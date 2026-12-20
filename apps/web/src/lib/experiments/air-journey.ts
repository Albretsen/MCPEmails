import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { isStaging } from '@/lib/env/app-env';
import { createExperimentStore } from './store.ts';
import { hashUnit } from './bucketing.ts';
import { getOwnerOverrides } from './request.ts';
import { HOME_KEY } from './home-decision.ts';
import { AIR_COOKIE, airSubject, norwayAir } from './air-preference.ts';

export const JOURNEY_KEY = HOME_KEY;
export const DASHBOARD_KEY = 'air_dashboard_v1';
export const PREVIEW_KEY = 'air_journey_v1';
export const siteEnabled = () => isStaging() || process.env.AIR_JOURNEY_RELEASE === 'enabled';

function validArm(value?: string) {
  return value === 'air' || value === 'control' ? value : null;
}

const preferences = cache(async () => {
  const [jar, overrides, requestHeaders] = await Promise.all([cookies(), getOwnerOverrides(), headers()]);
  return {
    journey: validArm(isStaging() ? jar.get(PREVIEW_KEY)?.value : undefined) ?? validArm(overrides[JOURNEY_KEY]),
    dashboard: validArm(isStaging() ? jar.get(DASHBOARD_KEY)?.value : undefined) ?? validArm(overrides[DASHBOARD_KEY]),
    norway: norwayAir(requestHeaders),
    raw: jar.get(AIR_COOKIE)?.value,
    signedIn: jar.getAll().some(({ name }) => /^sb-[^-]+-auth-token(?:\.\d+)?$/.test(name)),
  };
});

// The reused key must never mix the daily homepage pilot and the automatic cohort.
export const running = cache(async (key: string) => {
  try {
    const test = await createExperimentStore().getExperiment(key);
    if (test?.status !== 'running' || test.variants.length !== 2) return false;
    if (key === JOURNEY_KEY && test.name !== 'Air · Site journey') return false;
    const [control, air] = test.variants;
    return control.id === 'control' && control.weight === 50 && air.id === 'air' && air.weight === 50;
  } catch {
    console.error('[air] experiment unavailable', key);
    return false;
  }
});

export const journeyDecision = cache(async () => {
  const original = { air: false, subject: null };
  if (!siteEnabled()) return original;
  const { journey, dashboard, raw, signedIn, norway } = await preferences();
  if (isStaging() && journey) return { air: journey === 'air', subject: null };
  if (!await running(JOURNEY_KEY)) return original;
  if (journey) return { air: journey === 'air', subject: null };
  if (norway) return { air: true, subject: null };
  const subject = airSubject(raw);
  return {
    air: !!subject && hashUnit(subject, JOURNEY_KEY) >= 0.5,
    subject: dashboard || signedIn ? null : subject,
  };
});

// A signed-in return may complete an earlier anonymous journey. Never mint
// a subject or enroll someone just because they logged in.
export async function diagnosticSubject() {
  if (!siteEnabled()) return null;
  const { raw, norway, dashboard, journey } = await preferences();
  if (norway || dashboard || journey) return null;
  const subject = airSubject(raw);
  if (!subject || !await running(JOURNEY_KEY)) return null;
  return { subject_id: subject, arm: hashUnit(subject, JOURNEY_KEY) >= 0.5 ? 'air' : 'control' };
}

export const consentChoice = cache(async () => {
  if (!siteEnabled()) return null;
  const { journey, dashboard, raw, signedIn, norway } = await preferences();
  if (journey || dashboard || norway) return null;
  // Even a paused test must allow withdrawal.
  if (airSubject(raw)) return 'accepted' as const;
  if (signedIn || !process.env.EXPERIMENT_SUBJECT_SECRET || !await running(JOURNEY_KEY)) return null;
  return raw === 'declined' ? 'declined' as const : 'ask' as const;
});

export async function airJourney() {
  return (await journeyDecision()).air;
}

export const dashboardDecision = cache(async (workspaceId: string | null | undefined) => {
  const original = { air: false, measure: false };
  if (!isStaging() && process.env.AIR_DASHBOARD_RELEASE !== 'enabled') return original;
  const { dashboard, journey, norway } = await preferences();
  if (isStaging() && dashboard) return { air: dashboard === 'air', measure: false };
  if (!workspaceId || !await running(DASHBOARD_KEY)) return original;
  if (dashboard) return { air: dashboard === 'air', measure: false };
  if (norway) return { air: true, measure: false };
  return { air: hashUnit(workspaceId, DASHBOARD_KEY) >= 0.5, measure: !journey };
});
