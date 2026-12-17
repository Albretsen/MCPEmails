import { hashUnit } from './bucketing.ts';

export const HOME_KEY = 'homepage_air_night_v1';

// A pin selects the page but carries no subject for exposure or signup tracking.
export function homeDecision(subject: string | null, pin?: string) {
  if (pin === 'air' || pin === 'control') return { subject: null, arm: pin };
  if (!subject) return null;
  return { subject, arm: hashUnit(subject, HOME_KEY) < 0.5 ? 'control' : 'air' };
}
