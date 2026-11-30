/**
 * Invoice copy email: on `invoice.paid`, a short email with the invoice
 * number, amount, date and links to Stripe's hosted invoice page and PDF, sent
 * to the addresses the account owner listed under Settings > Billing > "Send
 * invoices to" (src/lib/billing/invoice-recipients.ts).
 *
 * WHY WE SEND IT. Stripe emails receipts only to the customer's own address.
 * Its CC recipients for billing emails can be set in the Dashboard only, not
 * through the API, so this is the self-serve version.
 *
 * EXACTLY ONE PER INVOICE. The webhook ledger already drops a redelivered
 * event id, but a second `invoice.paid` event for the same invoice (or a
 * manual resend from the Dashboard) has a new event id. So the invoice id is
 * claimed in public.invoice_copy_sends (primary key) BEFORE Resend is called;
 * a second claim fails with 23505 and nothing is sent. The Resend call also
 * carries an Idempotency-Key derived from the invoice id. A send that fails
 * after the claim is recorded as 'failed' and is NOT retried automatically:
 * a missed copy is recoverable from the portal, a duplicate is noise in
 * someone's books.
 *
 * SENDER. invoices@ on the lifecycle sending domain (updates.mcpemails.com in
 * production, its own DKIM key) so bookkeeping-inbox filters never touch the
 * root domain's reputation; see invoiceEmailFrom(). Replies go to support.
 *
 * NEVER THROWS. It runs in after() from the webhook; a failed copy must never
 * fail the webhook.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type Stripe from 'stripe';

import type { Database } from '@/types/database.types';
import { createResend } from '@/lib/email/resend';
// STAGING ONLY: staging predates src/lib/email/email-locale.ts, so the three
// helpers are inlined here and every copy reads English. Main imports them.
// On the next "merge main into staging", take main's version of this file.
type EmailLocale = 'en' | 'nb' | 'de' | 'pt' | 'ja' | 'es' | 'fr' | 'it';
const INTL_TAG: Record<EmailLocale, string> = {
  en: 'en-GB', nb: 'nb-NO', de: 'de-DE', pt: 'pt-BR', ja: 'ja-JP', es: 'es-ES', fr: 'fr-FR', it: 'it-IT',
};
const ZERO_DECIMAL = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const THREE_DECIMAL = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);
function minorUnitDivisor(currency: string): number {
  const code = currency.toLowerCase();
  if (ZERO_DECIMAL.has(code)) return 1;
  if (THREE_DECIMAL.has(code)) return 1000;
  return 100;
}
async function emailLocaleForUser(_db: unknown, _userId: string): Promise<EmailLocale> {
  return 'en';
}
import { resolveUserId } from '@/lib/billing/lifecycle-queue';

export const DEFAULT_INVOICE_FROM = 'MCPEmails <invoices@updates.mcpemails.com>';
export const FALLBACK_INVOICE_FROM = 'MCPEmails <hello@mcpemails.com>';
export const INVOICE_REPLY_TO = 'support@mcpemails.com';

export type InvoiceFacts = {
  invoiceId: string;
  number: string | null;
  amountCents: number;
  currency: string;
  paidAt: Date;
  hostedUrl: string;
  pdfUrl: string | null;
};

type Copy = {
  subject: (n: string) => string;
  intro: (n: string) => string;
  amount: string;
  date: string;
  view: string;
  pdf: string;
  footer: string;
};

const COPY: Record<EmailLocale, Copy> = {
  en: {
    subject: (n) => `MCPEmails invoice ${n}`,
    intro: (n) => `This is a copy of invoice ${n} from MCPEmails. The account owner asked for invoices to be sent to this address.`,
    amount: 'Total',
    date: 'Date paid',
    view: 'View invoice',
    pdf: 'Download PDF',
    footer: 'The account owner can change or remove this address in the MCPEmails dashboard under Settings, Billing.',
  },
  de: {
    subject: (n) => `MCPEmails Rechnung ${n}`,
    intro: (n) => `Dies ist eine Kopie der Rechnung ${n} von MCPEmails. Der Kontoinhaber hat festgelegt, dass Rechnungen an diese Adresse gehen.`,
    amount: 'Gesamtbetrag',
    date: 'Bezahlt am',
    view: 'Rechnung ansehen',
    pdf: 'PDF herunterladen',
    footer: 'Der Kontoinhaber kann diese Adresse im MCPEmails-Dashboard unter Einstellungen, Abrechnung ändern oder entfernen.',
  },
  nb: {
    subject: (n) => `MCPEmails-faktura ${n}`,
    intro: (n) => `Dette er en kopi av faktura ${n} fra MCPEmails. Kontoeieren har bedt om at fakturaer sendes til denne adressen.`,
    amount: 'Totalt',
    date: 'Betalt',
    view: 'Se fakturaen',
    pdf: 'Last ned PDF',
    footer: 'Kontoeieren kan endre eller fjerne denne adressen i MCPEmails-dashbordet under Innstillinger, Fakturering.',
  },
  es: {
    subject: (n) => `Factura de MCPEmails ${n}`,
    intro: (n) => `Esta es una copia de la factura ${n} de MCPEmails. El titular de la cuenta pidió que las facturas se enviaran a esta dirección.`,
    amount: 'Total',
    date: 'Fecha de pago',
    view: 'Ver factura',
    pdf: 'Descargar PDF',
    footer: 'El titular de la cuenta puede cambiar o quitar esta dirección en el panel de MCPEmails, en Ajustes, Facturación.',
  },
  fr: {
    subject: (n) => `Facture MCPEmails ${n}`,
    intro: (n) => `Voici une copie de la facture ${n} de MCPEmails. Le titulaire du compte a demandé que les factures soient envoyées à cette adresse.`,
    amount: 'Total',
    date: 'Date de paiement',
    view: 'Voir la facture',
    pdf: 'Télécharger le PDF',
    footer: 'Le titulaire du compte peut modifier ou retirer cette adresse dans le tableau de bord MCPEmails, sous Paramètres, Facturation.',
  },
  it: {
    subject: (n) => `Fattura MCPEmails ${n}`,
    intro: (n) => `Questa è una copia della fattura ${n} di MCPEmails. Il titolare dell'account ha chiesto di inviare le fatture a questo indirizzo.`,
    amount: 'Totale',
    date: 'Data di pagamento',
    view: 'Vedi la fattura',
    pdf: 'Scarica il PDF',
    footer: "Il titolare dell'account può modificare o rimuovere questo indirizzo nella dashboard di MCPEmails, in Impostazioni, Fatturazione.",
  },
  pt: {
    subject: (n) => `Fatura MCPEmails ${n}`,
    intro: (n) => `Esta é uma cópia da fatura ${n} da MCPEmails. O titular da conta pediu que as faturas fossem enviadas para este endereço.`,
    amount: 'Total',
    date: 'Data do pagamento',
    view: 'Ver fatura',
    pdf: 'Baixar PDF',
    footer: 'O titular da conta pode alterar ou remover este endereço no painel da MCPEmails, em Configurações, Faturamento.',
  },
  ja: {
    subject: (n) => `MCPEmails 請求書 ${n}`,
    intro: (n) => `MCPEmails の請求書 ${n} の控えです。アカウント所有者の設定により、このアドレスに送信しています。`,
    amount: '合計',
    date: 'お支払い日',
    view: '請求書を表示',
    pdf: 'PDF をダウンロード',
    footer: 'このアドレスは、MCPEmails ダッシュボードの「設定」>「請求」でアカウント所有者が変更または削除できます。',
  },
};

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The exact charged amount, with its cents, in the reader's language. */
export function invoiceAmount(locale: EmailLocale, cents: number, currency: string): string {
  const code = (currency || 'usd').toUpperCase();
  const major = cents / minorUnitDivisor(code);
  try {
    return new Intl.NumberFormat(INTL_TAG[locale], { style: 'currency', currency: code }).format(major);
  } catch {
    return `${major.toFixed(2)} ${code}`;
  }
}

