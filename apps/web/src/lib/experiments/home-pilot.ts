import { isStaging } from '@/lib/env/app-env';
import { getExperimentSubjectId, getOwnerOverrides } from './request';
import { createExperimentStore } from './store';
import { hashUnit } from './bucketing';

export const HOME_KEY = 'homepage_air_v1';

// Frozen split. A different allocation requires a new cohort key.
// Only the visibility POST persists the assignment, never a prefetch.
export async function homePilot() {
  if (isStaging() || process.env.AIR_HOME_PILOT !== 'enabled') return null;
  try {
    const subject = await getExperimentSubjectId();
    if (!subject || (await getOwnerOverrides())[HOME_KEY]) return null;
    const test = await createExperimentStore().getExperiment(HOME_KEY);
    if (test?.status !== 'running' || test.variants.length !== 2) return null;
    const [control, air] = test.variants;
    if (control.id !== 'control' || control.weight !== 90 || air.id !== 'air' || air.weight !== 10)
      return null;
    return { subject, arm: hashUnit(subject, HOME_KEY) < 0.9 ? 'control' : 'air' };
  } catch {
    console.error('[home-pilot] unavailable, serving original');
    return null;
  }
}
