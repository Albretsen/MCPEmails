import { type AttachmentInfo, validFiles } from '../approval/attachmentProtocol.ts';
import { WorkspaceUnavailable } from '../auth/accountTransport.ts';
import type { AppData, ApprovalChange, ActivityCommand, AttentionItem, ActivityEntry, NotificationPreferences } from '../settings/contract.ts';
import { sampleRequest } from '../drafts/sample.ts';
import { everyKind, sampleFile, sendSample, troubles } from '../files/sample.ts';
import { forwarded, lookOf, messages } from './messageSample.ts';
import type { Options } from '../auth/fixtureClient.ts';
import type { BatchChange } from '../settings/batch.ts';
import type { HeldSample } from './model.ts';

// Fictional requests behind the real screens of a signed-in account. Development
// only, loaded by HeldPreview: nothing here reaches a server or a mailbox.
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const sampleUser = uuid(1);
const sampleWorkspace = uuid(2);
const mailboxId = uuid(3);
const email = 'alex@example.com';
// The same after the link is opened again, so that typed text finds its request.
const started = Date.now();
const ago = (minutes: number) => new Date(started - minutes * 60000).toISOString();
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));
/** How long an email stays as it is in `held-expiring` and `held-changing`. */
export const holds = 40_000;
/** In `held-problems` the connection is there this long, then gone for as long, once. */
export const breaks = 20_000;

const signature = 'Alex Berg\nSample Studio';
const quote = 'On Monday, Maya Lund wrote:\n> Can you confirm the delivery date?\n> We need the prints before Friday.';

function request(n: number, subject: string, body: string, more: Partial<AttentionItem> = {}): AttentionItem {
  const { edit, noEdit } = more;
  return {
    id: uuid(10 + n), mailboxId, kind: 'approval', subject, createdAt: ago(n * 7), recipients: ['maya@example.com'], revision: 1, canDecide: true,
    draft: { subject, body: [body, edit?.signature, edit?.quote].filter(Boolean).join('\n\n'), to: ['maya@example.com'], cc: [], bcc: [],
      sendAt: null, editable: !edit && !noEdit },
    ...more,
  };
}

function expired(n: number, subject: string, sendAt?: string): ActivityEntry {
  return { id: uuid(30 + n), mailboxId, kind: 'approval', status: 'expired', createdAt: ago(3000 + n), updatedAt: ago(60 + n), version: 'v1',
    subject, recipients: ['maya@example.com'], body: 'Hi Maya,\n\nThe prints are ready to collect.', canRenew: true, ...(sendAt ? { sendAt } : {}) };
}

