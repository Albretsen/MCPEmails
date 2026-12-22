import { createHash } from 'node:crypto';
import { MobileError, mobileContext, type MobileContext } from '@/lib/mobile/auth';
import { EMPTY_TICKET_CONTEXT, type TicketApp } from '@/lib/support/context';
import { sendSupportTicketEmail } from '@/lib/support/emails';
import { FORM_MIN_FILL_MS, issueSupportFormToken } from '@/lib/support/form-token';
import { clientIp, hashSupportIp } from '@/lib/support/ip';
import { createSupabaseTicketStore, submitSupportTicket, type TicketDeps } from '@/lib/support/tickets';
import { readBody } from '../settings/handler';

const headers = { 'X-MCPEmails-Mobile': 'settings-v1', 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Only what the form tells the person we attach. Anything else is dropped. */
function appDetails(value: unknown): TicketApp {
  const { version, platform, os } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const text = (field: unknown) => typeof field === 'string' && /^[\w.() -]{1,32}$/.test(field) ? field : null;
  return { version: text(version), platform: platform === 'ios' || platform === 'android' ? platform : null, os: text(os) };
}

/** The app has no subject field. Support reads the first line instead. */
function subjectOf(message: unknown): string {
  const line = typeof message === 'string'
    ? message.split(/[\r\n]+/).map(part => part.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim()).find(Boolean) ?? '' : '';
  if (line.length <= 100) return line || 'Message from the app';
  let short = '';
  for (const letter of line) {
    if (short.length + letter.length > 99) break;
    short += letter;
  }
  return short.trimEnd() + '…';
}

/**
 * The row's own id, from the account and the id the app gives each message. A
 * second copy of the same message hits the primary key, even in parallel, and
 * no one can guess or claim a row from another account.
 */
function ticketId(userId: string, messageId: string): string {
  const hex = createHash('sha256').update(userId + '\n' + messageId.toLowerCase()).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), 'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

async function filed({ db, userId }: MobileContext, id: string): Promise<string | null> {
  const { data } = await db.from('support_tickets').select('ref').eq('id', id).eq('user_id', userId).maybeSingle();
  return data?.ref ?? null;
}

/** The isolated test account runs the whole flow and stores and sends nothing. */
const inert: Pick<TicketDeps, 'store' | 'sendTicket'> = {
  store: { count: async () => 0, insert: async () => ({ id: 'test', ref: 'MCPE-TEST' }), markSent: async () => {} },
  sendTicket: async () => true,
};

export async function POST(request: Request) {
  try {
    const ctx = await mobileContext(request);
    const body = await readBody(request, 64 * 1024) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || typeof body.id !== 'string' || !uuid.test(body.id)) throw new MobileError(400);
    const reply = (reference: string) =>
      Response.json({ user: { id: ctx.userId }, workspaceId: ctx.workspaceId, reference }, { headers });
    const id = ticketId(ctx.userId, body.id);
    // Before the rate limit: a retry after a lost answer is not a new message.
    const earlier = ctx.fixture ? null : await filed(ctx, id);
    if (earlier) return reply(earlier);

    const store = createSupabaseTicketStore(ctx.db);
    const now = Date.now();
    const { status, body: outcome } = await submitSupportTicket({
      // The verified session replaces the web form's bot check, so the
      // server signs the form token itself.
      rawBody: JSON.stringify({
        category: body.topic, subject: subjectOf(body.message), message: body.message,
        from: 'mobile-app', formToken: issueSupportFormToken(now - FORM_MIN_FILL_MS),
      }),
      user: { id: ctx.userId, email: ctx.email },
      ipHash: hashSupportIp(clientIp(request.headers)),
    }, {
      store: { ...store, insert: row => { const own = { ...row, id }; return store.insert(own); } },
      sendTicket: sendSupportTicketEmail,
      ...(ctx.fixture ? inert : {}),
      loadContext: async () => ({ ...EMPTY_TICKET_CONTEXT, app: appDetails(body.app) }),
      now: () => now,
    });
    if (outcome.ok && outcome.ref) return reply(outcome.ref);
    // Lost a race against the same message: the other copy filed it.
    const winner = status === 500 && !ctx.fixture ? await filed(ctx, id) : null;
    if (winner) return reply(winner);
    const error = outcome.ok ? 'server_error' : outcome.error;
    // A token we signed ourselves can only fail when the server is misconfigured.
    const broken = status === 500 || error === 'invalid_form_token' || error === 'server_error';
    return Response.json({ error }, { headers, status: broken ? 503 : status });
  } catch (error) {
    return Response.json({ error: 'unavailable' }, { headers, status: error instanceof MobileError ? error.status : 503 });
  }
}
