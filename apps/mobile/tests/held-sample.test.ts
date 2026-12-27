import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { heldRequest, holds, sampleUser, workspacesRequest } from '../src/attention/heldSample.ts';
import { heldSamples } from '../src/attention/model.ts';
import { previewMatches } from '../src/approval/attachmentProtocol.ts';
import { approvalEdit, canAct, checkDraft, confirmed, requestShown, reviewDraft, sameEdit, sameEmail, saveEdit, savesTo, unsaved, type Editing } from '../src/settings/approval.ts';
import { attentionGroups, rowActs, rowSays } from '../src/settings/attentionRows.ts';
import { batchChange } from '../src/settings/batch.ts';
import { noEdit } from '../src/approval/noEdit.ts';
import type { FileItem } from '../src/files/loader.ts';
import { activityFiles, filesOf } from '../src/files/server.ts';
import { page } from '../src/message/document.ts';
import { loadFormatted } from '../src/message/formatted.ts';
import { linkCard } from '../src/message/links.ts';
import { approvalKey } from '../src/settings/allow.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { createDecisions } from '../src/settings/decisionQueue.ts';
import { canRecover, recovered } from '../src/settings/recovery.ts';
import { loadOriginal } from '../src/settings/original.ts';
import { workspaceOptions, workspaceVisit } from '../src/settings/workspace.ts';
import { WorkspaceUnavailable } from '../src/auth/accountTransport.ts';
import { previewTarget } from '../src/onboarding/entry.ts';
import { needsTime, statusOf, stories, unconfirmed } from '../src/activity/timeline.ts';
import type { ActivityCommand, ApprovalChange, AppData, AttentionItem } from '../src/settings/contract.ts';
import type { Request } from '../src/settings/scoped.ts';
import { createUndo, times } from '../src/ui/undo.ts';

const signal = new AbortController().signal;

test('every held sample passes the checks of the real screens', async () => {
  for (const name of heldSamples) {
    const { request, stop } = heldRequest(name, 0);
    const data = await createSettingsClient(request).load();
    assert.equal(data.user.id, sampleUser);
    // A person can edit it, or is told why not.
    assert.ok(data.attention.every(item => item.kind !== 'approval' || item.draft && (item.edit ? !item.noEdit : noEdit(item.noEdit))));
    stop();
  }
});

test('the long list has every kind of row, and what is decided there leaves it', async () => {
  const { request, stop } = heldRequest('held-list', 0);
  const client = createSettingsClient(request);
  const data = await client.load();
  const [requests, problems] = attentionGroups(data.attention).map(group => group.data);
  assert.ok(requests.length > 25);
  assert.deepEqual(problems.map(item => item.kind), ['disconnected', 'failed']);
  const swipes = new Set(requests.map(item => rowActs(item, data, undefined).lead));
  assert.deepEqual([...swipes].sort(), ['approve', 'open', undefined]);
  // One tells only in the server's extra lines where the answers go, and one only there that it has files.
  assert.deepEqual(requests.filter(item => /^Replies/.test(rowSays(item, data).check)).map(item => rowActs(item, data, undefined).lead), ['open']);
  assert.ok(requests.some(item => item.files && !item.draft!.attachments!.length && rowSays(item, data).files === 2 && rowActs(item, data, undefined).lead === 'approve'));
  const [first, second] = requests;
  const fails = requests.find(item => /fails$/.test(item.subject))!;
  const outcomes: unknown[] = [];
  const after = await client.decideAll(batchChange([first, second, fails], 'reject'), results => { outcomes.push(...results.values()); });
  stop();
  assert.deepEqual(outcomes, ['done', 'done', 'failed']);
  assert.equal(after.attention.length, data.attention.length - 2);
});

