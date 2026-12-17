import { isStaging } from '@/lib/env/app-env';
import { getExperimentSubjectId, getOwnerOverrides } from './request';
import { createExperimentStore } from './store';
import { HOME_KEY, homeDecision } from './home-decision';

export { HOME_KEY };

// Frozen split. A different allocation requires a new cohort key.
// Only the visibility POST persists the assignment, never a prefetch.
export async function homePilot() {
  if (isStaging() || process.env.AIR_JOURNEY_RELEASE === 'enabled' || process.env.AIR_HOME_PILOT !== 'enabled') return null;
  try {
    const subject = await getExperimentSubjectId();
    const pin = (await getOwnerOverrides())[HOME_KEY];
    const test = await createExperimentStore().getExperiment(HOME_KEY);
    if (test?.status !== 'running' || test.name === 'Air · Site journey' || test.variants.length !== 2) return null;
    const [control, air] = test.variants;
    if (control.id !== 'control' || control.weight !== 50 || air.id !== 'air' || air.weight !== 50)
      return null;
    return homeDecision(subject, pin);
  } catch {
    console.error('[home-pilot] unavailable, serving original');
    return null;
  }
}
