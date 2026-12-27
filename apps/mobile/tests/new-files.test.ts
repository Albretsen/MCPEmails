import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { editLimit, editType, unpackEdit } from '../../web/src/lib/mobile/edit-body.ts';
import { maxWithNew, type AttachmentInfo } from '../src/approval/attachmentProtocol.ts';
import { hosted } from '../src/auth/accountTransport.ts';
import type { Options } from '../src/auth/fixtureClient.ts';
import { packed, packedType } from '../src/auth/packed.ts';
import { reviewDraft, saveEdit } from '../src/settings/approval.ts';
import { createSettingsClient, editTime } from '../src/settings/client.ts';
import type { AppData, ApprovalChange, AttentionItem } from '../src/settings/contract.ts';
import { createEdits, returnedText } from '../src/settings/edits.ts';
import { sampleSettings } from '../src/settings/presentation.ts';
import { createOutbox } from '../src/storage/outbox.ts';
import { createStore } from '../src/storage/store.ts';

const settle = async () => { for (let i = 0; i < 60; i++) await new Promise(resolve => setImmediate(resolve)); };
const id = '33333333-3333-4333-a333-333333333333';
const plan: AttachmentInfo = { id: 'plan', name: 'Plan.pdf', mime: 'application/pdf', size: 20_000 };
const request = (attachments = [plan]): AttentionItem => ({
  kind: 'approval', id: '11111111-1111-4111-a111-111111111111', mailboxId: '22222222-2222-4222-a222-222222222222', revision: 5,
  createdAt: '2026-12-26T10:00:00Z', subject: 'Prints', recipients: ['sam@example.com'], canDecide: true,
  draft: { subject: 'Prints', body: 'See the photos.', to: ['sam@example.com'], cc: [], bcc: [], sendAt: null, attachments, editable: true },
});
const photo = (n: number, size: number) => ({ name: `Photo ${n}.jpg`, mime: 'image/jpeg', bytes: new Uint8Array(size).fill(n) });

/** What Vercel takes at most. The rest it refuses with a page of its own, before our server is asked. */
const vercel = 4_500_000;
type Sent = { type: string; size: number; files: { name: string; base64?: string }[] };

/** The app on a phone, and its server behind Vercel. */
function setup(item = request()) {
  const { user, mailboxes: [box], ...sample } = sampleSettings();
  const data: AppData = { ...sample, user: { ...user, id }, workspaceId: id, noDelivery: false, attention: [item], mailboxes: [{ ...box, id: item.mailboxId }] };
  const server = { truth: data, asked: [] as Sent[], /** Answers in its place. */ strange: undefined as (() => Response) | undefined };
  const transport = (async (url: string, init: { method?: string; headers?: Record<string, string>; body?: string | Uint8Array }) => {
    const answer = (response: Response) => Object.defineProperty(response, 'url', { value: url });
    const ours = (status: number, value: unknown) => answer(Response.json(value, { status, headers: { 'x-mcpemails-mobile': 'settings-v1' } }));
    if (!init.headers?.Authorization) return ours(401, {});
    if (init.method !== 'PATCH') return ours(200, server.truth);
    const body = Buffer.from(init.body as Uint8Array);
    const type = init.headers['Content-Type'];
    const read = () => (type === editType ? unpackEdit(body) : JSON.parse(String(body))) as { draft: AttentionItem['draft'] } | undefined;
    const files = body.length < vercel ? read()?.draft?.attachments as Sent['files'] : [];
    server.asked.push({ type, size: body.length, files });
    if (server.strange) return answer(server.strange());
    if (body.length >= vercel) return answer(new Response('Request Entity Too Large\n\nFUNCTION_PAYLOAD_TOO_LARGE', { status: 413 }));
    if (!files) return ours(400, {});
    const saved = files.map((file, i): AttachmentInfo => file.base64 === undefined ? file as AttachmentInfo
      : { id: 'server-' + i, name: file.name, mime: 'image/jpeg', size: Buffer.from(file.base64, 'base64').length });
    const { draft, subject, revision } = { ...item, ...read(), revision: 6 };
    server.truth = { ...data, attention: [{ ...item, subject, revision, draft: { ...item.draft!, ...draft, attachments: saved } }] };
    return ours(200, server.truth);
  }) as unknown as typeof fetch;

  const ask = <T>(path: string, options?: Options) => hosted<T>(transport, id, 'token', () => true, path, options);
  const client = createSettingsClient(ask);
  const shelf = createStore().shelf('staging:alex', 'w');
  const timers = new Map<number, () => void>();
  let next = 0;
  const outbox = createOutbox(shelf, { clock: { set: run => { timers.set(++next, run); return next; }, clear: timer => { timers.delete(timer as number); } } });
  const edits = createEdits({ shelf, outbox, name: () => 'n' + ++next, data: () => server.truth, refresh: async () => {}, load: client.load, change: client.changeApproval,
    copies: { has: () => true, drop: () => {}, read: async () => new Uint8Array(1), write: async () => {}, put: () => {}, also: () => {} } });
  edits.start();
  const shown = () => edits.view(server.truth).attention[0];
  return { ...edits, server, shown,
    async save(uploads: ReturnType<typeof photo>[], summary = 'Here are the photos.') {
      const files = [...item.draft!.attachments!, ...uploads];
      await saveEdit({ opened: shown(), base: shown() }, { ...reviewDraft(shown().draft!, ''), summary, attachments: files.map(file => file.name) }, files,
        { now: shown, act: async change => edits.save(change), refusal: () => undefined, reload: async () => {} });
      const saved = shown();
      await settle();
      return saved;
    },
    /** The next `times` that it tries again by itself. */
    async wait(times: number) {
      for (; times; times--) { for (const [id, run] of [...timers]) { timers.delete(id); run(); } await settle(); }
    } };
}