test('the message samples have every reason without Edit, and show how each email looks', async () => {
  const { request, stop } = heldRequest('held-message', 0);
  const data = await createSettingsClient(request).load();
  assert.deepEqual([...new Set(data.attention.flatMap(item => item.noEdit ?? []))].sort(), ['draft', 'formatting', 'forward', 'mailbox', 'requester']);
  assert.ok(data.attention.some(item => item.recipients.length > 5));
  const scope = { userId: sampleUser, workspaceId: data.workspaceId };
  const looks = data.attention.filter(item => item.formatted);
  assert.ok(looks.length >= 5 && looks.every(item => item.noEdit));
  for (const item of looks) {
    const load = () => loadFormatted(request as Request, scope, item, signal);
    if (/fails/.test(item.subject)) await assert.rejects(load());
    const formatted = (await load())!;
    const { html, links } = page(formatted, { dark: true, scale: 1, ink: '#fff', body: '#ddd', blue: '#99f', line: '#333', wash: '#222', error: '#f99' });
    assert.ok([...html.matchAll(/href="([^"]*)"/g)].every(([, href]) => links[Number(/^link:(\d+)$/.exec(href)?.[1])]), item.subject);
    // Every word of the text is in it, and the other way round.
    const words = (text: string) => text.replace(/[\s•[\]]+/g, ' ').trim();
    const shown = html.replace(/^[\s\S]*<main>|<\/main>[\s\S]*$/g, '').replace(/<a [^>]*href="link:(\d+)"[^>]*>(.*?)<\/a>(?: <span class="place">[^<]*<\/span>)?/g, (_, index, said) =>
      said + (links[index].text === linkCard(links[index]).copy || !/^https?:/.test(links[index].href) ? '' : ` (${links[index].href})`));
    assert.equal(words(shown.replace(/<[^>]*>/g, ' ')).replace(/ (?=[.,)])/g, ''), words(item.draft!.body).replace(/ (?=[.,)])/g, ''), item.subject);
  }
  stop();
});

test('the file sample has files everywhere, and those that do not open say so', async () => {
  const { request, stop } = heldRequest('held-files', 0);
  const data = await createSettingsClient(request).load();
  const [kinds, some, draft, several, single, closed] = data.attention;
  const open = async ({ load }: FileItem) => {
    let size = 0;
    return await load!(piece => { size += piece.length; }, signal) ?? size;
  };
  // A page has no place in a draft of an older build. It is listed, and the form keeps it.
  assert.deepEqual([kinds.draft!.attachments, kinds.edit!.fixed, kinds.files!.length], [[], ['attachments'], 7]);
  // The line that names them for older builds is gone by the time a page shows it.
  assert.deepEqual([kinds.notes!.length, kinds.draft!.body], [1, kinds.edit!.body]);
  assert.deepEqual([some.draft!.attachments!.length, some.edit!.fixed], [3, undefined]);
  for (const file of filesOf(request, '/settings/attachment', approvalKey(kinds), kinds.files!)) assert.equal(await open(file), file.bytes, file.name);
  for (const file of filesOf(request, '/original', approvalKey(draft), draft.files!)) assert.equal(await open(file), file.bytes, file.name);
  const scope = { userId: sampleUser, workspaceId: data.workspaceId! };
  for (const [item, count] of [[several, 7], [single, 1]] as const) {
    const original = await loadOriginal(request, scope, approvalKey(item), signal);
    assert.ok(original.status === 'ok' && original.attachments.length === count);
    for (const file of original.attachments) assert.ok(await open(file), file.name);
  }
  const [program, fails, second, large] = filesOf(request, '/settings/attachment', approvalKey(closed), closed.files!);
  assert.ok(await open(program));
  await assert.rejects(open(fails));
  await assert.rejects(open(second));
  assert.ok(await open(second));
  assert.equal(await open(large), 'too_large');
  // Activity: the files of one email are still there, of the other only their names.
  const [kept, named] = data.activity!.map(entry => activityFiles(request, entry));
  assert.equal(await open(kept[0]), kept[0].bytes);
  assert.deepEqual(named.map(file => file.load), [undefined, undefined, undefined]);
  stop();
});

test('the activity sample has every outcome of a send', async () => {
  const { request, stop } = heldRequest('held-activity', 0);
  const { activity } = await createSettingsClient(request).load();
  stop();
  const direct = activity!.filter(row => row.sentBy);
  assert.deepEqual(direct.map(row => [row.status, unconfirmed(row)]), [['failed', true], ['failed', false], ['sent', false]]);
  const joined = stories(activity!).filter(({ requests, sends }) => requests.length && sends.length);
  assert.deepEqual(joined.map(story => [story.requests.length, statusOf(story).state]), [[1, 'sent'], [1, 'sent'], [1, 'failed'], [1, 'scheduled'], [2, 'sent']]);
  const states = stories(activity!).map(story => statusOf(story).state);
  for (const state of ['sent', 'scheduled', 'failed', 'unconfirmed', 'rejected', 'expired', 'again']) assert.ok(states.includes(state as never), state);
});

