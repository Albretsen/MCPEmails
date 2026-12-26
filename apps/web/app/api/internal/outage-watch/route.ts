/**
 * GET /api/internal/outage-watch
 *
 * Runs every minute from the `outage-watch` schedule in vercel.json. Probes
 * production Supabase from Vercel and emails the owner when it stops
 * answering, when it recovers, and when memory, disk or disk I/O run high.
 * Every rule is in src/lib/monitoring/outage-watch.ts, including why nothing
 * here depends on Supabase to send the alert.
 *
 * AUTH. `Authorization: Bearer <CRON_SECRET>`, which Vercel's scheduler sends.
 *
 * ?test_email=1  sends one clearly labelled test email and changes no state,
 *                to prove delivery end to end after a deploy or key change.
 *
 * ENV.
 *   OUTAGE_ALERT_TO   Recipient. Unset: probe and log, send nothing. Set only on
 *                     the production project, so staging never emails.
 *   OUTAGE_ALERT_FROM Sender. Default BILLING_EMAIL_FROM, then hello@.
 *   OUTAGE_WATCH_IO_BASELINE_MBPS / _IOPS  Disk I/O baseline of the compute size.
 */

import { timingSafeEqual } from 'node:crypto';
import { getCache } from '@vercel/functions';
import {
  DEFAULT_IO_BASELINE,
  EMPTY_STATE,
  PROBE_TIMEOUT_MS,
  RETRY_DELAY_MS,
  composeAlert,
  decide,
  mailProbeOk,
  osloTime,
  parseResources,
  parseState,
  type Alert,
  type ProbeName,
  type ProbeResult,
  type Resources,
  type WatchState,
} from '@/lib/monitoring/outage-watch';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const STATE_KEY = 'state-v1';
const STATE_TTL_SECONDS = 2 * 24 * 60 * 60;
const SEND_TIMEOUT_MS = 10_000;
const DEFAULT_FROM = 'MCPEmails <hello@mcpemails.com>';

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get('authorization') ?? '';
  if (!secret || secret.length < 16) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function probeOnce(name: ProbeName, url: string, key: string): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const target =
      name === 'database' ? `${url}/rest/v1/workspaces?select=id&limit=1` : `${url}/auth/v1/health`;
    const headers: Record<string, string> = { apikey: key };
    if (name === 'database') headers.authorization = `Bearer ${key}`;
    const res = await fetch(target, { headers, signal: AbortSignal.timeout(PROBE_TIMEOUT_MS), cache: 'no-store' });
    await res.body?.cancel().catch(() => undefined);
    const ms = Date.now() - started;
    if (res.ok) return { name, ok: true, detail: `HTTP ${res.status} in ${ms} ms` };
    return { name, ok: false, detail: `HTTP ${res.status} after ${ms} ms` };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { name, ok: false, detail: timedOut ? `no answer within ${PROBE_TIMEOUT_MS / 1000} s` : 'connection failed' };
  }
}

