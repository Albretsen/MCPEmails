export type Inbox = { id: string; email: string };
export type Message = { id: string; subject: string; from: string; recipient: string; sourceHash: string; date?: string };
export type Actor = { userId: string; workspaceId: string };
export type Job = {
  id: string;
  inboxId: string;
  agent: string;
  reference: string | null;
  state: 'ready' | 'working' | 'completed' | 'canceled' | 'failed' | 'uncertain' | 'expired';
  createdAt: string;
  expiresAt: string;
};
