import { t } from '../i18n/index.ts';
import { AppState, Platform } from 'react-native';
import type { connectPreview } from './transportClient';
import type { PreviewDecision } from './transportProtocol';

const preview: typeof import('./transportClient') | null = __DEV__ ? require('./transportClient') : null;

export type { PreviewDecision } from './transportProtocol';

let current: ReturnType<typeof connectPreview> | null = null;

// Mounted only in the guest example flow. The loopback service is optional.
export function subscribeToPreviewRequests(
  onRequest: (id: string) => void,
  onDecision?: (id: string, decision: PreviewDecision) => void,
) {
  if (!preview || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return () => {};
  const client = preview.connectPreview(Platform.OS, preview.port, onRequest, onDecision);
  current = client;
  const update = (state: string) => { if (state !== 'inactive') client.setActive(state === 'active'); };
  const subscription = AppState.addEventListener('change', update);
  update(AppState.currentState ?? 'active');
  return () => {
    subscription.remove();
    client.setActive(false);
    if (current === client) current = null;
  };
}

export async function publishPreviewDecision(id: string, decision: PreviewDecision) {
  if (!__DEV__ || !current) throw new Error(t('No active sample computer.'));
  return current.decide(id, decision);
}
