import { timingSafeEqual } from 'node:crypto';
import { subscriptionSnapshot, subscriptionFacts } from '@/lib/analytics/kiosk-revenue';
import { summarizeSubscriptions } from '@/lib/analytics/revenue-math';
import { evaluate, compose, type Inputs } from '@/lib/monitoring/business-watch';
import { watchStore, type Snapshot } from '@/lib/monitoring/watch-store';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

async function billing(stop: number) {
  const { subscriptions, options } = await subscriptionSnapshot();
  const facts = subscriptions.map(s => subscriptionFacts(s, options)).filter(s => s.createdAt < stop);
  const summary = summarizeSubscriptions(facts, { nowSeconds: stop - 1, windowDays: 7 });
  const replies = subscriptions.filter(s => s.canceled_at && s.canceled_at >= stop - 604800 &&
    s.canceled_at < stop && s.cancellation_details?.feedback);
  return { lost: summary.churnedMrrMinor, added: summary.newMrrMinor, feedback: replies.length,
    switches: replies.filter(s => s.cancellation_details?.feedback === 'switched_service').map(s => s.id) };
}

async function send(day: string, message: string) {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.OUTAGE_ALERT_TO?.trim();
  if (!key || !to) throw Error('Missing alert configuration');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': 'business-watch-' + day },
    body: JSON.stringify({ from: process.env.OUTAGE_ALERT_FROM ?? process.env.BILLING_EMAIL_FROM ?? 'MCPEmails <hello@mcpemails.com>',
      to: [to], subject: 'MCPEmails · ' + (message.includes('Urgent ·') ? 'Urgent' : 'Early warning') + ' · ' + day,
      text: message }),
  });
  if (!res.ok) throw Error('Alert provider HTTP ' + res.status);
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + secret);
  if (process.env.VERCEL_ENV !== 'production' || !secret || secret.length < 16 ||
    given.length !== expected.length || !timingSafeEqual(given, expected)) return new Response(null, { status: 401 });
  // Like outage-watch: this alert goes past the staging recipient list, straight to the owner.
  if (process.env.APP_ENV === 'staging') return Response.json({ skipped: 'staging' });
  // Allow overnight activity rollups to finish. Retry pending deliveries every 5 minutes.
  const now = new Date();
  if (now.getUTCHours() < 6) return new Response(null, { status: 204 });
  const day = now.toISOString().slice(0, 10);
  const db = watchStore();
  try {
    const { data } = await db.from('business_watch').select('*').order('day', { ascending: false }).limit(1).throwOnError();
    let row = data?.[0] as Snapshot | undefined;
    if (row?.day !== day) {
      const { data: inputs } = await db.rpc('business_watch_inputs', { cutoff: day }).throwOnError();
      const money = await billing(Date.parse(day) / 1000).catch(() => null);
      if (!money && now.getUTCHours() < 7) throw Error('Retry billing');
      const signals = evaluate(inputs as Inputs, money);
      const message = compose(signals, row?.signals ?? [], day);
      const saved = await db.from('business_watch').insert({ day, signals, message }).select().single().throwOnError();
      row = saved.data as Snapshot;
    }
    if (row.message && !row.delivered_at) {
      await send(day, row.message);
      await db.from('business_watch').update({ delivered_at: new Date().toISOString() }).eq('day', day).throwOnError();
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('[business-watch]', error instanceof Error ? error.message : 'Snapshot failed');
    return new Response(null, { status: 503 });
  }
}