const later = (minutes: number) => ago(-minutes);
/** What Activity shows about emails sent from this phone, after an approval and at a chosen time, and about requests that were not. */
function delivered(): ActivityEntry[] {
  const send = (n: number, minutes: number, subject: string, more: Partial<ActivityEntry>): ActivityEntry => ({ id: uuid(50 + n), mailboxId, kind: 'send',
    status: 'sent', createdAt: ago(minutes), updatedAt: ago(minutes), version: ago(minutes), subject, recipients: ['maya@example.com'], ...more });
  const approval = (n: number, minutes: number, subject: string, more: Partial<ActivityEntry> = {}) => send(n, minutes, subject,
    { kind: 'approval', status: 'approved', createdAt: ago(minutes + 12), version: '1', actor: 'You', assistant: 'Claude', ...more });
  const body = 'Hi Maya,\n\nThe prints arrive on Thursday. I’ll bring them to the studio.\n\nAlex';
  return [
    // Straight from Drafts: the server keeps no text of these.
    send(1, 4, 'Keys for the studio', { status: 'failed', sentBy: 'You', outcomeUnknown: true, reason: 'Delivery could not be confirmed. Check Sent before trying again.' }),
    send(2, 26, 'Invoice question', { status: 'failed', sentBy: 'You', reason: 'The message could not be sent.' }),
    send(3, 48, 'Lunch on Friday', { sentBy: 'You', attachmentNames: ['Menu.pdf'] }),
    // An approved email waits in the same queue as a scheduled one, so it has a time as well.
    send(4, 95, 'Delivery date', { approvalId: uuid(55), sendAt: ago(95), actor: 'You', body }),
    approval(5, 96, 'Delivery date', { body }),
    send(6, 1500, 'Plan for next week', { approvalId: uuid(57), sendAt: ago(1500), createdAt: ago(1620), actor: 'You', body }),
    approval(7, 1620, 'Plan for next week', { sendAt: ago(1500), body }),
    send(8, 1700, 'Reminder: Paper samples', { status: 'scheduled', sendAt: later(1500), actor: 'You', body, canManage: true }),
    send(9, 130, 'Order confirmation', { approvalId: uuid(60), status: 'failed', reason: 'The message could not be sent.', actor: 'You', body, canManage: true, canRetry: true }),
    approval(10, 131, 'Order confirmation', { body }),
    send(11, 200, 'Invitation to the opening', { approvalId: uuid(62), status: 'scheduled', sendAt: later(4000), actor: 'You', body, canManage: true }),
    approval(12, 200, 'Invitation to the opening', { sendAt: later(4000), body }),
    approval(13, 320, 'Discount for March', { status: 'rejected', assistant: 'ChatGPT', body }),
    // Expired and put up again: one is sent by now, one waits in Attention (`held-activity`), one nobody has asked for yet.
    approval(14, 9000, 'Paper prices', { status: 'expired', actor: undefined, renewedAs: uuid(65), body }),
    approval(15, 4400, 'Paper prices', { createdAt: ago(8900), body }),
    send(16, 4399, 'Paper prices', { approvalId: uuid(65), sendAt: ago(4400), actor: 'You', body }),
    approval(17, 400, 'Re: Frame sizes', { status: 'expired', actor: undefined, renewedAs: uuid(18), body }),
    { ...expired(5, 'Opening hours in January'), assistant: 'Claude' },
    { ...expired(6, 'Reminder: Framing course', ago(90)), assistant: 'ChatGPT' },
  ];
}

/** With `held-list`: more inboxes, and an email that wasn't sent. */
const others = [
  { id: uuid(4), email: 'studio@example.com', status: 'active' },
  { id: uuid(5), email: 'old.workshop@example.com', status: 'disconnected' },
];
const unsent: ActivityEntry = { id: uuid(99), mailboxId, kind: 'send', status: 'failed', createdAt: ago(500), updatedAt: ago(490), version: 'v1',
  subject: 'Paper samples', recipients: ['maya@example.com'], sendAt: ago(490), reason: 'The message could not be sent.' };