export function composeInvoiceCopy(locale: EmailLocale, facts: InvoiceFacts): { subject: string; html: string; text: string } {
  const c = COPY[locale] ?? COPY.en;
  const number = facts.number ?? facts.invoiceId;
  const amount = invoiceAmount(locale, facts.amountCents, facts.currency);
  const date = facts.paidAt.toLocaleDateString(INTL_TAG[locale], {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });

  const text = [
    c.intro(number),
    '',
    `${c.amount}: ${amount}`,
    `${c.date}: ${date}`,
    '',
    `${c.view}: ${facts.hostedUrl}`,
    ...(facts.pdfUrl ? [`${c.pdf}: ${facts.pdfUrl}`] : []),
    '',
    c.footer,
  ].join('\n');

  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="color:#2547e5;font-weight:600;text-decoration:underline">${escapeHtml(label)}</a>`;

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;font-size:15px;line-height:1.55">
<div style="max-width:520px">
<p style="margin:0 0 16px">${escapeHtml(c.intro(number))}</p>
<table role="presentation" style="border-collapse:collapse;margin:0 0 18px">
<tr><td style="padding:2px 16px 2px 0;color:#6b7280">${escapeHtml(c.amount)}</td><td style="padding:2px 0;font-weight:600">${escapeHtml(amount)}</td></tr>
<tr><td style="padding:2px 16px 2px 0;color:#6b7280">${escapeHtml(c.date)}</td><td style="padding:2px 0">${escapeHtml(date)}</td></tr>
</table>
<p style="margin:0 0 20px">${link(facts.hostedUrl, c.view)}${facts.pdfUrl ? `&nbsp;&nbsp;·&nbsp;&nbsp;${link(facts.pdfUrl, c.pdf)}` : ''}</p>
<p style="margin:0;color:#6b7280;font-size:13px">${escapeHtml(c.footer)}</p>
</div></body></html>`;

  return { subject: c.subject(number), html, text };
}