test('a send in the sample can be cancelled, moved and tried again', async () => {
  const { request, stop } = heldRequest('held-activity', 0);
  const client = createSettingsClient(request);
  let data = await client.load();
  const run = async (subject: string, action: ActivityCommand['action'], sendAt?: string) => {
    const { id, version, createdAt } = data.activity!.find(row => row.kind === 'send' && row.subject === subject)!;
    const command: ActivityCommand = { action, id, mailboxId: data.mailboxes[0].id, createdAt, version, ...(sendAt ? { sendAt } : {}) };
    assert.ok(canRecover(data, command), action);
    data = await client.recover(command);
    assert.ok(recovered(data, command), action);
    await assert.rejects(client.recover(command), 'the version is an old one now');
  };
  await run('Reminder: Paper samples', 'reschedule', new Date(Date.now() + 7200000).toISOString());
  await run('Reminder: Paper samples', 'cancel');
  await run('Order confirmation', 'retry');
  stop();
});

test('a held sample can be edited, and answers the mailbox check like the server', async () => {
  const { request, stop } = heldRequest('held', 0);
  const client = createSettingsClient(request);
  const data = await client.load();
  const signed = data.attention.find(item => item.edit?.signature && item.edit.quote)!;
  const draft = { ...reviewDraft(signed.draft!, 'alex@example.com'), summary: 'Hello' };
  const change = approvalEdit(signed, draft);
  assert.ok(canAct(data, change));
  assert.ok(confirmed(await client.changeApproval(change), change));
  const scope = { userId: sampleUser, workspaceId: data.workspaceId };
  const saved = data.attention.filter(item => item.saved);
  const found = await Promise.all(saved.map(item => checkDraft(request as Request, scope, item, signal)));
  assert.deepEqual(found, ['same', 'changed', 'gone', 'blocked']);
  const mailbox = saved[0];
  const updated = await client.changeApproval(approvalEdit(mailbox, { ...reviewDraft(mailbox.draft!, ''), summary: 'New time' }));
  assert.equal(updated.attention.find(row => row.id === mailbox.id)!.revision, mailbox.revision + 2);
  stop();
});

test('a held sample with files can lose one, get another and show it again', async () => {
  const { request, stop } = heldRequest('held', 0);
  const client = createSettingsClient(request);
  const data = await client.load();
  const item = data.attention.find(row => row.draft?.attachments)!;
  const photo = { name: 'Photo.jpg', mime: 'image/jpeg', bytes: Uint8Array.of(0, 1, 2, 3) };
  const change = approvalEdit(item, reviewDraft(item.draft!, 'alex@example.com'), [...item.draft!.attachments!, photo]);
  const saved = await client.changeApproval(change);
  assert.ok(confirmed(saved, change));
  const [plan, added] = saved.attention.find(row => row.id === item.id)!.draft!.attachments!;
  const open = async (attachmentId: string) => {
    const got: Uint8Array[] = [];
    await request('/settings/attachment', { method: 'POST', body: { attachmentId }, onBytes: piece => { got.push(piece); } });
    return got;
  };
  assert.equal(new TextDecoder().decode((await open(plan.id))[0]), 'Prints on Thursday');
  assert.deepEqual(await open(added.id), [photo.bytes]);
  stop();
});

test('expired samples renew, need a new time when theirs has passed, or fail', async () => {
  const { request, stop } = heldRequest('held', 0);
  const client = createSettingsClient(request);
  const data = await client.load();
  const command = (row: NonNullable<AppData['activity']>[0]): ActivityCommand => ({ action: 'renew', id: row.id, mailboxId: row.mailboxId,
    createdAt: row.createdAt, version: row.version, ...(needsTime(row) ? { sendAt: new Date(Date.now() + 3600000).toISOString() } : {}) });
  const [plain, timed, ...failing] = data.activity!;
  assert.deepEqual(data.activity!.map(needsTime), [false, true, false, true]);
  for (const row of [plain, timed]) {
    assert.ok(canRecover(data, command(row)));
    assert.ok(recovered(await client.recover(command(row)), command(row)));
  }
  for (const row of failing) await assert.rejects(client.recover(command(row)));
  stop();
});

