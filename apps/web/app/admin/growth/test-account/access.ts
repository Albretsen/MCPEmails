export const operations = ['snapshot', 'profile', 'mailbox', 'notifications', 'arrival', 'failure', 'schedule', 'history', 'disconnect', 'restore', 'clear', 'reset'] as const;
export type Operation = typeof operations[number];

export type Snapshot = {
  name: string;
  workspace: string;
  pending: string[];
  failed: number;
  scheduled: number;
  inboxes: {
    inboxId: string; label: string; provider: string; address: string;
    status: string; policy: string; enabled: boolean; payloadMode: string;
    quietStart: number | null; quietEnd: number | null; quietTimezone: string | null;
  }[];
};