/** The facts the email needs, or null when this invoice cannot be described. */
export function invoiceFacts(invoice: Stripe.Invoice): InvoiceFacts | null {
  if (!invoice.id || !invoice.hosted_invoice_url) return null;
  const paidAtSeconds = invoice.status_transitions?.paid_at ?? invoice.created;
  return {
    invoiceId: invoice.id,
    number: invoice.number ?? null,
    // The invoice total, not amount_paid: an invoice settled from customer
    // credit has amount_paid 0, and the bookkeeper needs what was invoiced.
    amountCents: invoice.total ?? invoice.amount_paid ?? 0,
    currency: invoice.currency ?? 'usd',
    paidAt: new Date((paidAtSeconds ?? Math.floor(Date.now() / 1000)) * 1000),
    hostedUrl: invoice.hosted_invoice_url,
    pdfUrl: invoice.invoice_pdf ?? null,
  };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type ClaimResult = 'claimed' | 'duplicate' | 'error';

/** Storage the send needs. The webhook uses supabaseInvoiceCopyStore(). */
export interface InvoiceCopyStore {
  userIdFor(customerId: string, metadataUserId: string | null): Promise<string | null>;
  recipientsFor(userId: string): Promise<string[]>;
  localeFor(userId: string): Promise<EmailLocale>;
  claim(row: { invoiceId: string; userId: string; customerId: string; recipientCount: number }): Promise<ClaimResult>;
  finish(invoiceId: string, patch: { status: 'sent' | 'failed'; resendId?: string | null; error?: string | null }): Promise<void>;
}

export type SendFn = (
  payload: { from: string; to: string[]; replyTo: string; subject: string; html: string; text: string },
  idempotencyKey: string,
) => Promise<{ id: string | null; error: string | null }>;

export type InvoiceCopyOutcome =
  | 'sent'
  | 'failed'
  | 'duplicate'
  | 'no_recipients'
  | 'no_user'
  | 'not_paid'
  | 'unusable_invoice'
  | 'claim_error';

function customerIdOf(invoice: Stripe.Invoice): string | null {
  return typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id ?? null;
}

function metadataUserIdOf(invoice: Stripe.Invoice): string | null {
  const legacy = (invoice as unknown as { subscription_details?: { metadata?: Record<string, string> | null } })
    .subscription_details;
  return invoice.parent?.subscription_details?.metadata?.user_id ?? legacy?.metadata?.user_id ?? null;
}

/** Send the copy for one paid invoice. Never throws. */
export async function sendInvoiceCopy(
  invoice: Stripe.Invoice,
  deps: { store: InvoiceCopyStore; send: SendFn; from?: string },
): Promise<InvoiceCopyOutcome> {
  try {
    if (invoice.status !== 'paid') return 'not_paid';
    const facts = invoiceFacts(invoice);
    const customerId = customerIdOf(invoice);
    if (!facts || !customerId) return 'unusable_invoice';

    const userId = await deps.store.userIdFor(customerId, metadataUserIdOf(invoice));
    if (!userId) return 'no_user';

    const recipients = await deps.store.recipientsFor(userId);
    if (recipients.length === 0) return 'no_recipients';

    const claim = await deps.store.claim({
      invoiceId: facts.invoiceId,
      userId,
      customerId,
      recipientCount: recipients.length,
    });
    if (claim === 'duplicate') return 'duplicate';
    if (claim === 'error') return 'claim_error';

    const locale = await deps.store.localeFor(userId);
    const { subject, html, text } = composeInvoiceCopy(locale, facts);
    const result = await deps.send(
      { from: deps.from ?? invoiceEmailFrom(), to: recipients, replyTo: INVOICE_REPLY_TO, subject, html, text },
      `invoice-copy-${facts.invoiceId}`.slice(0, 256),
    );
    if (result.error) {
      await deps.store.finish(facts.invoiceId, { status: 'failed', error: result.error.slice(0, 200) });
      console.error('[invoice-copy] send failed:', { invoice: facts.invoiceId, error: result.error.slice(0, 200) });
      return 'failed';
    }
    await deps.store.finish(facts.invoiceId, { status: 'sent', resendId: result.id });
    return 'sent';
  } catch (err) {
    console.error('[invoice-copy] unexpected error:', {
      invoice: invoice.id,
      error: err instanceof Error ? err.message.slice(0, 200) : 'unknown',
    });
    return 'failed';
  }
}

/** The production store: the service-role client. Every read fails soft. */
export function supabaseInvoiceCopyStore(db: SupabaseClient<Database>): InvoiceCopyStore {
  return {
    userIdFor: (customerId, metadataUserId) => resolveUserId(db, customerId, metadataUserId),
    async recipientsFor(userId) {
      const { data, error } = await db
        .from('billing_invoice_recipients')
        .select('emails')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) {
        console.error('[invoice-copy] recipients read failed:', error.message);
        return [];
      }
      return data?.emails ?? [];
    },
    localeFor: (userId) => emailLocaleForUser(db, userId),
    async claim(row) {
      const { error } = await db.from('invoice_copy_sends').insert({
        invoice_id: row.invoiceId,
        user_id: row.userId,
        stripe_customer_id: row.customerId,
        recipient_count: row.recipientCount,
        status: 'claimed',
      });
      if (!error) return 'claimed';
      if ((error as { code?: string }).code === '23505') return 'duplicate';
      console.error('[invoice-copy] claim failed:', error.message);
      return 'error';
    },
    async finish(invoiceId, patch) {
      const { error } = await db
        .from('invoice_copy_sends')
        .update({
          status: patch.status,
          resend_id: patch.resendId ?? null,
          error: patch.error ?? null,
          sent_at: patch.status === 'sent' ? new Date().toISOString() : null,
        })
        .eq('invoice_id', invoiceId);
      if (error) console.error('[invoice-copy] finish write failed:', error.message);
    },
  };
}

