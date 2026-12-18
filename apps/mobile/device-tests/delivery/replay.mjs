import { proof, tidy } from './proof.mjs';
import assert from 'node:assert/strict';
import { seed, signIn, signOut, decide, A, B, later, settings } from './managed.mjs';
import { randomUUID } from 'node:crypto';
const tag = 'UX-' + randomUUID().slice(0, 8);
const pass = (...args) => console.log('PASS', ...args);
const current = (data, subject) => data.activity.find((r) => r.kind === 'send' && r.subject === subject);
const change = ({ id, mailboxId, createdAt, version }, action, sendAt, expected) =>
  settings({ id, mailboxId, createdAt, version, action, sendAt }, '', expected);
async function run() {
  assert(process.argv[2] === '--deliver-to-seeds' && !process.env.DELIVERY_TIER);
  const data = await signIn();
  assert(
    [A, B].every((address) => data.mailboxes.some((m) => m.email === address && m.status === 'active')),
  );
  console.log('Run', tag);
  const scheduled = await seed(data, tag + '-schedule', { sendAt: later(1200) });
  const original = current(await decide(scheduled, 'approve'), scheduled.subject);
  assert(original?.status === 'scheduled' && original.canManage);
  await change(original, 'reschedule', later(5), [400]);
  const time = later(90);
  const moved = current(await change(original, 'reschedule', time), scheduled.subject);
  assert(Date.parse(moved.sendAt) === Date.parse(time));
  await change(original, 'cancel', undefined, [409]);
  pass('scheduled, invalid time blocked, rescheduled, stale cancel blocked');
  const cancel = await seed(data, tag + '-cancel', { sendAt: later(70) });
  const job = current(await decide(cancel, 'approve'), cancel.subject);
  const closed = current(await change(job, 'cancel'), cancel.subject);
  assert(closed?.status === 'cancelled');
  pass('cancelled');
  const reject = await seed(data, tag + '-reject');
  const rejected = await decide(reject, 'reject');
  assert(rejected.activity.some((a) => a.subject === reject.subject && a.status === 'rejected'));
  await decide(reject, 'approve', undefined, [409]);
  pass('reject and late approve blocked');
  const conflict = await seed(data, tag + '-conflict', { sendAt: later(1200) });
  const [accept, decline] = await Promise.all(
    ['approve', 'reject'].map((action) => decide(conflict, action, undefined, [200, 409])),
  );
  const result = await settings();
  const winningJob = current(result, conflict.subject);
  if (accept === 409) {
    assert(
      decline !== 409 &&
        !winningJob &&
        result.activity.some((a) => a.subject === conflict.subject && a.status === 'rejected'),
    );
  } else {
    assert(decline === 409 && winningJob.status === 'scheduled');
    assert(current(await change(winningJob, 'cancel'), conflict.subject).status === 'cancelled');
  }
  pass('simultaneous approve and reject produced one decision');
  const row = await seed(data, tag + '-edit', { to: A });
  const file = { name: 'test.txt', mime: 'text/plain', base64: Buffer.from(tag).toString('base64') };
  const draft = {
    subject: row.subject,
    body: 'Revised ' + tag,
    to: [B],
    cc: [],
    bcc: [],
    sendAt: null,
    attachments: [file],
  };
  await decide(row, 'edit', { ...draft, bcc: ['not-an-address'] }, [400]);
  const edited = (await decide(row, 'edit', draft)).attention.find((i) => i.id === row.id);
  assert(edited.revision > row.revision && edited.draft.to.join() === B);
  const { id, mailboxId, createdAt, revision } = edited;
  const copy = await settings(
    { id, mailboxId, createdAt, revision, attachmentId: edited.draft.attachments[0].id },
    '/attachment',
  );
  assert(copy.base64 === file.base64);
  await decide(row, 'approve', undefined, [409]);
  pass('bad Bcc blocked, recipient changed, attachment bytes, stale approval blocked');
  const race = await Promise.all([1, 2].map(() => decide(edited, 'approve', undefined, [200, 409])));
  assert(race.filter((x) => x === 409).length === 1);
  pass('concurrent approval accepted once');
  await proof(tag, time, job.sendAt);
  const final = await settings();
  assert(
    current(final, scheduled.subject).status === 'sent' &&
      current(final, cancel.subject).status === 'cancelled',
  );
  await tidy(tag);
}
try {
  await run();
} finally {
  await signOut();
}
