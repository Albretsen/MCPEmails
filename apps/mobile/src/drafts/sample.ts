import { sendSample } from '../files/sample.ts';
import type { DraftScenario } from '../onboarding/entry.ts';
import type { Detail, Listed, Opened, Refusal, Sending } from './contract.ts';
import type { Request } from './store.ts';

// Development only. Answers like the server does, a moment later. Each subject
// says what happens to it, so every outcome can be reached by tapping.

type Case = Partial<Omit<Opened, 'edit'>> & {
  subject: string; preview: string; edit?: Opened['edit']; send?: Sending['status']; reason?: Refusal; detail?: Detail;
  opens?: 'gone' | 'sent' | 'held' | 'failed' | 'reconnect'; save?: 'changed' | 'unsupported' | 'failed' | 'sent'; discard?: 'failed' | 'refused' | 'changed';
  /** The unconfirmed send may still be running, so another isn't offered. */
  running?: boolean;
};
const cases: Case[] = [
  { subject: 'Invoice question', to: ['Maya Chen <maya@example.com>'], preview: 'Hi Maya, thanks for the invoice. I think line three is counted twice.\n\nCould you send a new one?' },
  { subject: 'Signature, quote and files', preview: 'Tuesday at ten works for me.', cc: ['sam@example.com'], bcc: ['lina@example.com'], replyTo: ['studio@example.org'],
    edit: { body: 'Tuesday at ten works for me.', signature: 'Alex Taylor\nStudio', quote: 'On Monday, Maya Chen wrote:\n> Can we meet on Tuesday?' },
    attachments: [{ name: 'Agenda.pdf', size: 184320 }, { name: 'Photos from the last visit to the site.zip', size: 7654321 }] },
  { subject: 'Changes before it’s sent', preview: 'I can take the early shift.', mailboxId: 'team', mailbox: 'team@example.net', from: 'team@example.net', send: 'changed' },
  { subject: 'Send can’t be confirmed', preview: 'The keys are at the front desk.', send: 'uncertain' },
  { subject: 'Still on its way', preview: 'The first send hasn’t ended yet.', unconfirmed: true, send: 'uncertain', running: true },
  { subject: 'Needs someone’s approval', preview: 'We accept the offer.', held: true, send: 'held' },
  { subject: 'Someone else answered', preview: 'I’ll look at it today.', send: 'collision' },
  { subject: 'Formatted text', preview: 'Prices for next year are in the table below.', edit: { body: null, signature: null, quote: null }, formatted: true },
  { subject: 'Can’t be shown as text', preview: 'Newsletter', text: null, edit: null, canSend: false },
  { subject: 'Can’t be edited here', preview: 'The signed contract is attached.', edit: null, attachments: [{ name: 'Contract.pdf', size: 45000000 }] },
  { subject: 'Read-only access', preview: 'Only for reading.', edit: null, canEdit: false, canSend: false, canDiscard: false },
  { subject: 'No permission to send', preview: 'Can be edited, not sent.', canSend: false },
  { subject: 'Sending is stopped', preview: 'See you on Friday.', send: 'refused', reason: 'frozen' },
  { subject: 'Domain isn’t allowed', preview: 'Here is the plan.', send: 'refused', reason: 'domain' },
  { subject: 'Limit reached', preview: 'One more reminder.', send: 'refused', reason: 'limit' },
  { subject: 'Inbox disconnected on send', preview: 'All good here.', send: 'refused', reason: 'reconnect' },
  { subject: 'One address is refused', preview: 'Here are the photos from Friday.', to: ['maya@example.com', 'theo.martin@example.org'], cc: ['sam@example.com'], send: 'refused', reason: 'recipients',
    detail: { code: 'recipient_refused', next: 'recipients', address: 'theo.martin@example.org', said: 'The user does not exist here' } },
  { subject: 'Spam filter', preview: 'Win a free visit to the studio.', send: 'refused', reason: 'provider', detail: { code: 'content_refused', next: 'edit', said: 'Message rejected as spam by content scanning' } },
  { subject: 'Provider can’t be reached', preview: 'Short update.', send: 'refused', reason: 'unavailable', detail: { code: 'server_unreachable', next: 'later' } },
  { subject: 'No longer a draft', preview: 'Deleted in the mail app.', opens: 'gone' },
  { subject: 'Already sent', preview: 'Sent from the mail app.', opens: 'sent' },
  { subject: 'Waiting for approval', preview: 'Your assistant asked to send it.', opens: 'held' },
  { subject: 'Won’t open', preview: 'The mailbox doesn’t answer.', opens: 'failed' },
  { subject: 'Reconnect to open', preview: 'The mailbox was disconnected.', opens: 'reconnect' },
  { subject: 'Changes while you edit', preview: 'Edit and save this one.', save: 'changed' },
  { subject: 'Sent while you edit', preview: 'Edit and save this one.', save: 'sent' },
  { subject: 'Save can’t be confirmed', preview: 'Edit and save this one.', save: 'failed' },
  { subject: 'Discard fails', preview: 'Stays in the list.', discard: 'failed' },
  { subject: 'Changed before it’s discarded', preview: 'Stays in the list.', discard: 'changed' },
  { subject: 'An earlier send is unconfirmed', preview: 'The app was closed in between.', unconfirmed: true, send: 'uncertain' },
  { subject: 'Unconfirmed, then refused', preview: 'Sending was stopped after the first try.', unconfirmed: true, send: 'refused', reason: 'frozen' },
  { subject: 'An earlier version is unconfirmed', preview: 'Changed on another phone after the first try.', earlier: true },
  { subject: 'Earlier sends can’t be checked', preview: 'Discard it from the list.' },
  { subject: '', preview: '', to: [] },
  { subject: 'A long subject that goes on for more than one line on every phone we make the app for', preview: 'Long text. '.repeat(120).trim(),
    to: ['maya@example.com', 'sam@example.com', 'theo@example.com', 'lina@example.com'] },
  ...Array.from({ length: 20 }, (_, i) => ({ subject: 'Follow-up ' + (i + 1), preview: 'A short reminder about our last conversation.' })),
];
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const pageSize = 30;

