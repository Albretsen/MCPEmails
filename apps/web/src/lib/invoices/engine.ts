import { limitedStagingFeatures } from '../env/app-env.ts';
import { mailEdgeFetch, mailEdgeHeaders } from '../deploy/mail-edge.ts';
import type { OcrLanguage } from './policy.ts';
import { extractOcrFields } from './ocr.ts';
import { createHash } from 'node:crypto';
import type { InvoiceSource, InvoiceCandidate, InvoiceDestination, InvoiceScan, InvoiceContext } from '../../../../../supabase/functions/mcp-server/invoice-classifier.ts';

export type { InvoiceSource, InvoiceCandidate, InvoiceDestination, InvoiceScan, InvoiceContext };

// Only the server can reach this private transport. Keep the workspace and acting
// person attached to every request, including each export and download. Never
// forward upstream error details or log a payload containing mailbox metadata.
async function request(ctx: InvoiceContext, payload: Record<string, unknown>, timeoutMs = 60_000): Promise<Response> {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('invoice_service_unavailable');
  const response = await mailEdgeFetch(`${base}/functions/v1/mcp-server/invoice-collection`, {
    method: 'POST',
    headers: mailEdgeHeaders(key),
    body: JSON.stringify({ ...payload, workspaceId: ctx.workspaceId, userId: ctx.userId, inboxId: ctx.inboxId }),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(response.status === 403 ? 'invoice_access_denied' : response.status === 409 ? 'invoice_source_changed' : 'invoice_service_failed');
  }
  return response;
}

export async function scanInvoices(ctx: InvoiceContext, scan: InvoiceScan): Promise<{
  items: InvoiceCandidate[];
  cursor: string | null;
  scannedMessages?: number;
  dismissedPortalIds?: string[];
}> {
  const response = await request(ctx, { operation: 'scan', scan });
  const page = await response.json();
  if (!Array.isArray(page?.items) || !(page.cursor === null || typeof page.cursor === 'string')) throw new Error('invoice_service_failed');
  if (page.scannedMessages !== undefined && (!Number.isSafeInteger(page.scannedMessages) || page.scannedMessages < 0))
    throw new Error('invoice_service_failed');
  if (page.dismissedPortalIds !== undefined &&
      (!Array.isArray(page.dismissedPortalIds) || !page.dismissedPortalIds.every((id: unknown) => typeof id === 'string' && id)))
    throw new Error('invoice_service_failed');
  return page;
}

function reference(source: InvoiceSource) {
  if (!source.attachmentId || !/^[a-f0-9]{64}$/.test(source.hash)) throw new Error('invoice_unavailable');
  return { messageId: source.messageId, attachmentId: source.attachmentId, hash: source.hash };
}

export async function readInvoice(ctx: InvoiceContext, source: InvoiceSource, timeoutMs = 60_000): Promise<Buffer> {
  const response = await request(ctx, { operation: 'read', source: reference(source) }, timeoutMs);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== source.hash) throw new Error('invoice_source_changed');
  return bytes;
}

export async function deliverInvoice(ctx: InvoiceContext, source: InvoiceSource, destination: InvoiceDestination, manual = false, expectedStorage?: string, revision?: string): Promise<void> {
  if (limitedStagingFeatures()) throw new Error('invoice_delivery_disabled_on_staging');
  const response = await request(ctx, { operation: 'deliver', source: reference(source), destination, manual, expectedStorage, revision });
  if (response.status !== 204) throw new Error('invoice_delivery_unconfirmed');
}

// Called only after source and duplicate checks. OCR is optional and can
// never promote a scanned document to automatic delivery.
export async function enrichInvoice(
  ctx: InvoiceContext, item: InvoiceCandidate, company: string, deadline = Date.now() + 15_000, languages?: OcrLanguage[],
): Promise<InvoiceCandidate | null> {
  return extractOcrFields(item, company, ms => readInvoice(ctx, item, ms), Math.min(deadline, Date.now() + 15_000), languages);
}
