import { t } from '../i18n/index.ts';
import type { ApprovalKey } from './allow.ts';
import { scoped, type Request, type Scope, type ScopedReply } from './scoped.ts';
import { filesConfirmed, type EditAttachment } from '../approval/attachmentProtocol.ts';
import { addresses } from '../approval/addressUtils.ts';
import type { Draft } from '../approval/fixture.ts';
import type { AppData, ApprovalDraft, ApprovalChange, AttentionItem } from './contract.ts';

export function reviewDraft(draft: ApprovalDraft, mailbox: string): Draft {
  return {
    title: draft.subject, summary: draft.body, mailbox, recipient: draft.to.join(', '),
    cc: draft.cc.join(', '), bcc: draft.bcc.join(', '), scheduled: draft.sendAt, attachments: draft.attachments?.map(file => file.name) ?? [],
  };
}

/** Text of a request without the line that names its files, where they have rows of their own. Builds 11 and 14 have
 * no rows for files that are only listed beside the draft, so the server also names those above the text. */
export function withoutFileNames({ draft, files, notes }: AttentionItem, text: string) {
  const names = draft?.attachments?.length ? undefined : files?.map(file => file.name).join(', ');
  const line = names && notes?.find(note => note.endsWith(': ' + names));
  if (!line) return text;
  const [above, ...rest] = text.split('\n\n');
  return [above.split('\n').filter(note => note !== line).join('\n'), ...rest].filter((part, i) => part || i).join('\n\n');
}

/** What a person reads of a request. */
export function shownDraft(item: AttentionItem, mailbox: string): Draft {
  const draft = reviewDraft(item.draft!, mailbox);
  // Approving asks for a text. An email that is only files has this one.
  return { ...draft, summary: withoutFileNames(item, draft.summary) || draft.summary };
}

export function approvalEdit(item: AttentionItem, draft: Draft, attachments?: EditAttachment[]): ApprovalChange {
  const { id, createdAt, mailboxId, revision } = item;
  return {
    id, createdAt, mailboxId, revision, action: 'edit', ...(item.edit ? { keep: true as const } : {}),
    draft: {
      ...(attachments ? { attachments } : {}),
      subject: draft.title, body: item.edit ? draft.summary.trimEnd() : draft.summary, to: addresses(draft.recipient),
      cc: addresses(draft.cc), bcc: addresses(draft.bcc), sendAt: draft.scheduled,
    },
  };
}

/** The same request, whichever version of it. */
export function sameRequest(item: AttentionItem, change: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) {
  return item.kind === 'approval' && item.id === change.id && item.createdAt === change.createdAt &&
    item.mailboxId === change.mailboxId;
}

export function canAct(data: AppData, change: ApprovalChange) {
  return data.canWrite && data.attention.some(row => sameRequest(row, change) && row.draft && row.revision === change.revision &&
    (row.canDecide ?? data.noDelivery !== false) &&
    (change.action !== 'edit' || (change.keep ? !!row.edit : row.draft.editable ?? data.noDelivery !== false)));
}

// Validate the authoritative response before closing the editor or displaying success.
// A saved draft goes through two versions: one to claim it, one with the new text.
export function confirmed(data: Pick<AppData, 'attention'>, change: ApprovalChange) {
  const item = data.attention.find(row => row.id === change.id);
  if (change.action !== 'edit') return !item;
  const a = item?.draft;
  const b = change.draft;
  // With a kept part the shown text is longer than the words that were sent.
  const body = change.keep && b && (item?.edit?.body === b.body || a?.body.includes(b.body)) ? b.body : a?.body;
  return !!item && sameRequest(item, change) && item.revision > change.revision &&
    !!a && !!b && filesConfirmed(a.attachments, b.attachments) && body === b.body && a.subject === b.subject && a.sendAt === b.sendAt &&
    a.to.join(',') === b.to.join(',') && a.cc.join(',') === b.cc.join(',') && a.bcc.join(',') === b.bcc.join(',');
}

/** `blocked`: the draft got another sender or left its conversation, which this request doesn't show. */
export type DraftCheck = 'same' | 'changed' | 'gone' | 'blocked';

/** Has the server compare a held saved draft with the mailbox. After `changed` the request has a new version to load. */
export async function checkDraft(request: Request, scope: Scope, { id, mailboxId, createdAt, revision }: ApprovalKey, signal: AbortSignal) {
  const { status } = await scoped<ScopedReply & { status?: unknown }>(request, scope, '/held',
    { id, mailboxId, createdAt, revision }, signal, 15000);
  return status === 'changed' || status === 'gone' || status === 'blocked' ? status : 'same';
}

/**
 * Whether text typed for `before` can be saved to `now`, a later version of the
 * request. Not when another part is kept: words could be sent twice or left out.
 */
export function sameEdit(before: AttentionItem, now: AttentionItem) {
  const kept = ({ edit }: AttentionItem) => edit && JSON.stringify([edit.signature, edit.quote, edit.files, edit.fixed]);
  return kept(before) === kept(now) && before.draft?.editable === now.draft?.editable;
}

