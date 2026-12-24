import test from 'node:test';
import assert from 'node:assert/strict';
import { heldRequest, holds, sampleUser } from '../src/attention/heldSample.ts';
import { heldSamples } from '../src/attention/model.ts';
import { approvalEdit, canAct, checkDraft, confirmed, reviewDraft, sameEdit, unsaved } from '../src/settings/approval.ts';
import { createSettingsClient } from '../src/settings/client.ts';
import { canRecover, recovered } from '../src/settings/recovery.ts';
import { needsTime } from '../src/activity/timeline.ts';
import type { ActivityCommand, AppData } from '../src/settings/contract.ts';
import type { Request } from '../src/settings/scoped.ts';

const signal = new AbortController().signal;

test('every held sample passes the checks of the real screens', async () => {
  for (const name of heldSamples) {
    const { request, stop } = heldRequest(name, 0);
    const data = await createSettingsClient(request).load();
    assert.equal(data.user.id, sampleUser);
    assert.ok(data.attention.every(item => item.edit && item.draft));
    stop();
  }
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