export function sampleRequest(workspaceId: string, scenario: DraftScenario = 'drafts', delay = 700, part?: [from: number, to: number]): Request {
  const start = Date.now();
  type Row = Pick<Case, 'send' | 'reason' | 'detail' | 'opens' | 'save' | 'discard' | 'running'> & { draft: Opened };
  let attempts = 0;
  const rows = new Map(cases.slice(...part ?? [0]).map((item, i) => {
    const id = 'sample-' + (i + 1);
    const { preview, edit, send, reason, detail, opens, save, discard, running, ...more } = item;
    const draft: Opened = {
      id, mailboxId: 'personal', mailbox: 'alex@example.com', version: id + '-v1', from: 'alex@example.com',
      // A few each day, newest first.
      writtenAt: new Date(start - (i < 4 ? i * 40 * 60000 + 60000 : i * 5.5 * 3600000)).toISOString(), replyTo: [], to: ['maya@example.com'], cc: [], bcc: [],
      text: [preview, edit?.signature, edit?.quote].filter(Boolean).join('\n\n'), attachments: [],
      edit: edit === undefined ? { body: preview, signature: null, quote: null } : edit, canEdit: true, canDiscard: true, canSend: true, held: false, unconfirmed: false, again: item.unconfirmed && !running ? 'again-0' : null, earlier: false, ...more,
    };
    return [id, { draft, send, reason, detail, opens, save, discard, running }] as [string, Row];
  }));
  const listed = ({ draft }: { draft: Opened }): Listed => ({ id: draft.id, mailboxId: draft.mailboxId, mailbox: draft.mailbox, writtenAt: draft.writtenAt!,
    subject: draft.subject, to: draft.to, preview: (draft.text ?? '').replace(/\s+/g, ' ').slice(0, 200),
    unconfirmed: draft.subject === 'Earlier sends can’t be checked' ? null : draft.unconfirmed || draft.earlier });

  return async (_path, options) => {
    const body = options?.body as { op: string; id: string; q?: string; cursor?: string; items?: { id: string; mailboxId: string; version?: string; writtenAt?: string }[]; sendAnyway?: boolean; version?: string; again?: string; name?: string;
      to: string[]; cc: string[]; bcc: string[]; subject: string; body?: string };
    if (scenario === 'loading' && body.op === 'list') return new Promise(() => {});
    await wait(delay);
    if (scenario === 'error') throw new Error('Offline');
    const reply = (value: object) => ({ workspaceId, ...value });
    if (body.op === 'list') {
      const all = scenario === 'clear' ? [] : [...rows.values()].map(listed)
        .filter(row => (row.subject + row.preview + row.to.join()).toLowerCase().includes((body.q ?? '').toLowerCase()));
      const from = Number(body.cursor ?? 0);
      return reply({ drafts: all.slice(from, from + pageSize), cursor: from + pageSize < all.length ? String(from + pageSize) : null,
        failed: scenario === 'clear' ? [] : [{ mailboxId: 'studio', mailbox: 'studio@example.org', reason: 'reconnect' },
          { mailboxId: 'archive', mailbox: 'archive@example.org', reason: 'unavailable' }] });
    }
    // Like the server: anything special is left out, and read when it is opened.
    if (body.op === 'open') return reply({ drafts: body.items!.flatMap(({ id }) => {
      const row = rows.get(id);
      return row && !row.opens && !row.draft.unconfirmed && !row.draft.earlier ? [row.draft] : [];
    }) });
    if (body.op === 'discard') return reply({ results: body.items!.map(({ id, mailboxId, version, writtenAt }) => {
      const now = rows.get(id)?.draft;
      const other = now && (version ? version !== now.version : writtenAt !== now.writtenAt);
      const status = other ? 'changed' : rows.get(id)?.discard ?? (rows.delete(id) ? 'discarded' : 'gone');
      return { id, mailboxId, status };
    }) });
    const row = rows.get(body.id);
    if (!row) return reply({ status: 'gone' });
    const { draft } = row;
    if (body.op === 'read') {
      if (row.opens === 'failed' || row.opens === 'reconnect') return reply({ status: 'failed', reason: row.opens === 'failed' ? 'unavailable' : 'reconnect' });
      if (row.opens) rows.delete(body.id);
      return reply(row.opens ? { status: row.opens } : { status: 'ok', draft });
    }
    const next = { ...draft, version: draft.version + '+', writtenAt: new Date().toISOString(), unconfirmed: false, again: null, earlier: draft.unconfirmed || draft.earlier };
    if (body.version !== draft.version) return reply({ status: 'changed' });
    if (body.op === 'file') return sendSample(body.name!, options!);
    if (body.op === 'look') return reply({ formatted: { html: '<p>Prices for <b>next year</b> are in the table below.</p>', links: [], colors: false, remote: 0, missing: 0, before: '', after: '' } });
    if (body.op === 'save') {
      if (row.save === 'changed') { row.save = undefined; row.draft = { ...next, subject: draft.subject + ' (changed)' }; return reply({ status: 'changed' }); }
      if (row.save === 'sent') rows.delete(body.id);
      if (row.save) return reply({ status: row.save, reason: 'unavailable' });
      const text = body.body ?? draft.edit?.body;
      row.draft = { ...next, to: body.to, cc: body.cc, bcc: body.bcc, subject: body.subject, edit: { ...draft.edit!, body: text ?? null },
        text: text == null ? draft.text : [text, draft.edit?.signature, draft.edit?.quote].filter(Boolean).join('\n\n') };
      return reply({ status: 'saved', draft: row.draft });
    }
    if (row.send === 'changed') { row.send = undefined; row.draft = { ...next, subject: draft.subject + ' (changed)' }; return reply({ status: 'changed' }); }
    if (row.send === 'collision' && !body.sendAnyway) return reply({ status: 'collision', by: 'Sam Lee', at: draft.writtenAt });
    if (row.send === 'uncertain' && (!body.again || body.again !== draft.again)) {
      row.draft = { ...draft, unconfirmed: true, again: row.running ? null : draft.again ?? 'again-' + ++attempts };
      return reply({ status: 'uncertain' });
    }
    // Without that address it goes out.
    const { address } = row.detail ?? {};
    if (row.send === 'refused' && (!address || [...draft.to, ...draft.cc, ...draft.bcc].includes(address))) return reply({ status: 'refused', reason: row.reason, detail: row.detail });
    if (!draft.to.length && !draft.cc.length && !draft.bcc.length) return reply({ status: 'refused', reason: 'recipients' });
    rows.delete(body.id);
    return reply({ status: row.send === 'held' ? 'held' : 'sent' });
  };
}