/** Through the public URL, so the rewrite and its region pin are covered too. */
async function probeMailOnce(origin: string): Promise<ProbeResult> {
  const started = Date.now();
  try {
    const res = await fetch(`${origin}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: 'no-store',
    });
    await res.body?.cancel().catch(() => undefined);
    const ms = Date.now() - started;
    return { name: 'mail', ok: mailProbeOk(res.status), detail: `HTTP ${res.status} in ${ms} ms` };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { name: 'mail', ok: false, detail: timedOut ? `no answer within ${PROBE_TIMEOUT_MS / 1000} s` : 'connection failed' };
  }
}

/** Off until EU routing is on (docs/runbooks/eu-processing.md). */
async function probeMail(): Promise<ProbeResult | null> {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '');
  if (process.env.MCP_EU_ROUTING !== '1' || !origin) return null;
  const first = await probeMailOnce(origin);
  if (first.ok) return first;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return probeMailOnce(origin);
}

/** A probe fails only when both attempts, 5 s apart, fail. */
async function probe(name: ProbeName, url: string, key: string): Promise<ProbeResult> {
  const first = await probeOnce(name, url, key);
  if (first.ok) return first;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  return probeOnce(name, url, key);
}

async function readResources(url: string, key: string): Promise<Resources> {
  try {
    const res = await fetch(`${url}/customer/v1/privileged/metrics`, {
      headers: { authorization: `Basic ${Buffer.from(`service_role:${key}`).toString('base64')}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return parseResources(await res.text());
  } catch {
    return null;
  }
}

function ioBaseline() {
  const mbps = Number(process.env.OUTAGE_WATCH_IO_BASELINE_MBPS);
  const iops = Number(process.env.OUTAGE_WATCH_IO_BASELINE_IOPS);
  return {
    mbps: Number.isFinite(mbps) && mbps > 0 ? mbps : DEFAULT_IO_BASELINE.mbps,
    iops: Number.isFinite(iops) && iops > 0 ? iops : DEFAULT_IO_BASELINE.iops,
  };
}

/** Straight to Resend's REST API: no SDK wrapper, whose failure report writes to Supabase. */
async function send(alert: Alert, projectRef: string, now: number): Promise<boolean> {
  const { subject, text } = composeAlert(alert, projectRef, now);
  return sendRaw(subject, text, alert.kind);
}

async function sendRaw(subject: string, text: string, kind = 'test'): Promise<boolean> {
  const to = process.env.OUTAGE_ALERT_TO?.trim();
  const apiKey = process.env.RESEND_API_KEY;
  if (!to || !apiKey) {
    console.warn('[outage-watch] alert not sent: OUTAGE_ALERT_TO or RESEND_API_KEY unset', { kind });
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: process.env.OUTAGE_ALERT_FROM ?? process.env.BILLING_EMAIL_FROM ?? DEFAULT_FROM,
        to: [to],
        subject,
        text,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('[outage-watch] Resend refused the alert', { kind, status: res.status, body: (await res.text()).slice(0, 300) });
      return false;
    }
    return true;
  } catch (err) {
    console.error('[outage-watch] alert send failed', { kind, error: err instanceof Error ? err.name : 'unknown' });
    return false;
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) return new Response('Unauthorized', { status: 401 });
  // This out-of-band monitor uses a production alert channel outside our mail factory.
  if (process.env.APP_ENV === 'staging') return Response.json({ skipped: 'staging' });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return Response.json({ error: 'supabase_env_missing' }, { status: 500 });
  const projectRef = new URL(url).hostname.split('.')[0];

  if (new URL(request.url).searchParams.get('test_email') === '1') {
    const ok = await sendRaw(
      'TEST: MCPEmails outage alerts reach you',
      `This is a test of the production outage alert, sent at ${osloTime(Date.now())}.\nReal alerts come from the same sender with DOWN, RECOVERED or WARNING in the subject.`,
    );
    return Response.json({ test_email_sent: ok }, { status: ok ? 200 : 502 });
  }

  let cache: ReturnType<typeof getCache> | null = null;
  let prev: WatchState = { ...EMPTY_STATE };
  let stateLoaded = false;
  try {
    cache = getCache({ namespace: 'outage-watch' });
    prev = parseState(await cache.get(STATE_KEY));
    stateLoaded = true;
  } catch (err) {
    console.error('[outage-watch] state unavailable', { error: err instanceof Error ? err.message : 'unknown' });
  }

  const [database, auth, mail, resources] = await Promise.all([
    probe('database', url, key),
    probe('auth', url, key),
    probeMail(),
    readResources(url, key),
  ]);
  const probes = [database, auth, mail].filter((p): p is ProbeResult => p !== null);
  const failures = probes.filter((p) => !p.ok);
  const now = Date.now();
  const { state, alerts } = decide(prev, failures, resources, now, ioBaseline());

  // Without stored state every run looks like the first failure. Keep alerting,
  // but only every 10 minutes, so a broken cache cannot send one email a minute.
  const toSend = stateLoaded ? alerts : alerts.filter(() => new Date(now).getUTCMinutes() % 10 === 0);
  const sent: string[] = [];
  for (const alert of toSend) {
    if (await send(alert, projectRef, now)) sent.push(alert.kind);
  }
  // A DOWN email that failed to send must be retried next minute, not in 30.
  if (toSend.some((a) => a.kind === 'down') && !sent.includes('down')) state.lastDownAlertAt = prev.lastDownAlertAt;

  if (cache) {
    try {
      await cache.set(STATE_KEY, state, { ttl: STATE_TTL_SECONDS, name: 'outage-watch state' });
    } catch (err) {
      console.error('[outage-watch] state not saved', { error: err instanceof Error ? err.message : 'unknown' });
    }
  }

  const summary = {
    healthy: failures.length === 0,
    probes: probes.map((p) => ({ name: p.name, ok: p.ok, detail: p.detail })),
    resources: resources && {
      memory_available: Number(resources.memoryAvailable.toFixed(3)),
      disk_used: Number(resources.diskUsed.toFixed(3)),
    },
    alerts: alerts.map((a) => a.kind),
    sent,
    state_loaded: stateLoaded,
  };
  if (failures.length > 0 || alerts.length > 0) console.warn('[outage-watch]', JSON.stringify(summary));
  return Response.json(summary);
}