/** Every kind of row the list can have, and enough of them to scroll. */
function longList(): AttentionItem[] {
  const ask = (n: number, subject: string, first: string, { cc = [], bcc = [], attachments, sendAt = null, ...more }: Partial<AttentionItem> &
    Partial<Pick<NonNullable<AttentionItem['draft']>, 'cc' | 'bcc' | 'attachments' | 'sendAt'>> = {}): AttentionItem => {
    const body = `Hi,\n\n${first}\n\nAlex`;
    const item = request(100 + n, subject, body, { createdAt: ago(n * n * 9), assistant: n % 3 ? 'Claude' : 'ChatGPT', expiresAt: later(2880 - n * 80), edit: { body }, ...more });
    return { ...item, draft: { ...item.draft!, body: [item.notes?.join('\n'), body].filter(Boolean).join('\n\n'),
      to: item.recipients, cc, bcc, sendAt, ...(attachments ? { attachments } : {}) } };
  };
  const file = (n: number, name: string) => ({ id: uuid(80 + n), name, mime: 'application/pdf', size: 184320 });
  return [
    ask(0, 'Expires in a moment', 'Leave the list open. This request runs out after 90 seconds.', { expiresAt: later(1.5) }),
    ask(1, 'Offer for the autumn exhibition', 'Here is the offer we talked about, with prices for both sizes.', { expiresAt: later(40),
      recipients: ['maya@example.com', 'sam@example.com'], cc: ['lina@example.com'], attachments: [file(1, 'Offer.pdf'), file(2, 'Sizes.pdf')] }),
    ask(2, 'Invitation to the opening night', 'You are invited to the opening on Friday.', { sendAt: later(1500), mailboxId: others[0].id }),
    ask(3, 'Sent from an address that can’t be checked', 'The invoice is attached.', { senderWarning: 'sender_unverified', attachments: [file(3, 'Invoice.pdf')] }),
    ask(32, 'Replies go to another address', 'Can you send me the list of guests?', { createdAt: ago(100), notes: ['Replies go to: guests@example.com'] }),
    attach(ask(33, 'With a web page', 'The page for the opening is attached.', { createdAt: ago(120) }), ['Opening.html', 'Map.pdf']),
    ask(4, 'Someone else has to decide this one', 'We accept the offer.', { canDecide: false }),
    ask(5, 'A subject that is far too long for one line and goes on about frames, paper, delivery and the price of glass', 'The price of glass went up.',
      { recipients: ['a.very.long.address.for.the.framing.workshop@mail.example.com', 'sam@example.com'] }),
    ask(6, 'Approving fails', 'This one can’t be approved.'),
    ask(7, 'From an older server', 'It doesn’t say who asks, or when it expires.', { assistant: undefined, expiresAt: undefined }),
    ...Array.from({ length: 24 }, (_, i) => ask(8 + i, `Order ${2040 - i}`, 'Your order is ready to collect.', { recipients: [`customer${i + 1}@example.com`] })),
    { id: uuid(98), mailboxId: others[1].id, kind: 'disconnected', subject: 'Mailbox disconnected', createdAt: ago(300), recipients: [], revision: 0 },
    { id: unsent.id, mailboxId, kind: 'failed', subject: 'Scheduled send failed', createdAt: unsent.createdAt, recipients: [], revision: 0 },
  ];
}

const plan = new TextEncoder().encode('Prints on Thursday');
/** One whose files can be opened, taken out and added. */
const withFiles = (item: AttentionItem): AttentionItem =>
  ({ ...item, draft: { ...item.draft!, attachments: [{ id: 'plan', name: 'Plan.txt', mime: 'text/plain', size: plan.length }] } });
const saved = (body: string) => ({ saved: true, edit: { body } });
/** With files of these names, listed the way the server does. Those a draft can't hold are named in the text as well, for older builds. */
function attach(item: AttentionItem, names: string[]): AttentionItem {
  const files = names.map(sampleFile);
  const attachments = files.map(({ name, bytes }, i) => ({ id: 'sample-' + i, name, mime: 'application/octet-stream', size: bytes }));
  if (!item.saved && validFiles(attachments)) return { ...item, files, draft: { ...item.draft!, attachments } };
  const line = 'Attachments: ' + names.join(', ');
  return { ...item, files, notes: [line], edit: item.edit && { ...item.edit, files: names, fixed: ['attachments'] },
    draft: { ...item.draft!, body: line + '\n\n' + item.draft!.body, attachments: [] } };
}
const some = everyKind.slice(0, 3);
/** Files wherever an email can have them. The last one has those that don't open. */
const fileList = (): AttentionItem[] => [
  attach(request(1, 'A file of every kind', 'Hi Maya,\n\nHere is everything about the exhibition.', { edit: { body: 'Hi Maya,\n\nHere is everything about the exhibition.' } }), everyKind),
  attach(request(2, 'Files that can be taken out', 'Hi Maya,\n\nHere are the first three.', { edit: { body: 'Hi Maya,\n\nHere are the first three.' } }), some),
  attach(request(3, 'A saved draft with files', 'Hi Maya,\n\nI kept this one in Drafts.', saved('Hi Maya,\n\nI kept this one in Drafts.')), some),
  request(4, 'Fwd: Several files', 'Hi Maya,\n\nThese are the drawings.', { forward: true, noEdit: 'forward' }),
  request(5, 'Fwd: One file', 'Hi Maya,\n\nThis is the one I told you about.', { forward: true, noEdit: 'forward' }),
  attach(request(6, 'Files that stay closed', 'Hi Maya,\n\nNone of these opens, except one the second time.', { noEdit: 'requester' }), troubles),
];
/** In Activity the server still has the files of the first email, and only the names of the second. */
const filed = (): ActivityEntry[] => [true, undefined].map((open, i) => ({ id: uuid(70 + i), mailboxId, kind: 'approval', status: 'approved', createdAt: ago(60 + i), updatedAt: ago(50 + i),
  version: '1', subject: open ? 'Files that still open' : 'Only the names are kept', recipients: ['maya@example.com'], body: 'Hi Maya,\n\nHere are the files.',
  attachmentNames: some, files: some.map(name => ({ ...sampleFile(name), open })) }));
