// A single fictional account. Neither peer receives addresses, user tokens,
// message content, nor commands capable of delivering email.
export const port = 55472;
export const host = '127.0.0.1';
export const path = '/preview/studio-demo';
export const protocol = 'attention-sample-v1';
export const ids = Array.from({ length: 8 }, (_, index) => 'desktop-' + (index + 1));
export const decisions = ['approved', 'rejected', 'scheduled'] as const;
export type PreviewDecision = typeof decisions[number];
export type Device = 'ios' | 'android';

export function isDecision(value: string): value is PreviewDecision {
  return decisions.some(decision => decision === value);
}

export function decodeSnapshot(message: string) {
  if (!message.startsWith('snapshot:')) return null;
  const rows = message.slice('snapshot:'.length).split(',');
  return rows.length === ids.length && rows.every(value =>
    value === '-' || value === 'pending' || isDecision(value)) ? rows : null;
}
