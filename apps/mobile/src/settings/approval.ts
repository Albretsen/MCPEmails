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

/** Where the text typed for a request is kept, whichever version of it. */
export const requestKey = ({ id, createdAt, mailboxId }: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) => 'request/' + JSON.stringify([id, createdAt, mailboxId]);

/** The same request, whichever version of it. */
export function sameRequest(item: AttentionItem, change: Pick<ApprovalKey, 'id' | 'createdAt' | 'mailboxId'>) {
  return item.kind === 'approval' && item.id === change.id && item.createdAt === change.createdAt &&
    item.mailboxId === change.mailboxId;
}

/** The same version of a request. What was edited on this phone has a number of its own here, and a notification has the
 * server's: `here` in edits.ts knows both. */
export const sameVersion = (a: ApprovalKey, b: ApprovalKey, here: (key: ApprovalKey) => ApprovalKey = key => key) =>
  requestKey(a) === requestKey(b) && here(a).revision === here(b).revision;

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

/** Has the server compare a held saved draft with the inbox. After `changed` the request has a new version to load. */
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

/** `expired`: it ran out, and can be put back up. */
export type Unsaved = 'changed' | 'replaced' | 'gone' | 'expired' | 'draft_gone' | 'locked' | 'too_large' | 'invalid' | 'unknown';

/** Why an edit was not saved. `error` is the server's refusal, `now` the request as last read. */
export function unsaved(error: { status: number; reason?: string } | undefined, before: AttentionItem, now?: AttentionItem): Unsaved {
  if (!now) return 'gone';
  if (error?.reason === 'locked' || error?.reason === 'draft_gone') return error.reason;
  if (error?.status === 413) return 'too_large';
  if (now.revision !== before.revision) return sameEdit(before, now) ? 'changed' : 'replaced';
  if (error?.status === 400) return 'invalid';
  if (error?.status === 403) return 'locked';
  return 'unknown';
}

/** The entire email is here. Names and sizes alone never establish which file or original would be sent. */
const whole = ({ draft, edit, files, forward, formatted }: AttentionItem) =>
  !files?.length && !draft?.attachments?.length && !edit?.files?.length && !forward && !formatted;

/** Everything outside the fields a text edit can actually replace. */
const contextOf = ({ revision, expiresAt, draft, edit, subject, recipients, ...rest }: AttentionItem) => JSON.stringify(rest);

/**
 * The request that a text is saved to. One that ran out while somebody was writing is put back up first, without a
 * question: nothing is sent, and it is read and decided like any other. Undefined: it couldn’t be put back up.
 */
export async function savesTo(item: AttentionItem, { again, over, now, reload, ranOut, renew }: {
  /** The button that puts it back up was tapped. */
  again?: boolean;
  /** It ran out by the phone’s clock, which can know it before the account does. */
  over: boolean;
  now: () => AttentionItem | undefined;
  reload: () => Promise<unknown>;
  /** The account says that it ran out, and that it can be put back up. */
  ranOut: () => boolean;
  renew: () => Promise<AttentionItem | undefined>;
}): Promise<AttentionItem | undefined> {
  if (over && !again && now()) await reload();
  return again || !now() && ranOut() ? renew() : item;
}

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
  if (!sameEmail(base, item)) {
    // An earlier save that landed without its answer. Nothing of anyone else is replaced.
    if (sameRequest(item, base) && whole(base) && whole(item) && contextOf(base) === contextOf(item) &&
        confirmed({ attention: [item] }, { ...change, revision: base.revision }) &&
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
 * Whether two versions of a request are the same email for whoever has read one of them. A mail app that saves a draft
 * again as it was gives it another number. Files, the original of a forward and the look of formatted text are only named
 * here, and can be others under the same names. So of an email that has any of them, every version counts as another.
 */
export function sameEmail(a: AttentionItem, b: AttentionItem) {
  const email = ({ revision: _, expiresAt: __, ...rest }: AttentionItem) => JSON.stringify(rest);
  return sameRequest(a, b) && (a.revision === b.revision || whole(a) && whole(b) && email(a) === email(b));
}

/**
 * The request a screen shows. `moved`: a later version than the one it was opened
 * with, and another email than the one that was `read` there. That says so, and is
 * decided with new taps. `kept` is what an open editor holds on to, also when the
 * request is gone. Nothing else may: it keeps quiet about a later version.
 */
export function requestShown(rows: AttentionItem[], key: ApprovalKey, kept?: AttentionItem, read?: AttentionItem): { item?: AttentionItem; moved: boolean } {
  const latest = rows.find(row => sameRequest(row, key) && row.draft);
  if (kept) return { item: latest ?? kept, moved: false };
  const item = rows.find(row => row.id === key.id && row.mailboxId === key.mailboxId &&
    // Each failed sign-in moves this time. It is still the same problem.
    (row.kind === 'disconnected' || (row.revision === key.revision && row.createdAt === key.createdAt)));
  if (item || !latest || latest.revision <= key.revision) return { item, moved: false };
  return { item: latest, moved: !(read && sameEmail(read, latest)) };
}

/** `renew`: what a button says that puts the request back up for approval first, and then saves the text to it. */
export type Problem = [title: string, message: string, renew?: string];

/** The editor stays open after each of these, or opens again, with everything the person typed. */
export function unsavedMessage(why: Unsaved): Problem {
  switch (why) {
    case 'expired': return [t('This request expired'), t('Ask for approval again to keep your changes. You can then look at it once more before you approve.'),
      t('Ask for approval again')];
    case 'changed': return [t('Your changes aren’t saved yet'), t('The email changed in the meantime. Save again to use your text, or close the editor to see the latest version.')];
    case 'replaced': return [t('This request changed'), t('Your text can’t be added to the new version. Copy it if you need it, then close the editor to see the latest version.')];
    case 'gone': return [t('This request is no longer waiting'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'draft_gone': return [t('This email is no longer in the inbox'), t('Your changes weren’t saved. Your text is still here if you want to copy it.')];
    case 'locked': return [t('This email can’t be edited'), t('Change it in your mail app instead, then open this request again. Your text is still here if you want to copy it.')];
    case 'too_large': return [t('The files are too large'), t('Your changes weren’t saved. Remove a file or choose a smaller one, then save again.')];
    case 'invalid': return [t('Check the email'), t('Your changes aren’t saved yet. Check the recipients, the message and the send time, then save again.')];
    default: return [t('Couldn’t save your changes'), t('Your text is still here. Check your connection, then save again.')];
  }
}