const items = (): Record<HeldSample, AttentionItem[]> => ({
  held: [
    withFiles(request(1, 'Re: Delivery date', 'Hi Maya,\n\nThe prints arrive on Thursday.', { edit: { body: 'Hi Maya,\n\nThe prints arrive on Thursday.', quote } })),
    request(2, 'Saved draft: as you left it', 'Hi Maya,\n\nThis one is still the same in Drafts.', saved('Hi Maya,\n\nThis one is still the same in Drafts.')),
    request(3, 'Saved draft: changed in the mailbox', 'Hi Maya,\n\nThis is the old text.', saved('Hi Maya,\n\nThis is the old text.')),
    request(4, 'Saved draft: gone from the mailbox', 'Hi Maya,\n\nSomeone deleted this draft.', saved('Hi Maya,\n\nSomeone deleted this draft.')),
    request(7, 'Saved draft: another sender in the mailbox', 'Hi Maya,\n\nThe sender of this draft changed.', saved('Hi Maya,\n\nThe sender of this draft changed.')),
    request(5, 'Re: Signed, with a quote', 'Hi Maya,\n\nYes, Friday works.', { edit: { body: 'Hi Maya,\n\nYes, Friday works.', signature, quote } }),
  ],
  'held-expiring': [request(6, 'Expires while you edit', 'Hi Maya,\n\nStart editing. This request expires after 40 seconds.', { assistant: 'Claude', edit: { body: 'Hi Maya,\n\nStart editing. This request expires after 40 seconds.', signature } })],
  'held-changing': [request(7, 'Changes while you edit', 'Hi Maya,\n\nStart editing. This request changes after 40 seconds.', { edit: { body: 'Hi Maya,\n\nStart editing. This request changes after 40 seconds.', signature } })],
  'held-problems': [
    // The server lets no malformed address through, but the same one twice.
    request(1, 'The same address twice', 'Hi Maya,\n\nThe prints arrive on Thursday.', { edit: { body: 'Hi Maya,\n\nThe prints arrive on Thursday.' } }),
    request(2, 'Approving fails', 'Hi Maya,\n\nThis one can’t be approved.', { edit: { body: 'Hi Maya,\n\nThis one can’t be approved.' } }),
  ].map((item, index) => index ? item : { ...item, draft: { ...item.draft!, cc: ['sam@example.com', 'maya@example.com'] } }),
  'held-list': longList(),
  'held-message': messageList(),
  'held-files': fileList(),
  'held-activity': [request(8, 'Re: Frame sizes', 'Hi Maya,\n\nThe frames are 50 by 70 cm.', { edit: { body: 'Hi Maya,\n\nThe frames are 50 by 70 cm.', signature, fixed: ['to', 'subject'] } })],
});

/** What an email can hold, and every reason why there is no Edit. */
const messageList = (): AttentionItem[] => messages.map(({ subject, body, to = ['maya@example.com'], cc = [], look, noEdit, forward }, i) => {
  const item = request(200 + i, subject, body, { createdAt: ago(i * 7 + 2), recipients: to, assistant: 'Claude', forward, noEdit, formatted: !!look || undefined,
    ...(noEdit === 'mailbox' ? { mailboxId: others[1].id } : {}), edit: noEdit ? undefined : { body } });
  return { ...item, draft: { ...item.draft!, to, cc, editable: false } };
});