/** The production sender: Resend. A missing key is a failed send, logged. */
export function resendInvoiceSender(): SendFn {
  return async (payload, idempotencyKey) => {
    const key = process.env.RESEND_API_KEY;
    if (!key) return { id: null, error: 'RESEND_API_KEY missing' };
    const resend = createResend(key);
    const { data, error } = await resend.emails.send(
      {
        from: payload.from,
        to: payload.to,
        replyTo: payload.replyTo,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      },
      { idempotencyKey },
    );
    if (error) return { id: null, error: error.message ?? 'resend error' };
    return { id: data?.id ?? null, error: null };
  };
}

/**
 * The sender: INVOICE_EMAIL_FROM when set; else invoices@ on the domain this
 * environment already sends lifecycle mail from (LIFECYCLE_EMAIL_FROM,
 * updates.mcpemails.com in production), so the Resend key is known to be
 * allowed to use it; else the root-domain hello@ the receipts use. Staging's
 * key is scoped and refuses updates.mcpemails.com, which is why this is not a
 * hardcoded address.
 */
export function invoiceEmailFrom(env: Record<string, string | undefined> = process.env): string {
  if (env.INVOICE_EMAIL_FROM) return env.INVOICE_EMAIL_FROM;
  const domain = /@([^\s@<>]+)>?\s*$/.exec(env.LIFECYCLE_EMAIL_FROM ?? '')?.[1];
  if (domain) return `MCPEmails <invoices@${domain}>`;
  return FALLBACK_INVOICE_FROM;
}