test('a request that expires or changes during an edit is noticed before anything is saved', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [name, why] of [['held-expiring', 'gone'], ['held-changing', 'changed']] as const) {
    const { request, stop } = heldRequest(name, 0);
    const get = async () => { const answer = request<AppData>('/settings'); t.mock.timers.tick(0); return answer; };
    const [opened] = (await get()).attention;
    t.mock.timers.tick(holds);
    const [now] = (await get()).attention;
    assert.equal(unsaved({ status: 409, reason: 'changed' }, opened, now), why);
    // Only the text is new, so saving again may use the person's own.
    assert.ok(!now || sameEdit(opened, now));
    stop();
  }
});

test('text typed until a request ran out goes to the one that is put back up in its place', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { request, stop } = heldRequest('held-expiring', 0);
  const client = createSettingsClient(request);
  const answer = async <T>(asked: Promise<T>) => { t.mock.timers.tick(0); return asked; };
  const [opened] = (await answer(client.load())).attention;
  assert.ok(Date.parse(opened.expiresAt!) > Date.now());
  t.mock.timers.tick(holds);
  const data = await answer(client.load());
  const entry = data.activity!.find(row => row.id === opened.id)!;
  assert.deepEqual([entry.status, entry.canRenew, entry.createdAt], ['expired', true, opened.createdAt]);
  const command: ActivityCommand = { action: 'renew', id: entry.id, mailboxId: entry.mailboxId, createdAt: entry.createdAt, version: entry.version };
  assert.ok(canRecover(data, command));
  const renewed = await answer(client.recover(command));
  assert.ok(recovered(renewed, command));
  const next = renewed.attention.find(row => row.id === renewed.activity!.find(row => row.id === opened.id)!.renewedAs)!;
  assert.notEqual(next.id, opened.id);
  // It has the same parts, or nothing typed for the first could be saved to it.
  assert.ok(sameEdit(opened, next));
  const draft = { ...reviewDraft(opened.draft!, 'alex@example.com'), summary: 'What I typed' };
  const change = approvalEdit(next, draft);
  assert.ok(canAct(renewed, change));
  assert.ok(confirmed(await answer(client.changeApproval(change)), change));
  stop();
});

const screen = readFileSync('src/settings/RequestScreen.tsx', 'utf8');
const held: AttentionItem = {
  id: 'r', mailboxId: 'box', kind: 'approval', createdAt: '2026-12-24T09:00:00Z', subject: 'S', recipients: ['maya@example.com'], revision: 1, canDecide: true,
  edit: { body: 'Old', signature: 'Alex' },
  draft: { subject: 'S', body: 'Old\n\nAlex', to: ['maya@example.com'], cc: [], bcc: [], sendAt: null, editable: false },
};
const version = (revision: number, body: string, more: Partial<AttentionItem> = {}): AttentionItem => ({ ...held, revision,
  edit: { ...held.edit!, body }, draft: { ...held.draft!, body: body + '\n\nAlex' }, ...more });
const mine = { ...reviewDraft(held.draft!, 'alex@example.com'), summary: 'Mine' };

/** A phone that already read `now`, in front of a server that accepts whatever the phone names. */
function phone(now: AttentionItem | undefined, answer: 'saves' | 'silent' | { status: number; reason?: string } = 'saves') {
  const asked: ApprovalChange[] = [];
  const server = {
    now: () => now, reload: async () => {},
    refusal: () => typeof answer === 'object' ? answer : undefined,
    act: async (change: ApprovalChange) => {
      asked.push(change);
      if (answer === 'saves') now = version(change.revision + 1, change.draft!.body);
      return answer === 'saves';
    },
  };
  return { asked, set: (item?: AttentionItem) => { now = item; }, save: (editing: Editing, draft = mine) => saveEdit(editing, draft, undefined, server) };
}

