import {
  connectRequestFor, detectFromAddress, detectionForChoice, INBOX_KINDS, isCompleteAddress,
  type InboxDetection, type ManualServers,
} from '../../../web/src/lib/onboarding/inbox-detect.ts';
import { passwordForSubmit } from '../../../web/src/lib/onboarding/app-password-format.ts';
import { isAppData } from '../settings/contract.ts';
import type { Access } from '../auth/Account.ts';

export type { InboxDetection, ManualServers };
export const failures = {
  password: 'Your provider rejected the password. Check the sign-in name and get a new app password if needed.',
  settings: 'Check your server names, ports and password. Make sure IMAP is enabled for this mailbox.',
  conflict: 'This inbox is already connected. Check the account and connection method.',
  permission: 'Ask a workspace administrator to connect this inbox.',
  limit: 'Your workspace has reached its inbox limit. Ask an administrator for help.',
  rate: 'Too many attempts. Please wait before trying again.',
  microsoft: 'We couldn’t confirm this inbox. Choose the same address when Microsoft asks you to sign in.',
  unavailable: 'We couldn’t confirm the connection. Check your inbox list before trying again.',
};
type Issue = keyof typeof failures;

export function address(value: string) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^@\s<>]+@[^@\s]+$/.test(email) && isCompleteAddress(email) ? email : '';
}

export function serversValid(servers: ManualServers, readOnly: boolean) {
  const valid = (host: string, port: number) => /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host.trim()) &&
    Number.isInteger(port) && port > 0 && port < 65536;
  return valid(servers.imapHost, servers.imapPort) && (readOnly || valid(servers.smtpHost, servers.smtpPort));
}

type Reply = {
  user: { id: string }; workspaceId: string; connected?: true; issue?: Issue; detection?: InboxDetection;
};

export function inboxConnection(request: Access['request'], id: string, workspaceId: string, signal: AbortSignal) {
  async function call(body: object) {
    if (signal.aborted) throw Error('Canceled');
    const reply = await request<Reply>('/inbox', { method: 'POST', body: { ...body, workspaceId }, signal });
    if (signal.aborted || reply.user.id !== id || reply.workspaceId !== workspaceId) throw Error('Account changed');
    return reply;
  }
  return {
    async discover(value: string) {
      const email = address(value);
      if (!email) throw Error('Invalid address');
      const known = detectFromAddress(email);
      if (known) return known;
      const { detection } = await call({ action: 'detect', domain: email.split('@')[1] });
      if (!detection || !INBOX_KINDS.includes(detection.kind)) throw Error('Invalid provider');
      return detection;
    },
    async connect(detection: InboxDetection, value: string, secret: string, readOnly: boolean, manual?: ManualServers): Promise<Issue | null> {
      const email = address(value);
      if (!email || !secret.trim() || (manual && !serversValid(manual, readOnly))) return 'settings';
      const input = connectRequestFor({
        email, password: passwordForSubmit(detection.kind, secret), readOnly, manual,
        detection: manual ? detectionForChoice('imap', email, null) : detection,
      });
      if (!input) return 'settings';
      const reply = await call({ action: 'connect', ...input });
      if (reply.connected === true) return null;
      return reply.issue && Object.hasOwn(failures, reply.issue) ? reply.issue : 'unavailable';
    },
    async verifyMicrosoft(value: string) {
      const current = await request<unknown>('/settings', { signal });
      return !signal.aborted && isAppData(current) && current.user.id === id && current.workspaceId === workspaceId &&
        current.mailboxes.some(box => box.status === 'active' && box.provider === 'outlook' && box.email.toLowerCase() === address(value));
    },
  };
}
