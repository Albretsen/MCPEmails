// Operator only. Mutates two fixed, inert panel examples and the Archive connection.
// Recreate the scenarios from Growth before each exercise. No application imports this script.
import assert from 'node:assert/strict';
import { loginFixture } from './fixture-auth.ts';
import { deployed, hosted } from '../src/auth/accountTransport.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { activityEntry, canRecover, recovered } from '../src/settings/recovery.ts';
import type { ActivityEntry, RecoveryCommand } from '../src/settings/contract.ts';

async function verify() {
  const exercise = process.argv[2] === '--exercise-fixture';
  assert(process.argv.length === (exercise ? 3 : 2));
  assert(await deployed(fetch));
  let access = '';
  const session = await loginFixture(undefined, async (url, options) => {
    const response = await fetch(url, options);
    if (response.ok && String(url) === 'https://staging.mcpemails.com/auth/v1/token?grant_type=password')
      access = (await response.clone().json()).access_token;
    return response;
  });
  try {
    const { userId, workspaceId, inboxIds } = session.scope;
    const client = createSettingsClient((path, opts) =>
      hosted(fetch, userId, access, () => Date.now() < session.expiresAt, path, opts));
    let data = await client.load();
    const guard = () => {
      assert(data.noDelivery === true && data.workspaceId === workspaceId && data.user.id === userId);
      assert(data.canWrite && data.mailboxes.length === 4 && data.mailboxes.every(box =>
        inboxIds.includes(box.id) && /^mobile-[1-4]@fixture[.]invalid$/.test(box.email)));
      assert(Array.isArray(data.activity));
    };
    guard();
    console.log('Verified isolated activity snapshot', data.activity!.length);
    if (!exercise) return;
    const find = (suffix: '5' | '6') => {
      const entry = data.activity!.find(row => row.kind === 'send' &&
        row.id === '7ed2d976-b821-4ff5-90e8-5c6b88ad08a' + suffix);
      assert(entry);
      return entry;
    };
    const key = ({ id, mailboxId, createdAt, version }: ActivityEntry) => ({ id, mailboxId, createdAt, version });
    const update = async (command: RecoveryCommand) => {
      guard();
      assert(canRecover(data, command));
      data = await client.recover(command);
      guard();
      assert(recovered(data, command));
      console.log(command.action, 'confirmed');
    };
    for (const status of ['approved', 'sent', 'rejected', 'expired', 'cancelled', 'scheduled', 'failed'])
      assert(data.activity!.some(row => row.status === status));
    const disconnected = data.attention.find(row => row.kind === 'disconnected' &&
      row.mailboxId === 'e0bfa97b-59e1-4dfa-9b8a-3a2923a17004');
    assert(disconnected && find('5').status === 'failed' && find('6').status === 'scheduled');
    await update({ action: 'reconnect', mailboxId: disconnected.mailboxId, version: disconnected.createdAt });
    const before = find('6');
    await update({ action: 'reschedule', ...key(before), sendAt: new Date(Date.now() + 86400000).toISOString() });
    const conflict = await fetch('https://staging.mcpemails.com/api/mobile/settings', {
      method: 'PATCH', redirect: 'error', credentials: 'omit',
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', ...key(before) }),
    });
    assert.equal(conflict.status, 409);
    data = await client.load();
    assert.equal(activityEntry(data, before)?.status, 'scheduled');
    console.log('Stale cancellation rejected');
    await update({ action: 'cancel', ...key(find('6')) });
    await update({ action: 'retry', ...key(find('5')) });
    await update({ action: 'cancel', ...key(find('5')) });
  } finally {
    access = '';
    await session.revoke();
  }
}

verify().catch(() => {
  console.error('Activity check failed. Verify staging health, fixture isolation, panel examples and API version.');
  process.exitCode = 1;
});
