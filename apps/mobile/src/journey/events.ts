import { t } from '../i18n/index.ts';
import { Platform } from 'react-native';
import { fetch } from 'expo/fetch';
import { webOrigin, isHosted } from '../auth/deployment';
import { environment } from '../auth/providers';
import { createJourney, prompts } from './funnel';

export const available = process.env.EXPO_PUBLIC_SETUP_METRICS === 'enabled' &&
  isHosted(environment) && (Platform.OS === 'ios' || Platform.OS === 'android');
const pending = new Set<AbortController>();
const journey = createJourney(Platform.OS === 'ios' ? 'ios' : 'android', body => {
  if (!available) return;
  const controller = new AbortController();
  pending.add(controller);
  const timer = setTimeout(() => controller.abort(), 5000);
  void fetch(webOrigin + '/api/mobile/metrics', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    credentials: 'omit', redirect: 'error', body: JSON.stringify(body), signal: controller.signal,
  }).catch(() => {}).finally(() => { clearTimeout(timer); pending.delete(controller); });
});
const listeners = new Set<() => void>();
export function observeChoice(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setChoice(value: boolean) {
  if (!value) for (const request of pending) request.abort();
  journey.allow(available && value);
  listeners.forEach(fn => fn());
}
export function clearJourney() {
  setChoice(false);
  journey.reset();
}
export const sharing = journey.enabled;
export const selectGoal = journey.select;
export const recordStep = journey.step;
export const recordConnections = journey.connected;
export function chosenPrompt() {
  const goal = journey.goal();
  return goal && t(prompts[goal]);
}
