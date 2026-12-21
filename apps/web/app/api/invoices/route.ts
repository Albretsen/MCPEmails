import { limitedStagingFeatures } from '@/lib/env/app-env';
import { randomInt, randomUUID } from 'node:crypto';
import { after, NextRequest, NextResponse } from 'next/server';
import { invoiceCsv, invoiceFilter, recurring } from '@/lib/invoices/bookkeeping';
import { zipSync } from 'fflate';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { checkRateLimit } from '@/lib/rate-limit';
import { createResend } from '@/lib/email/resend';
import { recognizedDomains } from '@/lib/invoices/regions';
import {
  companyAliases,
  destinations,
  destinationsFor,
  email,
  ids,
  InputError,
  invoiceLanguages,
  plans,
  previewDates,
  requireInput,
  validateSettings,
} from '@/lib/invoices/policy';
import { readInvoice } from '@/lib/invoices/engine';
import { runCollector, sendDocument } from '@/lib/invoices/worker';
import {
  access,
  allowed,
  change,
  checked,
  collector,
  countSelected,
  config,
  event,
  fingerprint,
  open,
  pause,
  publicItem,
  scanProgress,
  seal,
  selected,
  time,
  used,
  type Collector,
  type Config,
  type Context,
  type Document,
  type Payload,
} from '@/lib/invoices/store';

export const maxDuration = 300;
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers });
function failure(e: unknown) {
  return e instanceof InputError
    ? json({ error: e.message }, 400)
    : json({ error: 'Invoice collection unavailable. Please refresh.' }, 503);
}
async function session(request: NextRequest) {
  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) return null;
  const workspace = await resolveActiveWorkspaceId(auth, user.id);
  if (!workspace || workspace !== request.nextUrl.searchParams.get('workspaceId')) return null;
  return access(createServiceRoleClient(), workspace, user.id);
}
function file(bytes: Uint8Array, type: string, filename: string, inline = false) {
  const safe = filename
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .slice(-160);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      ...headers,
      'Content-Type': type,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition':
        (inline ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(safe),
    },
  });
}
async function attachment(c: Context, doc: Document) {
  requireInput(!['disabled_kind', 'excluded'].includes(doc.reason), 'This document is excluded.');
  const { item } = open<Payload>(c.workspace, doc.payload);
  requireInput(
    item.attachmentId && ['application/pdf', 'image/png', 'image/jpeg'].includes(item.contentType),
    'This attachment is unavailable.',
  );
  const bytes = await readInvoice({ workspaceId: c.workspace, userId: c.user, inboxId: doc.inbox_id }, item);
  return { bytes, item };
}
export async function GET(request: NextRequest) {
  try {
    const c = await session(request);
    if (!c) return json({ canManage: false });
    const row = await collector(c);
    const cfg = config(row);
    const canManage =
      !row || row.user_id === c.user || (c.plan === 'business' && allowed(c, cfg.settings.inboxIds));
    if (!canManage) return json({ canManage: false });
    const id = request.nextUrl.searchParams.get('id');
    if (id) {
      const [doc] = await selected(c, ids([id]));
      const { bytes, item } = await attachment(c, doc);
      return file(bytes, item.contentType, item.filename, true);
    }
    const cursor = request.nextUrl.searchParams.get('cursor');
    const search = request.headers.get('x-invoice-search') ?? '';
    const month = request.nextUrl.searchParams.get('month') ?? '';
    const matches = invoiceFilter(search, month);
    const busy = !!row && (!!row.job || Date.parse(row.lease_until) > Date.now());
    const history =
      !busy && !cursor && !month && !search && row?.last_scan && !row.error_code
        ? recurring(new Date(), cfg.settings.excludedSenders)
        : null;
    const items = [];
    let last: Pick<Document, 'id' | 'created_at'> | undefined = cursor
      ? (await selected(c, ids([cursor])))[0]
      : undefined;
    // Keep the searchable fields encrypted at rest. Page through authorized
    // rows in stable order and only return a cursor for a matching record.
    while (c.inboxes.length) {
      const historyOnly = items.length > 100;
      if (historyOnly && (!history || !last || Date.parse(last.created_at) < +history.first)) break;
      const size = history || month || search ? 500 : 101;
      let query = c.db
        .from('invoice_documents')
        .select('id,workspace_id,inbox_id,created_at,payload,status,reason,updated_at')
        .eq('workspace_id', c.workspace)
        .in(
          'inbox_id',
          c.inboxes.map((i) => i.id),
        )
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(size);
      if (historyOnly && history)
        query = query.eq('counted', true).gte('created_at', history.first.toISOString());
      if (last) {
        query = query.or(
          'created_at.lt.' +
            last.created_at +
            ',and(created_at.eq.' +
            last.created_at +
            ',id.lt.' +
            last.id +
            ')',
        );
      }
      const docs = checked(await query) ?? [];
      for (const doc of docs) {
        const item = publicItem(doc);
        if (history && item.reason !== 'possible_duplicate' && cfg.settings.inboxIds.includes(item.inboxId)) history.add(item);
        if (items.length <= 100 && matches(item)) items.push(item);
      }
      if (docs.length < size) break;
      last = docs[docs.length - 1];
    }
    const cloudEmails = Object.fromEntries(
      Object.entries(c.storage).map(([key, id]) => [
        key,
        id.split(':')[1] === 'null' ? null : id.split(':')[1],
      ]),
    );
    return json({
      canManage,
      configured: !!row?.checkpoint,
      canConfigure: !row || row.user_id === c.user,
      cloudEmails,
      plan: c.plan,
      ...plans[c.plan],
      used: await used(c),
      inboxes: c.inboxes,
      cloud: Object.keys(c.storage),
      settings: cfg.settings,
      verifiedEmails: cfg.verified,
      recognizedDomains,
      lastScan: row?.last_scan ?? null,
      errorCode: row?.error_code ?? null,
      busy,
      progress: scanProgress(row),
      missing: history?.missing() ?? [],
      items: items.slice(0, 100),
      nextCursor: items.length > 100 ? items[99].id : null,
    });
  } catch (e) {
    return failure(e);
  }
}

