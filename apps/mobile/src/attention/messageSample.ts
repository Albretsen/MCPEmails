import type { Formatted } from '../message/formatted.ts';
import type { AttentionItem } from '../settings/contract.ts';

// Emails for `held-message`: links, formatting, many recipients, and every reason
// why there is no Edit. The formatted ones are what the server makes of such emails. Its tests check
// each of them (apps/web/src/lib/mobile/approvals.test.ts).
type Sample = { subject: string; body: string; to?: string[]; cc?: string[]; look?: Partial<Formatted> & Pick<Formatted, 'html'> } & Pick<Partial<AttentionItem>, 'noEdit' | 'forward'>;

const p = (...texts: string[]) => texts.map(text => `<p style="margin: 1em 0">${text}</p>`).join('');
const table = (space: number, ...rows: string[][]) => `<table style="border-collapse: collapse"><tbody>${rows.map((row, i) => `<tr>${row.map(text =>
  `<${i ? 'td' : 'th'} style="padding: ${space}px; border: 1px solid rgb(204, 204, 204)">${text}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</tbody></table>`;
const prices = [['Size', 'Price', 'Ready'], ['50 x 70 cm', '$120', 'Thursday'], ['70 x 100 cm', '$180', 'Friday']];
const orders = [['Order', 'Customer', 'Size', 'Frame', 'Glass', 'Paper', 'Ready', 'Price', 'Paid'],
  ['2040', 'Sam Lee', '50 x 70 cm', 'Oak', 'Clear', 'Matte', 'Monday', '$120', 'Yes'], ['2041', 'Lina Park', '70 x 100 cm', 'Black', 'Museum', 'Cotton', 'Wednesday', '$310', 'No']];
const lines = (rows: string[][]) => rows.flat().join('\n');
const short = { body: 'Hi Maya,\n\nThe prints arrive on Thursday, not Wednesday.\n\nAlex', noEdit: 'formatting',
  look: { html: p('Hi Maya,', 'The prints arrive on <b>Thursday</b>, not Wednesday.', 'Alex') } };

export const messages: Sample[] = [
  { subject: 'An offer with a table and a list', noEdit: 'formatting',
    body: `Your offer is ready\nHi Maya,\n\nHere are the prices for the autumn exhibition. They include framing and glass.\n\n${lines(prices)}\n• Delivery is free over $200\n• The frames are oak or black\nSee all prices (https://example.com/prices?from=offer), or write to maya@example.com. You can also call +47 22 33 44 55.\n\nAlex`,
    look: { html: `<div style="font-family: sans-serif"><h2 style="line-height: 1.3; font-size: 1.5rem; margin: 0.83em 0">Your offer is ready</h2>${p('Hi Maya,', 'Here are the prices for the <b>autumn exhibition</b>. They include <i>framing and glass</i>.')}${table(8, ...prices)}<ul style="padding: 0 0 0 1.5em; margin: 1em 0"><li>Delivery is free over $200</li><li>The frames are oak or black</li></ul>${p('See <a href="link:0">all prices</a>, or write to <a href="link:1">maya@example.com</a>. You can also call +47 22 33 44 55.', 'Alex')}</div>`,
      links: [{ text: 'all prices', href: 'https://example.com/prices?from=offer' }, { text: 'maya@example.com', href: 'mailto:maya@example.com' }] } },
  // Its last link says one place and goes to another.
  { subject: 'News in colors of its own', noEdit: 'formatting',
    body: 'Sample Studio\n[Image: Prints on a wall, example.com]\nHi Maya,\n\nThe studio is open Saturday from 10 to 4.\n\nBook a visit (https://example.com/visit)\n\nYour invoice is at example.com/invoice (https://invoices.example.net/i/2040).',
    look: { html: `<div style="color: rgb(0, 0, 0); background-color: rgb(244, 239, 230)"><table style="background-color: rgb(255, 250, 240); margin: 0 auto; max-width: 600px; width: 100%"><tbody><tr><td style="font-size: 1.412rem; color: rgb(255, 255, 255); background-color: rgb(29, 53, 87); padding: 24px 16px">Sample Studio</td></tr><tr><td style="color: rgb(51, 51, 51); padding: 24px 16px"><span class="picture">Image: Prints on a wall, example.com</span>${p('Hi Maya,', 'The studio is open <b style="color: rgb(193, 18, 31)">Saturday</b> from 10 to 4.', '<a href="link:0" style="color: rgb(255, 255, 255); background-color: rgb(230, 57, 70); padding: 12px 20px; border-radius: 6px; max-width: 100%; display: inline-block">Book a visit</a>', 'Your invoice is at <a href="link:1" style="color: rgb(0, 0, 238)">example.com/invoice</a>.')}</td></tr></tbody></table></div>`,
      links: [{ text: 'Book a visit', href: 'https://example.com/visit' }, { text: 'example.com/invoice', href: 'https://invoices.example.net/i/2040' }], colors: true, remote: 1 } },
  { subject: 'A table wider than the phone', noEdit: 'formatting', body: `Hi Maya,\n\nThese are the orders for next week.\n\n${lines(orders)}\nAlex`,
    look: { html: p('Hi Maya,', 'These are the orders for next week.') + table(6, ...orders) + p('Alex') } },
  { subject: 'From right to left', noEdit: 'formatting', body: 'مرحبا مايا،\n\nالصور جاهزة يوم الخميس. يمكنك زيارة موقعنا (https://example.com/ar).\n\n• التوصيل مجاني\n• الإطارات من خشب البلوط',
    look: { html: `<div dir="rtl">${p('مرحبا مايا،', 'الصور جاهزة يوم <b>الخميس</b>. يمكنك زيارة <a href="link:0">موقعنا</a>.')}<ul style="padding: 0 1.5em 0 0; margin: 1em 0"><li>التوصيل مجاني</li><li>الإطارات من خشب البلوط</li></ul></div>`, links: [{ text: 'موقعنا', href: 'https://example.com/ar' }] } },
  { ...short, subject: 'Formatting that takes a while' },
  { ...short, subject: 'Formatting that fails the first time' },
  { subject: 'Links, addresses and numbers', body: [
    'Hi Maya,', 'These open at once: https://example.com/prices, example.com/visit, studio@example.com and +47 22 33 44 55.',
    'These show where they go first: our prices (https://example.com/prices), bank.example.com (https://login.example.net/bank) and https://аpple.example/login.',
    'These are not links: 26.12.2026, order 12345678, notes.md and javascript:alert(1).', 'Alex'].join('\n\n') },
  { subject: 'Many recipients', noEdit: 'requester', body: 'Hi all,\n\nThe studio is closed on Friday.\n\nAlex',
    to: ['a.very.long.address.for.the.framing.workshop@mail.printing.department.example.com', ...Array.from({ length: 16 }, (_, i) => `guest${i + 1}@example.com`)], cc: ['sam@example.com', 'lina@example.com'] },
  { subject: 'Fwd: Paper samples', noEdit: 'forward', forward: true, body: 'Hi Maya,\n\nThis is the one I told you about.' },
  { subject: 'Parts only the mail app can keep', noEdit: 'draft', body: 'Hi Maya,\n\nThe date is in the invitation below.' },
  { subject: 'From an inbox that is not connected', noEdit: 'mailbox', body: 'Hi Maya,\n\nThe map is ready on Monday.' },
  { subject: 'A very long email', body: Array.from({ length: 150 }, (_, i) => `${i + 1}. The prints for order ${2040 + i} are ready to collect. See https://example.com/orders/${2040 + i} for the size and the frame.`).join('\n\n') },
];

const tries = new Set<string>();
/** What the server says about how an email looks. `slow`: how long it takes for one of them. */
export async function lookOf({ id, subject }: AttentionItem, slow: number): Promise<Formatted | null> {
  const look = messages.find(sample => sample.subject === subject)?.look;
  if (/takes a while$/.test(subject)) await new Promise(done => setTimeout(done, slow));
  if (/first time$/.test(subject) && !tries.has(id)) {
    tries.add(id);
    throw Object.assign(new Error('Sample'), { status: 503 });
  }
  return look ? { links: [], colors: false, remote: 0, missing: 0, before: '', after: '', ...look } : null;
}

/** The email that "Fwd: Paper samples" sends on. */
export const forwarded = { status: 'ok', moved: false, from_name: 'Lina Park', from_email: 'lina@example.com', date: '2026-12-21T09:30:00Z',
  preview: 'Hi Alex,\n\nThe samples are on their way. You can follow them at https://example.com/parcel/2040.\n\nCall me on +47 22 33 44 55 if they are not there by Thursday. I also have the thicker paper you asked about, in white and in cream.\n\nLina',
  attachments: [{ filename: 'Samples.pdf', size_bytes: 184320 }] };
