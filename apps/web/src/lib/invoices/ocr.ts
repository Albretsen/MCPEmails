import models from './ocr-models.json' with { type: 'json' };
import { invoiceLanguages, type OcrLanguage } from './policy.ts';
import { join } from 'node:path';
import { canRetryOcr, parseOcr } from './ocr-fields.ts';
import { invoiceMedia } from '../../../../../supabase/functions/mcp-server/invoice-classifier.ts';
import type { InvoiceCandidate } from './engine.ts';

const MAX_BYTES = 6 * 1024 * 1024;
let running = 0;

// Explicitly traced as a server file in next.config.js. Neither the worker
// nor its local WASM and language data are part of the browser bundle.
export async function invoiceText(bytes: Buffer, pdf: boolean, deadline: number, languages?: OcrLanguage[]): Promise<string> {
  if (!bytes.length || bytes.length > MAX_BYTES) return '';
  // Cron may scan several mailboxes concurrently. Bound the number of heavy
  // WASM runtimes in one process and charge waiting time to the same deadline.
  while (running >= 2 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const codes = [...new Set([...invoiceLanguages(languages).map(locale => models[locale]), models.en])];
  const budget = Math.min(codes.length > 2 ? 12000 : 6500, deadline - Date.now());
  if (budget <= 0) return '';
  running++;
  try {
    // Resolve the Node constructor at runtime. Turbopack otherwise rewrites
    // the worker to a browser-style entry and attempts to bundle the WASM.
    const { Worker } = process.getBuiltinModule('node:worker_threads');
    const worker = new Worker(join(process.cwd(), 'src/lib/invoices/ocr-worker.mjs'), {
      workerData: { bytes, pdf, codes },
      env: {},
      execArgv: [],
      stdout: true,
      stderr: true,
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
    });
    worker.stdout.resume();
    worker.stderr.resume();
    try {
      return await new Promise<string>(resolve => {
        const timer = setTimeout(() => resolve(''), budget);
        const done = (value: unknown) => {
          clearTimeout(timer);
          resolve(typeof value === 'string' ? value : '');
        };
        worker.once('message', done);
        worker.once('error', done);
        worker.once('exit', done);
      });
    } finally {
      await worker.terminate();
    }
  } finally {
    running--;
  }
}

export async function extractOcrFields(
  item: InvoiceCandidate,
  company: string,
  getFile: (timeoutMs: number) => Promise<Buffer>,
  deadline: number,
  languages?: OcrLanguage[],
): Promise<InvoiceCandidate | null> {
  if (item.reason !== 'image' || item.attachmentId === 'body') return item;
  // Generic scans with no invoice hints exist solely for OCR. Discard them
  // unless recognized. Keep known candidates for manual review on any failure.
  const fallback = item.kind === 'unknown' ? null : { ...item, confident: false };
  if (!item.attachmentId || Date.now() >= deadline) return fallback;
  try {
    const bytes = await getFile(Math.min(5000, Math.max(1, deadline - Date.now())));
    const media = invoiceMedia(bytes);
    if (!media || media.contentType !== item.contentType) return fallback;
    const text = await invoiceText(bytes, item.contentType === 'application/pdf', deadline, languages);
    if (!text.trim()) return fallback;
    // Never persist text or infer that a billed party matches from OCR.
    const result = parseOcr(item, company, text);
    if (!languages || languages.length < 2 || (result?.number && result.issueDate && result.amount)) {
      return result;
    }
    // Models for different scripts can compete on short labels. Retry with
    // the detected script only if the user selected it. Never combine fields
    // from two passes or let a retry bypass a sensitive-document exclusion.
    const script = /\p{Script=Hangul}/u.test(text) ? 'ko'
      : /[\p{Script=Katakana}\p{Script=Hiragana}]/u.test(text) ? 'ja'
      : /\p{Script=Han}/u.test(text) ? 'zh' : null;
    if (!script || !languages.includes(script) || Date.now() >= deadline) return result;
    if (!result && !canRetryOcr(item, text)) return null;
    const retry = await invoiceText(bytes, item.contentType === 'application/pdf', deadline, [script]);
    if (!retry.trim()) return result;
    const refined = parseOcr(item, company, retry);
    if (!refined) return null;
    const score = (i: InvoiceCandidate) => [i.number, i.issueDate, i.amount].filter(Boolean).length;
    return !result || score(refined) > score(result) ? refined : result;
  } catch {
    return fallback;
  }
}
