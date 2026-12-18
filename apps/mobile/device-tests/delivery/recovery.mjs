import { retryProof, tidy } from './proof.mjs';
import assert from 'node:assert/strict';
import {
  seed,
  signIn,
  signOut,
  decide,
  later,
  settings,
  broken,
  failure,
  retireUncertain,
} from './managed.mjs';
import { randomUUID } from 'node:crypto';
const tag = 'UX-' + randomUUID().slice(0, 8);
async function run() {
  assert(process.argv[2] === '--deliver-to-seeds' && !process.env.DELIVERY_TIER);
  const data = await signIn();
  console.log('Run', tag);
  for (const [suffix, reason, retry] of [
    ['retry', 'Mailbox no longer connected', true],
    ['uncertain', 'delivery_uncertain', false],
  ]) {
    const subject = tag + '-' + suffix;
    const row = await seed(data, subject, { sendAt: later(1800) });
    const pick = (data) => data.activity.find((r) => r.kind === 'send' && r.subject === subject);
    const job = pick(await decide(row, 'approve'));
    await failure(data, job, reason);
    const failed = pick(await settings());
    assert(failed.status === 'failed' && failed.canRetry === retry);
    const { id, mailboxId, createdAt, version } = failed;
    const retryCommand = { id, mailboxId, createdAt, version, action: 'retry' };
    if (retry) {
      const after = pick(await settings(retryCommand));
      assert(['sent', 'scheduled', 'sending'].includes(after.status));
      await settings(retryCommand, '', [409]);
    } else {
      await settings(retryCommand, '', [409]);
      await retireUncertain(data, failed);
    }
    console.log('PASS', suffix, failed.reason);
  }
  await broken(data, tag);
  console.log('PASS broken mailbox, no direct reactivation, simulated restore and cleanup');
  await retryProof(tag);
  const final = await settings();
  assert(
    final.activity.some((a) => a.kind === 'send' && a.subject === tag + '-retry' && a.status === 'sent'),
  );
  await tidy(tag);
}
try {
  await run();
} finally {
  await signOut();
}