async function verify(
  c: Context,
  row: Collector,
  cfg: Config,
  address: string,
  code: unknown,
  request: boolean,
) {
  requireInput(c.plan !== 'free' && row.user_id === c.user);
  if (request) {
    requireInput(
      !(await checkRateLimit('invoice-code:' + c.user, 5, 3600000)) &&
        !(await checkRateLimit('invoice-destination:' + fingerprint('recipient', address), 4, 3600000)),
      'Try again later.',
    );
    const key = process.env.RESEND_API_KEY;
    if (!key) throw new Error('No mail delivery.');
    const digits = randomInt(100000, 1000000).toString();
    cfg.challenge = { email: address, code: digits, expires: Date.now() + 600000, attempts: 0 };
    await change(c, row, { config: seal(c.workspace, cfg) });
    const { error } = await createResend(key).emails.send({
      from: process.env.RESEND_FROM_EMAIL ?? 'MCPEmails <hello@mcpemails.com>',
      to: address,
      subject: 'Confirm an invoice destination',
      text:
        'A workspace wants to send invoices to this address. If you expect these documents, enter ' +
        digits +
        ' in MCPEmails within 10 minutes. Otherwise ignore this request.',
    });
    if (error) throw new Error('Code failed.');
  } else {
    const challenge = cfg.challenge;
    requireInput(
      challenge && challenge.email === address && challenge.expires > Date.now() && challenge.attempts < 5,
      'Request a new code.',
    );
    challenge.attempts++;
    const correct = code === challenge.code;
    if (correct) {
      cfg.verified = [...new Set([...cfg.verified, address])].slice(-32);
      delete cfg.challenge;
    }
    await change(c, row, { config: seal(c.workspace, cfg) });
    requireInput(correct, 'Check your code.');
  }
}

