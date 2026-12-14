// Short-lived sealed continuation for Google's form elicitation. The browser
// never receives plaintext requestState. Only a digest reaches the replay guard.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { GmailAgentOperator, GmailAgentSession } from '@/lib/oauth/gmail-agent';

export type Binding = { operator: GmailAgentOperator; session: GmailAgentSession; plan: string };
const lifetime = 120_000;
const limit = 4096;

function material({ operator, session, plan }: Binding) {
  const secret = process.env.GMAIL_AGENT_CLIENT_SECRET;
  if (!secret) throw new Error('Missing approval configuration');
  const key = Buffer.from(hkdfSync('sha256', secret, session.accessToken, 'gmail-agent/approval/v1', 32));
  const aad = Buffer.from(JSON.stringify([
    process.env.GMAIL_AGENT_CLIENT_ID, operator.userId, operator.sessionId,
    operator.email, session.csrf, session.scope, plan,
  ]));
  return { key, aad };
}

export function issueTicket(binding: Binding, requestState: string, choices: string[]) {
  const { key, aad } = material(binding);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const expires = Math.min(Date.now() + lifetime, binding.session.expiresAt);
  const body = Buffer.concat([cipher.update(JSON.stringify({ requestState, choices, expires })), cipher.final()]);
  const ticket = Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  return ticket.length <= limit ? ticket : null;
}

export function readTicket(binding: Binding, ticket: string, choice: string) {
  if ((choice !== 'ALLOW_ONCE' && choice !== 'DENY_ONCE') || ticket.length > limit ||
      !/^[\w-]+$/.test(ticket)) return null;
  try {
    const bytes = Buffer.from(ticket, 'base64url');
    if (bytes.toString('base64url') !== ticket) return null;
    const { key, aad } = material(binding);
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    cipher.setAAD(aad);
    cipher.setAuthTag(bytes.subarray(12, 28));
    const { requestState, choices, expires } = JSON.parse(
      Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
    if (!Number.isSafeInteger(expires) || expires <= Date.now() || !choices.includes(choice)) return null;
    const digest = createHash('sha256').update(bytes).digest('hex');
    return { digest, resume: { requestState: requestState as string, choice } };
  } catch {
    return null;
  }
}

// A result receipt authorizes only the exact screened count. It is not a
// Google approval. Bind it to the request, login and temporary grant. The
// database independently enforces one decision per request.
export function issueReceipt(binding: Binding, count: number) {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid count');
  return issueTicket({ ...binding, plan: 'result/v1/' + binding.plan }, String(count), ['ALLOW_ONCE']);
}

export function readReceipt(binding: Binding, receipt: string) {
  if (receipt.length > 1024) return null;
  const decoded = readTicket({ ...binding, plan: 'result/v1/' + binding.plan }, receipt, 'ALLOW_ONCE');
  if (!decoded) return null;
  const count = Number(decoded.resume.requestState);
  return Number.isSafeInteger(count) && count >= 0 && String(count) === decoded.resume.requestState ? count : null;
}