function rewrite(item: AttentionItem, body: string): AttentionItem {
  return { ...item, revision: item.revision + 1, edit: { ...item.edit!, body },
    draft: { ...item.draft!, body: [body, item.edit?.signature, item.edit?.quote].filter(Boolean).join('\n\n') } };
}

type Place = { n: number; name?: string; attention: AttentionItem[]; activity: ActivityEntry[]; drafts: [from: number, to: number] };
const places: Place[] = [
  { n: 0, name: 'Sample Studio', attention: [request(1, 'Studio: Delivery date', 'Hi Maya,\n\nThe prints arrive on Thursday.'), request(2, 'Studio: New paper', 'Hi Maya,\n\nThe thicker paper is here.')],
    activity: [expired(1, 'Studio: Expired request')], drafts: [0, 6] },
  { n: 1, name: 'The Northern Workshop for Printing, Framing and Restoring Photographs and Old Maps',
    attention: [request(3, 'Workshop: Map repair', 'Hi Maya,\n\nThe map is ready on Monday.')], activity: [expired(2, 'Workshop: Expired request')], drafts: [6, 12] },
  { n: 2, attention: [], activity: [expired(5, 'No name: Expired request')], drafts: [27, 30] },
];
const placeId = (n: number) => `00000000-0000-4000-9000-${String(n + 1).padStart(12, '0')}`;
const lostId = placeId(places.length);

/** Three workspaces to switch between, and one this person was just removed from. */
export function workspacesRequest(delay = 500) {
  const listed = [...places.map(({ n, name }) => ({ id: placeId(n), name })), { id: lostId, name: 'You were removed from this one' }];
  const servers = new Map(places.map(place => [placeId(place.n), heldRequest('held', delay, { ...place, workspaces: listed })]));
  async function request<T>(path: string, options?: Options): Promise<T> {
    const server = servers.get(options?.workspaceId ?? placeId(0));
    if (!server) {
      await wait(delay);
      throw new WorkspaceUnavailable(options!.workspaceId!);
    }
    return server.request<T>(path, options);
  }
  return { request, stop: () => servers.forEach(server => server.stop()) };
}

