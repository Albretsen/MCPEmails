import { previewLimit } from './limits.ts';
import { createResend } from '@/lib/email/resend';
import { classify, nextMonday, plans, requireInput, validateSettings } from './policy.ts';
import { deliverInvoice, enrichInvoice, scanInvoices, type InvoiceCandidate } from './engine.ts';
import {
  access,
  allowed,
  checked,
  collector,
  config,
  event,
  fingerprint,
  open,
  seal,
  time,
  used,
  type Collector,
  type Config,
  type Context,
  type Db,
  type Document,
  type Job,
  type Payload,
} from './store.ts';

const minute = 60000;
const delay = 15 * minute;
export function storageMatches(c: Context, cfg: Config) {
  return cfg.settings.destinations.every(
    (d) => d.type === 'email' || (c.user && c.storage[d.type] && c.storage[d.type] === cfg.storage[d.type]),
  );
}

// A compare-and-set before any network side effect. A timed-out provider may
// have accepted the file. Never automatically replay an uncertain delivery.
export async function sendDocument(c: Context, row: Collector, doc: Document, manual: boolean) {
  const cfg = config(row);
  const s = cfg.settings;
  requireInput(
    c.plan !== 'free' &&
      s.destinations.length &&
      allowed(c, [doc.inbox_id]) &&
      (c.plan !== 'personal' || s.destinations.length === 1) &&
      storageMatches(c, cfg) &&
      (row.user_id === c.user || s.destinations.every((d) => d.type === 'email')),
    'Check your saved destinations.',
  );
  requireInput(manual || (row.enabled && s.mode === 'automatic' && doc.auto_revision === row.revision));
  const payload = open<Payload>(c.workspace, doc.payload);
  requireInput(
    payload.item.attachmentId &&
      (manual || (doc.status === 'ready' && classify(payload.item, s, false, false).status === 'ready')) &&
      ['ready', 'review', 'failed'].includes(doc.status),
    'Document cannot be sent.',
  );
  const update = (values: Partial<Document>) =>
    c.db
      .from('invoice_documents')
      .update({ ...values, updated_at: time() })
      .eq('workspace_id', c.workspace)
      .eq('id', doc.id);
  const won = checked(
    await update({ status: 'sending', auto_revision: null })
      .eq('status', doc.status)
      .eq('updated_at', doc.updated_at)
      .select('id')
      .maybeSingle(),
  );
  if (!won) return false;
  try {
    for (const target of s.destinations) {
      const key = JSON.stringify(target);
      if (payload.delivered.includes(key)) continue;
      const fresh = await collector(c);
      if (!fresh || fresh.revision !== row.revision || (!manual && !fresh.enabled))
        throw new Error('Changed');
      await deliverInvoice(
        { workspaceId: c.workspace, userId: c.user, inboxId: doc.inbox_id },
        payload.item,
        target,
        manual,
        cfg.storage[target.type],
        row.revision,
      );
      payload.delivered.push(key);
      checked(await update({ payload: seal(c.workspace, payload) }));
      await event(c.db, c.workspace, target.type);
    }
    checked(await update({ status: 'sent', reason: 'matched' }));
    await event(c.db, c.workspace, manual ? 'manual' : 'automatic');
    return true;
  } catch {
    checked(await update({ status: 'failed', reason: 'delivery_failed' }));
    await event(c.db, c.workspace, 'delivery_error');
    return false;
  }
}

