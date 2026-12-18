import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { seed, signIn, signOut, decide, A, B, later, settings } from './managed.mjs';
const tag = 'UX-' + randomUUID().slice(0, 8);
async function run() {
  assert(process.argv[2] === '--staging-reject' && !process.env.DELIVERY_TIER);
  const data = await signIn();
  console.log('Run', tag);
  const row = await seed(data, tag + '-validation');
  const pick = (result) => result.attention.find((x) => x.id === row.id);
  const file = { name: 'résumé.txt', mime: 'text/plain', base64: Buffer.from(tag).toString('base64') };
  const draft = {
    subject: row.subject,
    body: 'Revised <body>\nありがとう 🌲',
    to: [B],
    cc: [A],
    bcc: [],
    sendAt: later(1800),
    attachments: [file],
  };
  try {
    for (const bad of [
      { to: [] },
      { cc: ['invalid'] },
      { sendAt: later(-60) },
      { attachments: [{ ...file, base64: 'invalid!' }] },
    ]) {
      await decide(row, 'edit', { ...draft, ...bad }, [400]);
    }
    assert(pick(await settings()).revision === row.revision);
    console.log('PASS empty To, invalid Cc, past time and bad file rejected without changing approval');
    const edited = pick(await decide(row, 'edit', draft));
    assert(
      edited.draft.body === draft.body &&
        edited.draft.cc[0] === A &&
        Date.parse(edited.draft.sendAt) === Date.parse(draft.sendAt),
    );
    const { id, mailboxId, createdAt, revision } = edited;
    const key = { id, mailboxId, createdAt, revision, attachmentId: edited.draft.attachments[0].id };
    await settings({ ...key, attachmentId: '1' }, '/attachment', [404]);
    await settings({ ...key, revision: row.revision }, '/attachment', [409]);
    const result = await settings(key, '/attachment');
    assert(result.base64 === file.base64 && result.name === file.name);
    console.log(
      'PASS Unicode text and filename, Cc, scheduled approval edit, missing and stale file errors',
    );
    await decide(row, 'edit', draft, [409]);
    const cleared = pick(
      await decide(edited, 'edit', { ...draft, cc: [], bcc: [A], sendAt: null, attachments: [] }),
    );
    assert(
      cleared.draft.bcc[0] === A &&
        cleared.draft.cc.length === 0 &&
        cleared.draft.attachments.length === 0 &&
        !cleared.draft.sendAt,
    );
    await settings(key, '/attachment', [409]);
    console.log('PASS stale edit blocked, Bcc saved, Cc, time and attachment removed');
  } finally {
    const pending = pick(await settings());
    if (pending) await decide(pending, 'reject');
    const end = await settings();
    assert(
      !pick(end) &&
        end.activity.some((a) => a.subject === row.subject && a.status === 'rejected') &&
        !end.activity.some((a) => a.subject === row.subject && a.kind === 'send'),
    );
    console.log('PASS rejected without queueing any job');
  }
}
try {
  await run();
} finally {
  await signOut();
}
