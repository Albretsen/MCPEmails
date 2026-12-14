import { NextResponse, type NextRequest } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { getGmailAgentOperator, readGmailAgentSession, clearGmailAgentSession, validGmailAgentPost } from '@/lib/oauth/gmail-agent';
import { pendingRequest, requestIdPattern, settleRequest } from './assistant.ts';
import { issueReceipt, issueTicket, readTicket } from './ticket.ts';
import { readPlanKey, runGmailAgentOperation } from '@/lib/gmail-agent';
import { workloadForRequest } from './workload.ts';

export const maxDuration = 90;
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };
const json = (value: object, status = 200) => NextResponse.json(value, { headers, status });
const unavailable = () => json({ code: 'unavailable' }, 404);

export async function GET(request: NextRequest) {
  const operator = await getGmailAgentOperator(request);
  if (!operator) return unavailable();
  const session = readGmailAgentSession(request, operator);
  return json({ email: operator.email, csrf: session?.csrf, expiresAt: session?.expiresAt });
}

// Next can wrap an empty POST in a ReadableStream even without a body.
async function hasPayload(request: Request) {
  if (!request.body) return false;
  const reader = request.body.getReader();
  try {
    const { done } = await reader.read();
    if (!done) await reader.cancel();
    return !done;
  } catch {
    return true;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest) {
  const operator = await getGmailAgentOperator(request);
  if (!operator) return unavailable();
  const session = readGmailAgentSession(request, operator);
  if (!session || !validGmailAgentPost(request, session)) return json({ code: 'expired' }, 403);
  const action = request.headers.get('x-gmail-agent-action');
  if (action === 'disconnect') {
    const response = json({ ok: true });
    clearGmailAgentSession(response);
    return response;
  }
  const requestId = request.headers.get('x-gmail-agent-request');
  const receipt = request.headers.get('x-gmail-agent-receipt');
  const invalid = () => json({ code: 'invalid' }, 400);
  if (requestId !== null && !requestIdPattern.test(requestId)) return invalid();
  if (action === 'share' || action === 'decline') {
    if (!requestId || (action === 'share' ? !receipt : receipt !== null) ||
        request.headers.has('x-gmail-agent-ticket') || request.headers.has('x-gmail-agent-choice') ||
        request.headers.get('x-gmail-agent-confirm') !== 'approve-' + action || await hasPayload(request)) return invalid();
    try {
      const ok = await settleRequest({ operator, session, plan: requestId }, receipt);
      return ok ? json({ ok: true, code: action === 'share' ? 'shared' : 'declined' }) : unavailable();
    } catch {
      return unavailable();
    }
  }
  // Only the original synthetic lookups and label count support sharing.
  // Keep the real inbox check owner-only, even with a valid review ID.
  if (receipt !== null || (requestId && action !== 'search' && action !== 'threads' && action !== 'labels')) return invalid();
  // No arbitrary message text, mailbox, tool arguments or approval tokens.
  if ((action !== 'search' && action !== 'create' && action !== 'threads' && action !== 'labels' && action !== 'unread') || await hasPayload(request) ||
      request.headers.get('x-gmail-agent-confirm') !== 'approve-' + action) {
    return json({ code: 'invalid' }, 400);
  }
  try {
    const plan = readPlanKey(action);
    const binding = { operator, session, plan: requestId ? JSON.stringify([plan, requestId]) : plan };
    const ticket = request.headers.get('x-gmail-agent-ticket');
    const choice = request.headers.get('x-gmail-agent-choice');
    const decision = ticket && choice ? readTicket(binding, ticket, choice) : null;
    if ((ticket !== null || choice !== null) && !decision) return json({ code: 'invalid' }, 400);
    // One atomic reservation spans the initial call (90s), a Google form
    // (120s), its single permitted continuation (90s), and 60s of margin.
    // A sealed decision can only originate inside that reservation. It
    // consumes its own single-use key below, even on denial or failure.
    if (!decision || action !== 'create') {
      const { data, error } = await createServiceRoleClient().rpc('rate_limit_check', {
        p_key: 'gmail-agent:' + action + ':' + operator.userId,
        p_max_count: action === 'create' ? 1 : 10,
        p_window_ms: action === 'create' ? 360000 : 60000,
      });
      if (error || data !== true) return json({ code: 'rate_limited' }, 429);
    }
    if (requestId && !await pendingRequest(operator.userId, requestId, action)) return unavailable();
    if (decision) {
      // Consume before contacting Google, even on denial or network failure.
      const used = await createServiceRoleClient().rpc('rate_limit_check', {
        p_key: 'gmail-agent:approval:' + decision.digest, p_max_count: 1, p_window_ms: 300000,
      });
      if (used.error || used.data !== true) return json({ code: 'invalid' }, 409);
    }
    // This temporary grant belongs only to the operator. It is never linked
    // to a shared workspace, stored inbox, or the normal mailbox router.
    const context = { workspaceId: 'staging-owner', userId: operator.userId, inboxId: 'temporary-owner' };
    async function stillAuthorized() {
      const current = await getGmailAgentOperator(request);
      return !!current && !!operator && !!session && current.userId === operator.userId &&
        current.sessionId === operator.sessionId && current.email === operator.email &&
        validGmailAgentPost(request, session) && session.expiresAt > Date.now();
    }
    const result = await runGmailAgentOperation({
      elicitation: { resume: decision?.resume },
      operation: action, approved: true, context,
      beforeWrite: async () => action === 'create' && await stillAuthorized() &&
        (!decision || !!readTicket(binding, ticket!, choice!)),
      authorize: async () => await stillAuthorized() ? {
        ...context, agentic: true, scope: session.scope, expiresAt: session.expiresAt, accessToken: session.accessToken,
      } : null,
      location: 'europe-west4', template: 'mcpemails-staging-gmail',
      getWorkloadToken: workloadForRequest(),
    });
    if (result.code === 'input_required') {
      if (decision || (action === 'create' && result.form.tool !== 'create_draft')) return json({ code: 'approval_required' }, 403);
      const sealed = issueTicket(binding, result.requestState, result.form.choices.map(c => c.value));
      if (!sealed) return json({ code: 'approval_required' }, 403);
      return json({ ok: false, code: result.code, form: result.form, ticket: sealed });
    }
    if (action === 'unread' && result.ok && !await stillAuthorized()) return unavailable();
    if (requestId && result.ok) {
      if (result.code !== (action === 'search' ? 'searched' : action) || !await stillAuthorized()) return unavailable();
      const sealed = issueReceipt({ operator, session, plan: requestId }, result.count);
      return sealed ? json({ ...result, receipt: sealed }) : unavailable();
    }
    return json(result);
  } catch {
    return json({ code: action === 'create' ? 'write_unconfirmed' : 'unavailable' }, 503);
  }
}
