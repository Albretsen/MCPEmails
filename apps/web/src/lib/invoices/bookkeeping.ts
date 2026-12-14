import { InputError, requireInput } from './policy.ts';
import type { publicItem } from './store.ts';

type Item = ReturnType<typeof publicItem>;
const fold = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
const compact = (s: string) => fold(s).replace(/[^\p{L}\p{N}]/gu, '');
function decimal(s: string, currency: string | null) {
  const n = s.replace(/\s/g, '');
  const scale = /^(KWD|BHD|OMR|TND|JOD)$/.test(currency ?? '') ? 3 : 2;
  const fraction = /[.,](\d+)$/.exec(n)?.[1].length === scale;
  const digits = n.replace(/[.,]/g, '');
  return fraction ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits;
}

export function invoiceFilter(encoded: string, month: string) {
  let q: string;
  try {
    q = fold(decodeURIComponent(encoded));
  } catch {
    throw new InputError('Invalid search.');
  }
  requireInput(q.length <= 80 && (!month || /^\d{4}-(0[1-9]|1[0-2])$/.test(month)));
  const term = compact(q);
  const numeric = /^-?\d[\d., ]*$/.test(q);
  return (item: Item) => {
    const date = new Date(item.receivedAt);
    if (month && (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 7) !== month)) return false;
    if (!q) return true;
    if (numeric && item.amount) {
      const compare = (value: string) => decimal(value, item.currency).replace(/\.0+$/, '');
      if (compare(item.amount) === compare(q)) return true;
    }
    return [item.supplier, item.sender, item.number, item.filename, item.currency].some(
      (value) => value && (fold(value).includes(q) || (!!term && compact(value).includes(term))),
    );
  };
}

const monthStart = (d: Date, offset: number) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1));
const day = 86400000;

// One invoice per month, from the same address, at about the same time.
// An irregular supplier or a skipped month breaks the pattern. Consider
// last month too, so end-of-month invoices get the same grace period.
export function recurring(now: Date, excluded: string[]) {
  const history = new Map<string, Map<number, number[]>>();
  const first = monthStart(now, -4);
  function add(item: Item) {
    const from = item.sender.trim().toLowerCase();
    const date = new Date(item.receivedAt);
    if (
      !from ||
      excluded.includes(from) ||
      item.kind !== 'invoice' ||
      !item.hasFile ||
      ['duplicate', 'skipped'].includes(item.status) ||
      !(date >= first && date <= now)
    )
      return;
    const offset =
      (date.getUTCFullYear() - now.getUTCFullYear()) * 12 + date.getUTCMonth() - now.getUTCMonth();
    const months = history.get(from) ?? new Map<number, number[]>();
    const days = months.get(offset) ?? [];
    days.push(date.getUTCDate());
    months.set(offset, days);
    history.set(from, months);
  }
  function missing() {
    const gaps = [];
    for (const [supplier, months] of history) {
      for (const offset of [0, -1]) {
        if (months.has(offset)) continue;
        const past = [1, 2, 3].map((i) => months.get(offset - i));
        if (past.some((days) => days?.length !== 1)) continue;
        const dates = past.map((days) => days![0]).sort((a, b) => a - b);
        if (dates[2] - dates[0] > 5) continue;
        const start = monthStart(now, offset);
        const last = new Date(+monthStart(now, offset + 1) - day).getUTCDate();
        const expectedDay = Math.min(last, dates[1]);
        if (+now < +start + (Math.min(last, dates[2]) + 3) * day) continue;
        gaps.push({ supplier, month: start.toISOString().slice(0, 7), expectedDay });
      }
    }
    return gaps;
  }
  return { add, missing, first };
}

function field(value: string | null) {
  const text = (value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  // Escape spreadsheet formulas even when a sender supplies the value.
  const guarded =
    /^[=+@-]/.test(text.normalize('NFKC')) && !/^-\d+(?:\.\d+)?$/.test(text) ? "'" + text : text;
  return '"' + guarded.replaceAll('"', '""') + '"';
}

export function invoiceCsv(entries: { item: Item; filename: string }[]) {
  const rows = [
    [
      'Supplier',
      'Sender',
      'Document type',
      'Invoice number',
      'Issue date',
      'Received',
      'Amount',
      'Currency',
      'Status',
      'Source',
      'File',
    ],
    ...entries.map(({ item: i, filename }) => [
      i.supplier,
      i.sender,
      i.kind,
      i.number,
      i.issueDate,
      i.receivedAt,
      i.amount ? decimal(i.amount, i.currency) : null,
      i.currency,
      i.status,
      i.sourceType,
      filename,
    ]),
  ];
  return new TextEncoder().encode(
    '\uFEFF' + rows.map((row) => row.map(field).join(',')).join('\r\n') + '\r\n',
  );
}