export type Unsaved = 'changed' | 'replaced' | 'gone' | 'draft_gone' | 'locked' | 'invalid' | 'unknown';

/** Why an edit was not saved. `error` is the server's refusal, `now` the request as last read. */
export function unsaved(error: { status: number; reason?: string } | undefined, before: AttentionItem, now?: AttentionItem): Unsaved {
  if (!now) return 'gone';
  if (error?.reason === 'locked' || error?.reason === 'draft_gone') return error.reason;
  if (now.revision !== before.revision) return sameEdit(before, now) ? 'changed' : 'replaced';
  if (error?.status === 400) return 'invalid';
  if (error?.status === 403) return 'locked';
  return 'unknown';
}

/** The words of two versions are the same, for example when only the claim of a saved draft moved the revision. */
const sameWords = (a: AttentionItem, b: AttentionItem) => a.revision === b.revision ||
  JSON.stringify([a.draft, a.edit]) === JSON.stringify([b.draft, b.edit]);

/** An open editor: the version it opened with, and the last one the person was told about. */
export type Editing = { opened: AttentionItem; base: AttentionItem };
type EditServer = {
  /** The request as last read. */
  now: () => AttentionItem | undefined;
  act: (change: ApprovalChange) => Promise<boolean>;
  refusal: () => { status: number; reason?: string } | undefined;
  reload: () => Promise<unknown>;
};

/**
 * Saves text typed for `base`. The phone usually has a newer version before the
 * server is asked, so the server alone never sees the conflict: a version the
 * person wasn’t told about is not replaced. Told once, the next save goes to it.
 */
export async function saveEdit({ opened, base }: Editing, draft: Draft, files: EditAttachment[] | undefined,
  { now, act, refusal, reload }: EditServer): Promise<{ saved: AttentionItem } | { why: Unsaved; base: AttentionItem }> {
  const item = now();
  if (!item) return { why: 'gone', base };
  if (!sameEdit(opened, item)) return { why: 'replaced', base };
  const change = approvalEdit(item, draft, files);
  if (!sameWords(base, item)) {
    // An earlier save that landed without its answer. Nothing of anyone else is replaced.
    if (confirmed({ attention: [item] }, { ...change, revision: base.revision }) &&
        (!item.edit || item.edit.body === change.draft!.body)) return { saved: item };
    return { why: 'changed', base: item };
  }
  if (await act(change)) return { saved: now() ?? item };
  const refused = refusal();
  if (refused) await reload();
  const latest = now();
  const why = unsaved(refused, item, latest);
  return { why, base: why === 'changed' ? latest! : base };
}

/**
 * The request a screen shows. `moved`: a later version than the one it was opened
 * with. That says so, and is decided with new taps. `kept` is what an editor or
 * a check holds on to, also when the request is gone.
 */
export function requestShown(rows: AttentionItem[], key: ApprovalKey, kept?: AttentionItem): { item?: AttentionItem; moved: boolean } {
  const latest = rows.find(row => sameRequest(row, key) && row.draft);
  if (kept) return { item: latest ?? kept, moved: false };
  const item = rows.find(row => row.id === key.id && row.mailboxId === key.mailboxId &&
    // Each failed sign-in moves this time. It is still the same problem.
    (row.kind === 'disconnected' || (row.revision === key.revision && row.createdAt === key.createdAt)));
  const moved = !item && !!latest && latest.revision > key.revision;
  return { item: moved ? latest : item, moved };
}

/** What an approval came to, as far as the answer shows: a send is queued first, and may be out already. */
export function approvedMessage(data: AppData | undefined, item: AttentionItem, now = Date.now()) {
  if (item.draft?.sendAt) return t('Schedule approved');
  const send = data?.noDelivery ? undefined : data?.activity?.find(row => row.kind === 'send' && row.approvalId === item.id);
  if (send?.status === 'sent') return t('Email sent');
  // Queued for later, for example by a sending limit.
  const later = send?.status === 'scheduled' && !!send.sendAt && Date.parse(send.sendAt) > now + 60_000;
  return send?.status === 'sending' || (send?.status === 'scheduled' && !later) ? t('Approved. Sending…') : t('Draft approved');
}

export type Problem = [title: string, message: string];

/** The editor stays open after each of these, with everything the person typed. */
export function unsavedMessage(why: Unsaved): Problem {
  switch (why) {
    case 'changed': return [t('Your changes aren’t saved yet'), t('The draft changed in the meantime. Save again to use your text, or close the editor to see the latest version.')];
    case 'replaced': return [t('This draft changed'), t('Your text can’t be added to the new version. Copy it if you need it, then close the editor to see the latest version.')];
    case 'gone': return [t('This request is no longer pending'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'draft_gone': return [t('The draft is no longer in the mailbox'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'locked': return [t('This draft can’t be edited here'), t('Change it in your mail app instead, then open this request again. Your text is still here if you want to copy it.')];
    case 'invalid': return [t('Check your draft'), t('Your changes weren’t accepted. Check the recipients, the message and the send time, then save again.')];
    default: return [t('Couldn’t verify your changes'), t('Your text is still here. Check your connection, then save again.')];
  }
}