test('an edit never replaces a version the person was not told about, and saves over it once they were', async () => {
  const { save, asked, set } = phone(version(2, 'Rewritten'));
  const first = await save({ opened: held, base: held });
  assert.deepEqual(first, { why: 'changed', base: version(2, 'Rewritten') });
  assert.equal(asked.length, 0);
  // It changed once more while the message was open.
  set(version(3, 'Rewritten again'));
  const second = await save({ opened: held, base: version(2, 'Rewritten') });
  assert.ok('why' in second && second.why === 'changed' && second.base.revision === 3);
  assert.equal(asked.length, 0);
  assert.ok('saved' in await save({ opened: held, base: second.base }));
  assert.deepEqual(asked.map(change => [change.revision, change.draft!.body]), [[3, 'Mine']]);
});

test('an edit without a conflict saves at once', async () => {
  const same = phone(held);
  assert.ok('saved' in await same.save({ opened: held, base: held }));
  // Claiming a saved draft moves the revision, not the words.
  const claimed = phone({ ...held, revision: 2 });
  assert.ok('saved' in await claimed.save({ opened: held, base: held }));
  assert.equal(claimed.asked[0].revision, 2);
  // The answer to an earlier save was lost. The request holds exactly this text.
  const landed = phone(version(2, 'Mine'));
  assert.deepEqual(await landed.save({ opened: held, base: held }), { saved: version(2, 'Mine') });
  assert.equal(landed.asked.length, 0);
  // Not when somebody added to it.
  assert.ok('why' in await phone(version(2, 'Mine and more')).save({ opened: held, base: held }));
});

test('matching text cannot carry an autosave or a decision across unverified content or a new warning', async () => {
  for (const extra of [{ formatted: true }, { forward: true }, { files: [{ name: 'Same.pdf', bytes: 7 }] },
    { senderWarning: 'sender_failed' }, { notes: ['Another address'] }]) {
    const opened = 'senderWarning' in extra || 'notes' in extra ? held : { ...held, ...extra };
    for (const body of ['Old', 'Mine']) {
      const current = version(2, body, extra);
      const app = phone(current);
      assert.deepEqual(await app.save({ opened, base: opened }), { why: 'changed', base: current });
      assert.deepEqual(app.asked, []);
    }
  }
});

test('a request that ran out while somebody was writing goes back up when they save', async () => {
  const next = version(1, 'Old', { id: 'next' });
  /** `waits`: whether the phone still lists it, and whether it does after asking again. */
  async function save(waits: [now: boolean, later?: boolean], more: { over?: boolean; again?: boolean; ranOut?: boolean; fails?: boolean } = {}) {
    const did: string[] = [];
    const to = await savesTo(held, { over: false, ...more, now: () => waits[0] ? held : undefined, ranOut: () => more.ranOut ?? !waits[0],
      reload: async () => { did.push('read'); waits = [!!waits[1]]; }, renew: async () => { did.push('renew'); return more.fails ? undefined : next; } });
    return [to?.id, ...did];
  }
  assert.deepEqual(await save([true]), ['r']);
  assert.deepEqual(await save([false]), ['next', 'renew']);
  // The phone's clock is first to know it, or it is wrong.
  assert.deepEqual(await save([true, false], { over: true }), ['next', 'read', 'renew']);
  assert.deepEqual(await save([true, true], { over: true }), ['r', 'read']);
  assert.deepEqual(await save([false], { over: true }), ['next', 'renew']);
  // Decided by somebody else, or it can't be put back up. Saving to it says so.
  assert.deepEqual(await save([false], { ranOut: false }), ['r']);
  assert.deepEqual(await save([false], { fails: true }), [undefined, 'renew']);
  // The button in the sheet, after that.
  assert.deepEqual(await save([false], { again: true, ranOut: false }), ['next', 'renew']);
});