/** Answers like the mobile API for the paths these screens use. `stop` ends its timers. */
export function heldRequest(sample: HeldSample, delay = 500, place?: Place & { workspaces: unknown }) {
  const workspaceId = place ? placeId(place.n) : sampleWorkspace;
  const preferences: NotificationPreferences = { enabled: false, payloadMode: 'private', quietStart: null, quietEnd: null, quietTimezone: null };
  const data: AppData = {
    user: { id: sampleUser, email }, workspaceId, workspaceName: 'Sample', chatEnabled: true, canWrite: true, noDelivery: false,
    mailboxes: [{ id: mailboxId, email, status: 'active' }, ...(sample === 'held-list' || sample === 'held-message' ? others : [])]
      .map(box => ({ ...box, provider: 'gmail', canEdit: true, policy: 'dashboard', notifications: preferences })),
    attention: place ? place.attention : items()[sample],
    ...(place ? { workspaceName: place.name, workspaces: place.workspaces } : {}),
    activity: place ? place.activity : sample === 'held-files' ? filed() : sample === 'held-activity' ? delivered() : sample === 'held-list' ? [unsent] : [expired(1, 'Expired: can be renewed'), expired(2, 'Expired: its send time has passed', ago(90)),
      expired(3, 'Expired: renewing fails'), expired(4, 'Expired: send time passed, renewing fails', ago(120))],
  };
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(tell => tell());
  const drafts = sampleRequest(workspaceId, 'drafts', 700, place?.drafts);
  const opened = Date.now();
  const down = () => sample === 'held-problems' && Date.now() - opened > breaks && Date.now() - opened < 2 * breaks;
  if (sample === 'held-expiring') data.attention = data.attention.map(item => ({ ...item, expiresAt: new Date(opened + holds).toISOString() }));
  /** The parts of a request that ran out. It has them again once it is put back up. */
  const parts = new Map<string, AttentionItem['edit']>();
  const timer = sample !== 'held-expiring' && sample !== 'held-changing' ? undefined : setTimeout(() => {
    if (sample === 'held-expiring') {
      data.attention.forEach(({ id, edit }) => parts.set(id, edit));
      const over = data.attention.map(({ id, subject, createdAt, expiresAt, assistant, draft }) =>
        ({ ...expired(0, subject), id, createdAt, updatedAt: expiresAt!, assistant, body: draft!.body }));
      data.attention = [];
      data.activity = [...over, ...data.activity!];
    } else data.attention = data.attention.map(item => rewrite(item, 'Hi Maya,\n\nYour assistant rewrote this text.'));
    changed();
  }, holds);

  const uploads = new Map<string, Uint8Array>([['plan', plan]]);
  // Queued first and sent a little later, as by the server.
  const sending = new Set<ReturnType<typeof setTimeout>>();
  function deliver({ id, subject, recipients, draft }: AttentionItem) {
    const at = new Date().toISOString();
    const entry: ActivityEntry = { id: id.replace(/^0{8}/, '00000001'), approvalId: id, mailboxId, kind: 'send', status: 'sending',
      createdAt: at, updatedAt: at, version: 'v1', subject, recipients, body: draft?.body };
    if (draft?.sendAt) Object.assign(entry, { status: 'scheduled', sendAt: draft.sendAt, canManage: true });
    else arrive(entry);
    data.activity = [entry, ...data.activity!];
  }
  function arrive({ id }: ActivityEntry) {
    sending.add(setTimeout(() => {
      const at = new Date().toISOString();
      data.activity = data.activity!.map(row => row.kind === 'send' && row.id === id ? { ...row, status: 'sent', updatedAt: at, version: at } : row);
      changed();
    }, 5000));
  }

  function decide({ id, action, draft, revision }: ApprovalChange, added: readonly Uint8Array[] = []) {
    const item = data.attention.find(row => row.id === id);
    if (!item || item.revision !== revision) throw Object.assign(new Error('Sample'), { status: 409 });
    if (/fails$/.test(item.subject)) throw Object.assign(new Error('Sample'), { status: 503 });
    if (action !== 'edit' || !draft) {
      data.attention = data.attention.filter(row => row !== item);
      const { subject, recipients, createdAt, assistant } = item;
      data.activity = [{ id, mailboxId, kind: 'approval', status: action === 'approve' ? 'approved' : 'rejected', createdAt, updatedAt: new Date().toISOString(),
        version: String(revision), subject, recipients, assistant, actor: 'You', body: item.draft?.body, sendAt: item.draft?.sendAt ?? undefined }, ...data.activity!];
      if (action === 'approve') deliver(item);
      return;
    }
    const { attachments, body, ...fields } = draft;
    const contents = added.values();
    const files = attachments && { attachments: attachments.map((file): AttachmentInfo => {
      if ('id' in file) return file;
      const id = 'file-' + uploads.size, bytes = contents.next().value!;
      uploads.set(id, bytes);
      return { id, name: file.name, mime: file.mime, size: bytes.length };
    }) };
    // A mailbox draft is claimed before the edited version is recorded.
    const claimed = item.saved ? { ...item, revision: item.revision + 1 } : item;
    const next = rewrite({ ...claimed, subject: draft.subject, recipients: draft.to, draft: { ...item.draft!, ...fields, ...files } }, body);
    data.attention = data.attention.map(row => row === item ? next : row);
  }
  function manage({ action, id, version, sendAt }: ActivityCommand) {
    if (action === 'renew') return renew(id, sendAt);
    const entry = data.activity?.find(row => row.kind === 'send' && row.id === id);
    if (entry?.version !== version || !entry.canManage) throw Object.assign(new Error('Sample'), { status: 409 });
    const at = new Date().toISOString();
    const next: ActivityEntry = { ...entry, version: at, updatedAt: at, ...(action === 'reschedule' ? { sendAt }
      : { status: action === 'cancel' ? 'cancelled' : 'sending', canManage: false, canRetry: false, reason: undefined }) };
    data.activity = data.activity!.map(row => row === entry ? next : row);
    if (action === 'retry') arrive(next);
  }
  function renew(id: string, sendAt?: string) {
    const entry = data.activity?.find(row => row.id === id);
    if (!entry?.canRenew || /fails$/.test(entry.subject)) throw Object.assign(new Error('Sample'), { status: 503 });
    const edit = parts.get(id) ?? { body: entry.body ?? '' };
    const item = request(Number(id.slice(-2)), entry.subject, edit.body, { createdAt: new Date().toISOString(), expiresAt: later(2880),
      assistant: entry.assistant, edit });
    if (sendAt) item.draft!.sendAt = sendAt;
    data.attention = [item, ...data.attention];
    data.activity = data.activity!.map(row => row === entry ? { ...row, canRenew: false, renewedAs: item.id } : row);
  }

  async function request_(path: string, options: Options = {}): Promise<unknown> {
    const { method = 'GET', body, signal, onEvent } = options;
    if (down()) { await wait(100); throw new TypeError('Network request failed'); }
    if (path === '/events') {
      onEvent?.('ready');
      const tell = () => onEvent?.('changed');
      const alive = setInterval(() => onEvent?.('alive'), 5000);
      listeners.add(tell);
      let broken: ReturnType<typeof setInterval> | undefined;
      await new Promise<void>(done => {
        signal?.addEventListener('abort', () => done(), { once: true });
        if (sample === 'held-problems') broken = setInterval(() => { if (down()) done(); }, 500);
      });
      clearInterval(broken);
      clearInterval(alive);
      listeners.delete(tell);
      return;
    }
    if (path === '/drafts') {
      const answer = await drafts(path, options as never);
      return answer && { user: data.user, ...answer as object };
    }
    await wait(delay);
    if (path === '/original') {
      const { id, file } = body as { id: string; file?: { name: string } };
      if (file) return sendSample(file.name, options);
      const several = /Several/.test(data.attention.find(row => row.id === id)!.subject);
      return { user: data.user, workspaceId, original: several ? { ...forwarded, attachments: everyKind.map(sampleFile).map(({ name, bytes }) => ({ filename: name, size_bytes: bytes })) } : forwarded };
    }
    if (path === '/formatted') return { user: data.user, workspaceId, formatted: await lookOf(data.attention.find(row => row.id === (body as { id: string }).id)!, delay * 12) };
    if (path === '/settings/approval') { decide(body as ApprovalChange, options.files); changed(); }
    else if (path === '/settings/approvals') {
      const { action, items } = body as BatchChange;
      const results = items.map(key => {
        try { decide({ ...key, action }); return { id: key.id, outcome: 'done' }; } catch { return { id: key.id, outcome: 'failed' }; }
      });
      changed();
      return { ...structuredClone(data), results };
    }
    else if (path === '/settings' && method === 'PATCH') manage(body as ActivityCommand);
    else if (path === '/held') {
      const item = data.attention.find(row => row.id === (body as { id: string }).id);
      const status = item?.revision === 1 && /changed/.test(item.subject) ? 'changed' : item && /gone/.test(item.subject) ? 'gone' : item && /another sender/.test(item.subject) ? 'blocked' : 'same';
      if (item && status === 'changed') data.attention = data.attention.map(row => row === item ? rewrite(row, 'Hi Maya,\n\nThis is the new text from the mailbox.') : row);
      return { user: data.user, workspaceId, status };
    } else if (path === '/settings/attachment') {
      const { id, attachmentId = '', name } = body as { id: string; attachmentId?: string; name?: string };
      const listed = data.attention.find(row => row.id === id)?.draft?.attachments?.find(file => file.id === attachmentId);
      const added = uploads.get(attachmentId);
      return added ? options.onBytes?.(added, added.length) : sendSample(name ?? listed!.name, options);
    }
    else if (path !== '/settings') throw Object.assign(new Error('Not in the sample'), { status: 503 });
    return structuredClone(data);
  }
  return { request: request_ as <T>(path: string, options?: Options) => Promise<T>, stop: () => { clearTimeout(timer); sending.forEach(clearTimeout); listeners.clear(); } };
}