async function record(
  c: Context,
  row: Collector,
  job: Job,
  item: InvoiceCandidate,
  full: boolean,
  deadline: number,
) {
  const inbox = job.inboxIds[0];
  const key = (...parts: string[]) => fingerprint(c.workspace, ...parts);
  const source = key(inbox, item.messageId, item.attachmentId);
  const hash = item.hash ? key(item.hash) : source;
  // Distinguish the same message from a second copy and a supplier
  // reissuing the same invoice number with different bytes.
  const docs = () =>
    c.db
      .from('invoice_documents')
      .select('id,source_key,fingerprint,status,reason')
      .eq('workspace_id', c.workspace);
  const original = checked(await docs().eq('fingerprint', hash).neq('status', 'duplicate').maybeSingle());
  const existing = original?.source_key === source ? original : null;
  const ocrLanguages = job.ocrLanguages ?? config(row).settings.ocrLanguages ?? ['en'];
  const retryImage = job.preview && existing?.status === 'review' &&
    ['image', 'ocr_review'].includes(existing.reason) && item.reason === 'image';
  // Explicit rescans can improve older English-only results without adding
  // a duplicate, billing again, or modifying a previously delivered document.
  let prior: Payload | undefined;
  if (retryImage && existing?.reason === 'ocr_review') {
    const doc = checked(await c.db.from('invoice_documents').select('payload')
      .eq('workspace_id', c.workspace).eq('id', existing.id).maybeSingle());
    if (!doc) return 'known';
    prior = open<Payload>(c.workspace, doc.payload);
    if (prior.delivered.length || JSON.stringify(prior.ocrLanguages) === JSON.stringify(ocrLanguages)) return 'known';
  }
  // Only a user-initiated scan can revive a previously disabled category.
  // Explicitly skipped files and previously sent files stay where they are.
  if (
    existing &&
    !retryImage &&
    !(job.preview && existing.status === 'skipped' && ['disabled_kind', 'excluded'].includes(existing.reason))
  )
    return 'known';
  const duplicate = !!original && !existing;
  // Only fetch bytes for a new scan or an explicit retry. The provider
  // and the web worker both check the digest before recognition.
  if (!duplicate && item.reason === 'image') {
    const enriched = await enrichInvoice(
      { workspaceId: c.workspace, userId: c.user, inboxId: inbox },
      item,
      job.company,
      deadline,
      ocrLanguages,
    );
    if (!enriched) return 'ignored';
    item = enriched;
  }
  const payload = seal(c.workspace, {
    item, delivered: [], ...(item.reason === 'ocr_review' ? { ocrLanguages } : {}),
  });
  const business = item.number ? key(item.sender.toLowerCase(), item.kind, item.number.toLowerCase()) : null;
  const similar =
    !!business &&
    !duplicate &&
    !!checked(await docs().eq('business_key', business).neq('fingerprint', hash).limit(1).maybeSingle());
  const settings = config(row).settings;
  const decision = duplicate
    ? { status: 'duplicate', reason: 'possible_duplicate' }
    : classify(item, settings, job.preview, similar);
  const counted = ['ready', 'review'].includes(decision.status) && !!item.attachmentId;
  if (retryImage && existing) {
    const completeness = (i: InvoiceCandidate) => [i.number, i.issueDate, i.currency, i.amount].filter(Boolean).length;
    if (item.reason === 'ocr_review' && (!prior || completeness(item) >= completeness(prior.item))) {
      checked(
        await c.db
          .from('invoice_documents')
          .update({
            ...decision,
            counted,
            payload,
            business_key: business,
            updated_at: time(),
          })
          .eq('workspace_id', c.workspace)
          .eq('id', existing.id)
          .eq('status', 'review')
          .eq('reason', existing.reason),
      );
    }
    return 'known';
  }
  if (counted && full) return 'full';
  if (existing) {
    if (!counted) return 'known';
    checked(
      await c.db
        .from('invoice_documents')
        .update({
          ...decision,
          counted,
          free_preview: c.plan === 'free',
          created_at: time(),
          updated_at: time(),
          payload,
        })
        .eq('workspace_id', c.workspace)
        .eq('id', existing.id)
        .eq('status', 'skipped'),
    );
    return 'counted';
  }
  const auto = !job.preview && settings.mode === 'automatic' && decision.status === 'ready';
  const result = await c.db.from('invoice_documents').insert({
    workspace_id: c.workspace,
    inbox_id: inbox,
    source_key: source,
    fingerprint: hash,
    business_key: business,
    payload,
    ...decision,
    counted,
    free_preview: c.plan === 'free',
    auto_revision: auto ? row.revision : null,
    deliver_after: auto ? (settings.frequency === 'weekly' ? nextMonday(new Date()) : time()) : null,
  });
  if (result.error?.code === '23505') return 'known';
  checked(result);
  return counted ? 'counted' : 'ignored';
}

async function summary(c: Context, row: Collector) {
  const now = new Date();
  const month = now.toISOString().slice(0, 7) + '-01';
  if (row.summary_month === month || !config(row).settings.monthlySummary || !row.enabled) return;
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString();
  const counts = await Promise.all(
    ['sent', 'review', 'failed'].map(async (status) => {
      const r = await c.db
        .from('invoice_documents')
        .select('id', { head: true, count: 'exact' })
        .eq('workspace_id', c.workspace)
        .in('inbox_id', config(row).settings.inboxIds)
        .gte('created_at', previous)
        .lt('created_at', month)
        .eq('status', status);
      checked(r);
      return r.count ?? 0;
    }),
  );
  const { data } = await c.db.auth.admin.getUserById(c.user);
  if (!data.user?.email || !process.env.RESEND_API_KEY) return;
  const { error } = await createResend(process.env.RESEND_API_KEY).emails.send(
    {
      from: process.env.RESEND_FROM_EMAIL ?? 'MCPEmails <hello@mcpemails.com>',
      to: data.user.email,
      subject: 'Invoice collection · ' + previous.slice(0, 7),
      text:
        'Of the documents found last month, ' +
        counts[0] +
        ' were sent, ' +
        counts[1] +
        ' need review and ' +
        counts[2] +
        ' failed.\n\n' +
        (process.env.NEXT_PUBLIC_APP_URL ?? 'https://mcpemails.com') +
        '/dashboard/invoices',
    },
    { idempotencyKey: 'invoice-summary-' + c.workspace + '-' + month },
  );
  if (!error)
    checked(
      await c.db
        .from('invoice_collectors')
        .update({ summary_month: month })
        .eq('workspace_id', c.workspace)
        .eq('revision', row.revision),
    );
}