test('an edit that can not be saved says why, and moves on only past a change', async () => {
  const saveTo = (now: AttentionItem | undefined, answer?: Parameters<typeof phone>[1]) => phone(now, answer).save({ opened: held, base: held });
  assert.deepEqual(await saveTo(undefined), { why: 'gone', base: held });
  assert.deepEqual(await saveTo(version(2, 'New', { edit: { body: 'New', signature: 'Other' } })), { why: 'replaced', base: held });
  assert.deepEqual(await saveTo(held, 'silent'), { why: 'unknown', base: held });
  assert.deepEqual(await saveTo(held, { status: 409, reason: 'draft_gone' }), { why: 'draft_gone', base: held });
  // The server saw the newer version first.
  const late = phone(held, { status: 409, reason: 'changed' });
  const server = { now: () => late.asked.length ? version(2, 'Rewritten') : held, reload: async () => {},
    refusal: () => ({ status: 409 }), act: async (change: ApprovalChange) => { late.asked.push(change); return false; } };
  assert.deepEqual(await saveEdit({ opened: held, base: held }, mine, undefined, server), { why: 'changed', base: version(2, 'Rewritten') });
});

test('the request screen keeps the version an edit is about, also through a lock', () => {
  assert.match(screen, /saveEdit\(\{ opened: kept\?\.item \?\? item, base: base\.current \?\? item \}/);
  assert.match(screen, /base\.current = typing\?\.base \?\? mine\.item;/);
  assert.match(screen, /base\.current = result\.base;[\s\S]{0,250}drafting\?\.set\(requestKey\(to\), \{ \.\.\.typing, base: result\.base \}/);
  // After the request ran out, everything typed goes along to the new one before anything is saved.
  assert.match(screen, /if \(to !== item\) moveTo\(to\);\s+const result = await saveEdit\(/);
  assert.doesNotMatch(screen, /approvalEdit\(/);
});

test('a second request on top of the first leaves the first edit alone', async () => {
  const other = version(4, 'Somebody else', { id: 'other', createdAt: '2026-12-24T10:00:00Z' });
  // Compared with the other request, nobody could save a draft that did not change.
  const mixed = await phone(held).save({ opened: held, base: other });
  assert.ok('why' in mixed && mixed.why === 'changed');
  assert.ok('saved' in await phone(held).save({ opened: held, base: held }));
  // So each screen has its own, and what is above the screens has none to share.
  const component = screen.slice(screen.indexOf('export function RequestScreen('));
  for (const own of [/const \[held, hold\] = useState</, /const read = useRef</, /const base = useRef</]) assert.match(component, own);
  assert.doesNotMatch(readFileSync('src/settings/Dashboard.tsx', 'utf8'), /\bheld, hold\b|\bbase = useRef|\bread = useRef/);
});

test('a request that changes while it is read shows the new version and says so', () => {
  const newer = version(2, 'Rewritten');
  assert.deepEqual(requestShown([held], held), { item: held, moved: false });
  assert.deepEqual(requestShown([newer], held), { item: newer, moved: true });
  assert.deepEqual(requestShown([], held), { item: undefined, moved: false });
  // Another request, an older answer, or a version this person can't read.
  assert.equal(requestShown([{ ...newer, createdAt: '2026-12-24T10:00:00Z' }], held).item, undefined);
  assert.equal(requestShown([held], newer).item, undefined);
  assert.equal(requestShown([{ ...newer, draft: undefined }], held).item, undefined);
  // An open editor follows it by itself, and stays when it is gone.
  assert.deepEqual(requestShown([newer], held, held), { item: newer, moved: false });
  assert.deepEqual(requestShown([], held, held), { item: held, moved: false });
  // Nothing but the editor may hold it: comparing a saved draft with the inbox takes seconds, and the page has to say when it changed.
  const page = readFileSync('src/settings/RequestScreen.tsx', 'utf8');
  assert.deepEqual([page.match(/\bfollow\b/g)?.length, page.match(/\bhold\(/g)?.length], [2, 2]);
  assert.match(page, /const follow = [\s\S]+ hold: follow,/);
});

test('a new number for the same email is no change, and anything the app can’t compare is one', async t => {
  const plain = { ...held, notes: ['Replies go to: desk@example.com'], expiresAt: '2026-12-26T09:00:00Z' };
  // The claim of a saved draft, or a mail app that saved it again as it was.
  const same = { ...plain, revision: 2, expiresAt: '2026-12-27T09:00:00Z' };
  assert.ok(sameEmail(plain, same));
  assert.deepEqual(requestShown([same], plain, undefined, plain), { item: same, moved: false });
  // The app was closed in between, so nobody knows what was read.
  assert.deepEqual(requestShown([same], plain), { item: same, moved: true });
  const { draft, edit } = same;
  const others: Partial<AttentionItem>[] = [
    { draft: { ...draft!, body: 'Rewritten\n\nAlex' } }, { draft: { ...draft!, bcc: ['kim@example.com'] } }, { draft: { ...draft!, sendAt: '2027-01-04T08:00:00.000Z' } },
    { edit: { ...edit!, signature: 'Sam' } }, { notes: ['Replies go to: other@example.com'] }, { notes: undefined }, { senderWarning: 'sender_failed' },
  ];
  for (const other of others) assert.ok(requestShown([{ ...same, ...other }], plain, undefined, plain).moved, JSON.stringify(other));
  // These are only named: what is in them can be another one under the same name.
  const named: Partial<AttentionItem>[] = [{ files: [{ name: 'plan.pdf', bytes: 9 }] }, { formatted: true }, { forward: true },
    { draft: { ...draft!, attachments: [{ id: '0', name: 'plan.pdf', mime: 'application/pdf', size: 9 }] } }];
  for (const more of named) {
    const before = { ...plain, ...more };
    assert.equal(sameEmail(before, { ...same, ...more }), false, JSON.stringify(more));
    assert.ok(sameEmail(before, before));
  }
  // The same words in another request are another email.
  assert.equal(sameEmail(plain, { ...plain, id: 'other' }), false);
  // The sample changes for real.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { request, stop } = heldRequest('held-changing', 0);
  const get = async () => { const answer = request<AppData>('/settings'); t.mock.timers.tick(0); return (await answer).attention; };
  const [opened] = await get();
  t.mock.timers.tick(holds);
  assert.ok(requestShown(await get(), opened, undefined, opened).moved);
  stop();
});

test('after a change on the open page Approve asks once, whatever the answer is', () => {
  // The route names the version on screen and says whether somebody has answered for it, so a lock changes nothing about that.
  assert.match(screen, /const unseen = moved \|\| route\.params\.changed === true;/);
  assert.match(screen, /if \(moved\) navigation\.setParams\(\{ revision: now!\.revision, changed: true, choice: undefined \}\);/);
  assert.match(screen, /seen: unseen \? \(\) => navigation\.setParams\(\{ changed: 'seen' \}\) : undefined,/);
  assert.match(screen, /initialOffset: route\.params\.notificationTicket && !changed \? previewOffset\.current : 0,/);
  // An editor or a check that let go of it compares the emails, not their numbers.
  assert.match(screen, /if \(next && !\(read\.current && sameEmail\(read\.current, next\)\) && navigation\.isFocused\(\)\)\s+navigation\.setParams\(\{ revision: next\.revision, changed: true,/);
  // Their own edit is no change, nor is a request that Save itself put back up.
  assert.match(screen, /read\.current = result\.saved;[\s\S]{0,160}navigation\.setParams\(\{ \.\.\.approvalKey\(result\.saved\), edited: true, changed: undefined,/);
  assert.match(screen, /read\.current = next;\s+base\.current = next;\s+show\(next\);/);
  // One that ran out before anybody answered still asks once it is back up.
  assert.match(screen, /if \(next\) show\(next, unseen\);/);
  const review = readFileSync('src/approval/Review.tsx', 'utf8');
  assert.match(review, /asksFirst\(decision, \{ unseen: !!live\?\.seen, always: !!allowed \}\)/);
  assert.match(review, /title=\{live\?\.seen \? t\('This request changed'\) : approval \+ '\?'\}/);
  assert.match(review, /confirm=\{\(\) => \{ ask\(false\); live\?\.seen\?\.\(\); decide\('approved', true\); \}\}/);
  // Leaving the app takes the question away too, and is no answer.
  assert.match(review, /if \(!live\?\.seen \|\| AppState\.currentState !== 'active'\) return;\s+live\.seen\(\);/);
});

test('a tap meant for the old version never decides the new one', async () => {
  const data = { attention: [version(2, 'Rewritten')], canWrite: true, noDelivery: false } as AppData;
  const { id, mailboxId, createdAt } = held;
  for (const action of ['approve', 'reject'] as const) assert.equal(canAct(data, { id, mailboxId, createdAt, revision: 1, action }), false);
  // The newer version drops a choice made on a notification, and the page says that it changed.
  assert.match(screen, /const choice = item && sameVersion\(item, route\.params, edits\?\.here\) \? route\.params\.choice : undefined;/);
  // The page that shows this request already is opened anew, with Face ID. A second one isn't put on top of it.
  const dashboard = readFileSync('src/settings/Dashboard.tsx', 'utf8');
  assert.match(dashboard, /target => arrive\(\{ \.\.\.target, fromNotification: true \}\)/);
  // By the root's key: anything else goes to the tabs first, and they have no requests.
  assert.match(dashboard, /withRequest\(root\.routes, params, unsaved\.current\) \}\), target: root\.key \}\);/);
  assert.match(dashboard, /useLayoutEffect\(\(\) => \{ unsaved\.current = drafting; \}, \[drafting\]\);/);
  assert.match(screen, /const changed = moved \|\| !!route\.params\.changed;/);
  assert.match(screen, /const key = edits\?\.known\(approvalKey\(item\)\) \?\? approvalKey\(item\);[\s\S]*await decide\(\[item\], action, \{ opened: true/);
  // Every version gets its own buttons and device check.
  const review = readFileSync('src/approval/Review.tsx', 'utf8');
  assert.match(review, /const version = id \+ '-' \+ revision;/);
  assert.match(review, /<DraftReview key=\{\(editing \?\? version\) \+/);
});

test('an approval in the sample leaves the list at once, and its card follows the email', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pass = async (ms: number) => { t.mock.timers.tick(ms); for (let i = 0; i < 12; i++) await new Promise<void>(done => setImmediate(done)); };
  const clock = { now: Date.now, set: (run: () => void, ms: number) => setTimeout(run, ms), clear: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>) };
  const { request, stop } = heldRequest('held', 0);
  const read = async () => { const answer = request<AppData>('/settings'); await pass(0); return answer; };
  const undo = createUndo(clock);
  const felt: string[] = [];
  const queue = createDecisions({ undo, clock, agreed: () => { felt.push('agreed'); }, trouble: () => { felt.push('trouble'); } });
  const data = await read();
  const [item, second] = data.attention;
  const owner = { request, userId: data.user.id, workspaceId: data.workspaceId };
  assert.ok(queue.decide({ owner, action: 'approve', items: [item], noDelivery: false }));
  assert.equal(queue.visible(request, data)!.attention[0], second);
  assert.equal(undo.get()?.message, 'Approved');
  await pass(times.open);
  await pass(0);
  assert.deepEqual([undo.get()?.message, undo.get()?.title], ['Approved', item.subject]);
  await pass(5000);
  queue.seen(request, await read());
  await pass(0);
  assert.equal(undo.get()?.message, 'Sent');
  assert.deepEqual(felt, ['agreed']);
  stop();
});

test('each sample workspace has its own content, and one can no longer be opened', async () => {
  const { request, stop } = workspacesRequest(0);
  const first = await request<AppData>('/settings');
  const options = workspaceOptions(first);
  assert.equal(options.length, 4);
  assert.ok(options[1].name!.length > 60);
  assert.equal(options[2].name, undefined);
  const seen = new Set<string>();
  for (const { id } of options.slice(0, 3)) {
    const data = await request<AppData>('/settings', { workspaceId: id });
    assert.equal(data.workspaceId, id);
    const { drafts } = await request<{ drafts: { subject: string }[] }>('/drafts', { method: 'POST', workspaceId: id, body: { op: 'list', workspaceId: id } });
    for (const { subject } of [...data.attention, ...data.activity!, ...drafts]) { assert.ok(!seen.has(subject), subject); seen.add(subject); }
  }
  let lost = 0;
  const visit = workspaceVisit(request, options[3].id, () => lost++);
  await assert.rejects(visit.request('/settings'), WorkspaceUnavailable);
  assert.equal(lost, 1);
  assert.equal(previewTarget('mcpemails-dev://preview/attention/workspaces', true), 'workspaces');
  assert.equal(previewTarget('mcpemails-dev://preview/attention/workspaces', false), null);
  stop();
});
