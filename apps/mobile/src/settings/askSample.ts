import type { AppData, Policy } from './contract.ts';
import { sampleSettings } from './presentation.ts';

// Development previews of the "asks before sending" card. No account, no transport.
export const askSamples = ['ask', 'ask-one', 'ask-mixed', 'ask-locked', 'ask-paused', 'ask-fail'] as const;
export type AskSample = typeof askSamples[number];

export function askSample(sample: AskSample): AppData {
  const data = sampleSettings();
  const paused = sample === 'ask-paused';
  const box = (name: string, policy: Policy, canEdit = sample !== 'ask-locked') => ({
    ...data.mailboxes[0], id: name, displayName: undefined, email: name + '@example.com', policy, canEdit,
  });
  const sending = paused ? 'chat' : 'off';
  return {
    ...data, chatEnabled: !paused,
    mailboxes: sample === 'ask-one' ? [box('hello', 'off')] : [
      box('hello', sending), box('bookings', sending, sample !== 'ask-mixed' && sample !== 'ask-locked'), box('billing', 'dashboard'),
    ],
  };
}