// One lease per workspace, a persisted cursor per page. A manual scan never
// advances the continuous watermark and cannot enqueue an automatic send.
export async function runCollector(db: Db, workspace: string, budget = 165000) {
  const end = Date.now() + budget;
  const lease = time(5 * minute);
  const row = checked(
    await db
      .from('invoice_collectors')
      .update({ lease_until: lease })
      .eq('workspace_id', workspace)
      .lte('lease_until', time())
      .lte('next_run', time())
      .select('*')
      .maybeSingle(),
  );
  if (!row) return;
  const update = async (patch: Partial<Collector>) =>
    checked(
      await db
        .from('invoice_collectors')
        .update(patch)
        .eq('workspace_id', workspace)
        .eq('revision', row.revision)
        .eq('lease_until', lease)
        .select('workspace_id')
        .maybeSingle(),
    );
  try {
    const c = await access(db, workspace, row.user_id);
    const cfg = config(row);
    const s = cfg.settings;
    let job = row.job ? open<Job>(workspace, row.job) : null;
    if (
      !c ||
      (row.enabled && (c.plan === 'free' || !storageMatches(c, cfg))) ||
      (job && !allowed(c, job.inboxIds))
    ) {
      await update({ enabled: false, job: null, next_run: null, error_code: 'access_changed' });
      return;
    }
    if (row.enabled) {
      try {
        validateSettings(s, c.plan, cfg.verified, Object.keys(c.storage));
      } catch {
        await update({ enabled: false, job: null, next_run: null, error_code: 'access_changed' });
        return;
      }
      if (!allowed(c, s.inboxIds)) {
        await update({ error_code: 'access_changed', next_run: time(delay) });
        return;
      }
    }
    if (!job && !row.enabled) {
      await update({ next_run: null });
      return;
    }
    if (!job)
      job = {
        inboxIds: [...s.inboxIds],
        since: row.checkpoint ?? time(-delay),
        until: time(),
        company: s.company,
        ocrLanguages: s.ocrLanguages,
        preview: false,
      };
    const cap = plans[c.plan].limit || previewLimit;
    let count = await used(c);
    let failed = false;
    while (job.inboxIds.length && Date.now() < end) {
      if (!(await update({ job: seal(workspace, job) }))) return;
      const page = await scanInvoices(
        { workspaceId: workspace, userId: c.user, inboxId: job.inboxIds[0] },
        { since: job.since, until: job.until, company: job.company, cursor: job.cursor },
      );
      let full = false;
      for (const item of page.items) {
        const outcome = await record(c, row, job, item, count >= cap, end);
        if (outcome === 'full') {
          full = true;
          break;
        }
        if (outcome === 'counted') count++;
      }
      if (full) {
        if (row.error_code !== 'limit_reached') await event(db, workspace, 'limit');
        await update({
          error_code: 'limit_reached',
          job: null,
          next_run: row.enabled ? time(delay) : null,
          last_scan: time(),
        });
        break;
      }
      if (page.cursor) job.cursor = page.cursor;
      else {
        job.inboxIds.shift();
        delete job.cursor;
      }
      if (
        !(await update({
          job: job.inboxIds.length ? seal(workspace, job) : null,
          ...(job.inboxIds.length
            ? { next_run: time() }
            : {
                last_scan: time(),
                error_code: null,
                next_run: row.enabled ? (job.preview ? time() : time(delay)) : null,
                ...(job.preview ? {} : { checkpoint: job.until }),
              }),
        }))
      )
        return;
    }
    if (row.enabled && !job.preview && s.mode === 'automatic') {
      const due =
        checked(
          await db
            .from('invoice_documents')
            .select('*')
            .eq('workspace_id', workspace)
            .eq('auto_revision', row.revision)
            .eq('status', 'ready')
            .lte('deliver_after', time())
            .order('created_at')
            .limit(26),
        ) ?? [];
      for (const doc of due) {
        if (Date.now() >= end) {
          await update({ next_run: time() });
          break;
        }
        if (!(await sendDocument(c, row, doc, false))) failed = true;
      }
      if (due.length === 26) await update({ next_run: time() });
      if (failed) await update({ error_code: 'delivery_failed' });
    }
    if (Date.now() < end) await summary(c, row).catch(() => undefined);
  } catch {
    await update({ error_code: 'scan_failed', job: null, next_run: row.enabled ? time(delay) : null });
    await event(db, workspace, 'scan_error');
  } finally {
    // Pause can invalidate the revision while a provider request is pending.
    await db
      .from('invoice_collectors')
      .update({ lease_until: time() })
      .eq('workspace_id', workspace)
      .eq('lease_until', lease);
  }
}