test('new files of an edit travel as they are, and the server reads what the app wrote', () => {
  assert.equal(packedType, editType);
  const [one, two] = [photo(1, 3), { name: 'Bjørk – 写真.png', mime: 'image/png', bytes: Uint8Array.of(0, 255, 10, 13, 0) }];
  const named = ({ bytes, ...file }: typeof one) => ({ ...file, size: bytes.length });
  const edit = { ...request(), action: 'edit', draft: { subject: 'Bjørk 👋', body: 'æøå\n“写真”', attachments: [named(one), plan, named(two)] } };
  const read = unpackEdit(Buffer.from(packed(edit, [one.bytes, two.bytes])));
  assert.deepEqual(read, { ...edit, draft: { ...edit.draft, attachments: [{ name: one.name, mime: one.mime, base64: 'AQEB' }, plan, { name: two.name, mime: two.mime, base64: 'AP8KDQA=' }] } });
  // A piece of something larger, as a file that was read in parts can be.
  const part = new Uint8Array([9, 9, 1, 1, 1, 9]).subarray(2, 5);
  assert.deepEqual(packed(edit, [part, two.bytes]), packed(edit, [one.bytes, two.bytes]));
});

test('photos and files that are too much for one request in base64 are saved at once', async () => {
  for (const sizes of [[1_000_000, 1_000_000, 1_000_000], [3_500_000], [maxWithNew - plan.size]]) {
    const app = setup();
    await app.save(sizes.map((size, i) => photo(i + 1, size)));
    assert.deepEqual(app.server.asked.map(({ type, files }) => [type, files.length]), [[editType, sizes.length + 1]]);
    assert.ok(app.server.asked[0].size < vercel && app.server.asked[0].size < editLimit);
    const { attachments, body } = app.server.truth.attention[0].draft!;
    assert.deepEqual([attachments!.map(file => file.size), body], [[plan.size, ...sizes], 'Here are the photos.']);
    assert.deepEqual([app.shown().draft!.attachments, app.returned()], [attachments, []]);
  }
});

test('a slow connection gets the time that new files need, within what the server allows', () => {
  const time = (...sizes: number[]) => editTime({ draft: { attachments: [plan, ...sizes.map((size, i) => photo(i + 1, size))] } } as ApprovalChange);
  assert.equal(editTime({} as ApprovalChange), 35_000);
  assert.equal(time(), 35_000);
  // 160 kbit/s is enough for all that fits.
  assert.ok(time(1_000_000, 3_000_000) - 35_000 >= maxWithNew * 8 / 160);
  const route = readFileSync('../web/app/api/mobile/settings/approval/route.ts', 'utf8');
  assert.ok(time(maxWithNew) < 1000 * Number(route.match(/maxDuration = (\d+)/)![1]));
});

test('an edit without new files is the same request as before', async () => {
  const app = setup();
  await app.save([]);
  assert.deepEqual(app.server.asked.map(({ type, files }) => [type, files]), [['application/json', [plan]]]);
});

test('a request that is too large is refused at once, whoever says so, and everything is back in the form', async () => {
  // Saved before there was a limit for new files, or on a network that takes less.
  for (const [count, strange] of [[5, undefined], [1, () => new Response('Too large', { status: 413 })],
    [1, () => Response.json({}, { status: 413, headers: { 'x-mcpemails-mobile': 'settings-v1' } })]] as const) {
    const app = setup();
    app.server.strange = strange;
    const saved = await app.save(Array.from({ length: count }, (_, i) => photo(i + 1, 1_000_000)));
    assert.equal(app.server.asked.length, 1);
    const [{ why, next, files }, ...others] = app.returned();
    assert.deepEqual([why, next.summary, next.attachments.length, files!.length, others], ['too_large', 'Here are the photos.', count + 1, count, []]);
    assert.deepEqual(await app.file(files![0]), photo(1, 1_000_000).bytes);
    // An approval that waits for it hears at once that it never arrived, so nothing is sent without the files.
    assert.equal(await app.arrived(saved), undefined);
    assert.deepEqual([app.shown().revision, app.shown().draft!.attachments], [5, [plan]]);
    await app.wait(20);
    assert.equal(app.server.asked.length, 1);
  }
  assert.equal(returnedText('too_large'), 'Couldn’t save your changes\nThe files are too large');
});

test('an answer that isn’t the server’s own is a try that counts, no connection is not', async () => {
  const page = (status: number) => () => new Response('A page of something in between', { status });
  for (const [strange, asked] of [[page(500), 8], [page(504), 8], [page(429), 8], [page(403), 8], [page(200), 8],
    [() => { throw new TypeError('Network request failed'); }, 41]] as const) {
    const app = setup();
    app.server.strange = strange;
    await app.save([photo(1, 1000)]);
    await app.wait(40);
    assert.equal(app.server.asked.length, asked);
    // It waits for as long as there is no connection, and otherwise is back in the form.
    assert.deepEqual([app.returned().map(({ why }) => why), app.shown().revision === 5], asked === 8 ? [['unknown'], true] : [[], false]);
    app.server.strange = undefined;
    await app.wait(1);
    assert.equal(app.server.truth.attention[0].revision, asked === 8 ? 5 : 6);
  }
});