async function archive(c: Context, docs: Document[]) {
  const entries: Record<string, Uint8Array> = {};
  const manifest = [];
  let total = 0;
  for (const doc of docs) {
    const { bytes, item } = await attachment(c, doc);
    total += bytes.length;
    requireInput(total <= 50 * 1024 * 1024, 'Choose fewer documents. ZIP files can contain up to 50 MB.');
    const filename = doc.id.slice(0, 12) + '-' + item.filename.replace(/[^\p{L}\p{N}._ -]/gu, '_');
    entries[filename] = bytes;
    manifest.push({ item: publicItem(doc), filename });
  }
  entries['invoices.csv'] = invoiceCsv(manifest);
  const bytes = zipSync(entries, { level: 0 });
  await countSelected(c, docs);
  await event(c.db, c.workspace, 'zip');
  return file(bytes, 'application/zip', 'invoices-' + time().slice(0, 10) + '.zip');
}
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request) || !isJsonRequest(request)) return json({ error: 'Bad request.' }, 403);
  try {
    const c = await session(request);
    if (!c) return json({ error: 'Workspace access required.' }, 403);
    requireInput(Number(request.headers.get('content-length') ?? 0) <= 32768);
    const body = await request.json().catch(() => null);
    requireInput(body && typeof body.action === 'string');
    const action = body.action;
    if (limitedStagingFeatures() && !['scan', 'skip', 'zip', 'pause'].includes(action)) {
      return json({ error: 'Invoice delivery and exports are disabled on EU staging.' }, 403);
    }
    const row = await collector(c, ['scan', 'save', 'requestCode'].includes(action));
    requireInput(row, 'Choose an inbox first.');
    const cfg = config(row);
    requireInput(
      row.user_id === c.user || (c.plan === 'business' && allowed(c, cfg.settings.inboxIds)),
      'Workspace access required.',
    );
    if (action === 'pause') await pause(c, row);
    else if (action === 'verify' || action === 'requestCode')
      await verify(c, row, cfg, email(body.email), body.code, action === 'requestCode');
    else if (action === 'scan') {
      requireInput(
        row.user_id === c.user && !row.job,
        'A scan is already in progress or belongs to another admin.',
      );
      const inboxIds = ids(body.inboxIds, 10);
      requireInput(allowed(c, inboxIds), 'Check your mailbox access.');
      requireInput(!(await checkRateLimit('invoice-scan:' + c.workspace, 12, 3600000)), 'Try again later.');
      const ocrLanguages = invoiceLanguages(body.ocrLanguages === undefined ? cfg.settings.ocrLanguages : body.ocrLanguages);
      const company = body.company ?? cfg.settings.company;
      requireInput(typeof company === 'string' && company.length <= 160);
      const aliases = companyAliases(body.companyAliases === undefined ? cfg.settings.companyAliases : body.companyAliases);
      if (!cfg.settings.inboxIds.length) {
        cfg.settings.companyAliases = aliases;
        cfg.settings.ocrLanguages = ocrLanguages;
        cfg.settings.company = company.trim();
        cfg.settings.inboxIds = inboxIds;
      }
      const job = {
        inboxIds,
        ...previewDates(body.from, body.to, c.plan),
        preview: true,
        ocrLanguages,
        company: company.trim(),
        companyAliases: aliases,
      };
      await change(c, row, {
        job: seal(c.workspace, job),
        config: seal(c.workspace, cfg),
        next_run: time(),
        error_code: null,
      });
      await event(c.db, c.workspace, 'preview');
      if (c.plan === 'free') await event(c.db, c.workspace, 'free_preview');
      after(() => runCollector(c.db, c.workspace));
    } else if (action === 'save') {
      requireInput(row.user_id === c.user && !row.job, 'Wait for the collecting admin to finish.');
      const confirmed = body.confirmedEmails ?? [];
      requireInput(Array.isArray(confirmed) && confirmed.length <= 8);
      for (const value of confirmed) {
        const address = email(value);
        requireInput(
          recognizedDomains.includes(address.split('@')[1]),
          'Use a verification code for this address.',
        );
        if (!cfg.verified.includes(address)) cfg.verified.push(address);
      }
      const s = validateSettings(body.settings, c.plan, cfg.verified, Object.keys(c.storage));
      requireInput(
        allowed(c, s.inboxIds) &&
          !s.destinations.some(
            (d) =>
              d.type === 'email' &&
              c.inboxes.some((i) => s.inboxIds.includes(i.id) && i.email.toLowerCase() === d.value),
          ),
        'Check your sources and destinations.',
      );
      cfg.verified = cfg.verified.filter((a) =>
        s.destinations.some((d) => d.type === 'email' && d.value === a),
      );
      cfg.settings = s;
      cfg.storage = c.storage;
      await change(c, row, {
        config: seal(c.workspace, cfg),
        enabled: s.enabled,
        revision: randomUUID(),
        error_code: null,
        summary_month:
          row.enabled && config(row).settings.monthlySummary && s.monthlySummary
            ? row.summary_month
            : time().slice(0, 7) + '-01',
        checkpoint:
          row.enabled && s.inboxIds.every((id) => config(row).settings.inboxIds.includes(id))
            ? row.checkpoint
            : time(),
        next_run: s.enabled ? time() : null,
      });
      if (s.enabled !== row.enabled) await event(c.db, c.workspace, s.enabled ? 'enabled' : 'paused');
    } else {
      requireInput(['zip', 'send', 'skip'].includes(action));
      const docs = await selected(c, ids(body.ids));
      if (action === 'skip') {
        checked(
          await c.db
            .from('invoice_documents')
            .update({ status: 'skipped', auto_revision: null, updated_at: time() })
            .eq('workspace_id', c.workspace)
            .in(
              'id',
              docs.map((d) => d.id),
            )
            .in('status', ['ready', 'review', 'failed']),
        );
      } else {
        requireInput(c.plan !== 'free', 'Choose a paid plan to export.');
        requireInput(
          docs.every((d) => !['disabled_kind', 'excluded'].includes(d.reason)),
          'Enable this document type and scan again.',
        );
        if (action === 'zip') return archive(c, docs).catch(failure);
        const confirmed = JSON.stringify(destinations(body.destinations));
        requireInput(
          docs.every(doc => {
            const { item } = open<Payload>(c.workspace, doc.payload);
            return confirmed === JSON.stringify(destinationsFor(cfg.settings, item.sender));
          }),
          'Destinations changed. Refresh before sending.',
        );
        let success = true;
        for (const doc of docs) if (!(await sendDocument(c, row, doc, true))) success = false;
        requireInput(success, 'Some files could not be sent. Check delivery history.');
      }
    }
    return json({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
