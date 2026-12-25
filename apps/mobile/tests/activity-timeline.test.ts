import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { filterColumns, filters, needsTime, permitted, renewalHolds, reasonOf, scheduleIssue, sentOnApproval, stillCurrent, timeline, unconfirmed } from '../src/activity/timeline.ts';
import { dayName } from '../src/i18n/dates.ts';
import { languages, translate } from '../src/i18n/index.ts';
import type { ActivityCommand, ActivityEntry } from '../src/settings/contract.ts';

const iso = (day: number) => new Date(2030, 0, day, 10).toISOString();
const scheduled: ActivityEntry = {
  id: 'a', mailboxId: 'm', version: 'first', kind: 'send', status: 'scheduled',
  createdAt: iso(1), updatedAt: iso(3), sendAt: iso(6), subject: 'Example', recipients: [], canManage: true,
};
const failed: ActivityEntry = { ...scheduled, status: 'failed', canRetry: true };
const command: ActivityCommand = {
  id: 'a', mailboxId: 'm', version: 'first', createdAt: iso(1), action: 'cancel',
};

test('recent activity is newest first and scheduled mail is soonest first without changing the source', () => {
  const soon = { ...scheduled, id: 'b', updatedAt: iso(2), sendAt: iso(5) };
  const approval = { ...scheduled, id: 'c', kind: 'approval', status: 'approved', updatedAt: iso(4) } as const;
  const rows = [scheduled, soon, approval];
  const ids = (groups: ReturnType<typeof timeline>) => groups.flatMap(g => g.data.map(item => item.id));
  assert.deepEqual(ids(timeline(rows, 'All')), ['c', 'a', 'b']);
  assert.deepEqual(ids(timeline(rows, 'Scheduled')), ['b', 'a']);
  assert.deepEqual(ids(timeline(rows, 'Decisions')), ['c']);
  assert.deepEqual(ids(timeline(rows, 'Problems')), []);
  assert.deepEqual(ids(timeline([failed], 'Problems')), ['a']);
  assert.deepEqual(rows, [scheduled, soon, approval]);
});

test('groups local days across year boundaries', () => {
  const now = new Date(2030, 0, 1, 1);
  assert.equal(dayName(new Date(2029, 11, 31).getTime(), now), 'Yesterday');
  assert.equal(dayName(new Date(2030, 0, 1).getTime(), now), 'Today');
  assert.equal(dayName(new Date(2030, 0, 2).getTime(), now), 'Tomorrow');
});

test('future date limits apply at confirmation and equivalent instants are unchanged', () => {
  const now = Date.now();
  const at = (delta: number) => new Date(now + delta).toISOString();
  assert.ok(scheduleIssue('invalid', undefined, now));
  assert.ok(scheduleIssue(at(59999), undefined, now));
  assert.equal(scheduleIssue(at(60000), undefined, now), undefined);
  assert.ok(scheduleIssue(at(120000), at(120000).replace('Z', '+00:00'), now));
  assert.ok(scheduleIssue(at(366 * 86400000), undefined, now));
  assert.equal(stillCurrent(scheduled, { ...command, action: 'reschedule', sendAt: at(400) }), false);
});

test('stale or unauthorized confirmations are rejected even if the same id reappears', () => {
  assert.ok(stillCurrent(scheduled, command));
  for (const patch of [{ mailboxId: 'x' }, { version: 'second' }, { createdAt: iso(2) }, { canManage: false },
    { kind: 'approval' as const }, { status: 'sent' as const }, { status: 'sending' as const }]) {
    assert.equal(stillCurrent({ ...scheduled, ...patch }, command), false);
  }
  assert.equal(stillCurrent(undefined, command), false);
  assert.ok(permitted(failed, 'cancel'));
  assert.ok(permitted(failed, 'retry'));
  assert.equal(permitted(failed, 'reschedule'), false);
  assert.equal(permitted({ ...failed, canRetry: false }, 'retry'), false);
  assert.equal(permitted({ ...scheduled, canRetry: true }, 'retry'), false);
});

test('only an expired request the server offers can be renewed, with a new time when its own has passed', () => {
  const at = (delta: number) => new Date(Date.now() + delta).toISOString();
  const expired: ActivityEntry = { ...scheduled, kind: 'approval', status: 'expired', sendAt: undefined, canManage: undefined, canRenew: true };
  const renew: ActivityCommand = { ...command, action: 'renew' };
  assert.ok(stillCurrent(expired, renew));
  assert.equal(stillCurrent(expired, { ...renew, sendAt: at(3600000) }), false);
  for (const patch of [{ canRenew: undefined }, { status: 'rejected' as const }, { kind: 'send' as const }, { version: 'second' }]) {
    assert.equal(stillCurrent({ ...expired, ...patch }, renew), false);
  }
  for (const action of ['cancel', 'retry', 'reschedule'] as const) assert.equal(permitted(expired, action), false);
  const passed = { ...expired, sendAt: at(-1000) };
  assert.ok(needsTime(passed));
  assert.equal(stillCurrent(passed, renew), false);
  assert.equal(stillCurrent(passed, { ...renew, sendAt: at(-1000) }), false);
  assert.ok(stillCurrent(passed, { ...renew, sendAt: at(3600000) }));
  const later = { ...expired, sendAt: at(3600000) };
  assert.equal(needsTime(later), false);
  assert.ok(stillCurrent(later, renew));
});

test('a page left open stops saying it waits once the renewed request is decided', () => {
  const expired: ActivityEntry = { ...scheduled, kind: 'approval', status: 'expired', sendAt: undefined, canManage: undefined, canRenew: true };
  const renewed = { ...expired, canRenew: undefined, renewedAs: 'new' };
  assert.ok(renewalHolds(renewed, true));
  assert.equal(renewalHolds(renewed, false), false);
  assert.ok(renewalHolds(expired, false, true), 'a renewal that failed is still said');
  assert.equal(renewalHolds(renewed, true, true), false, 'until it turns out to have gone through');
  // Waiting is read from the newest account data, not remembered.
  const page = readFileSync('src/activity/Management.tsx', 'utf8');
  assert.match(page, /renewalHolds\(entry, !!props\.review, said\.failed\) \? undefined : said/);
});

test('a send that may have gone out is not a failure, and is never offered again', () => {
  const doubt: ActivityEntry = { ...failed, outcomeUnknown: true, reason: 'Delivery could not be confirmed. Check Sent before trying again.' };
  assert.ok(unconfirmed(doubt));
  assert.equal(permitted(doubt, 'retry'), false);
  assert.equal(timeline([doubt], 'Problems').length, 1);
  for (const entry of [failed, { ...doubt, status: 'sent' as const }, { ...doubt, outcomeUnknown: undefined }]) assert.equal(unconfirmed(entry), false);
  const page = readFileSync('src/activity/Activity.tsx', 'utf8');
  assert.match(page, /unconfirmed\(entry\) \? doubtful : status\[entry\.status\]/);
  // The list and the detail page only read the label through it.
  assert.equal(page.match(/status\[entry\.status\]/g)?.length, 1);
});

test('the lines the server is known to send are in the language of the app, and others stay', () => {
  const unsure = 'We couldn’t confirm whether this email was sent. Check Sent in your mail app before you send it again.';
  assert.equal(reasonOf({ ...failed, outcomeUnknown: true, reason: 'Anything' }), unsure);
  assert.equal(reasonOf({ ...failed, reason: 'The message could not be sent.' }), 'No email was sent.');
  assert.equal(reasonOf({ ...failed, reason: 'A line from a newer server.' }), 'A line from a newer server.');
  assert.equal(reasonOf(failed), undefined);
  // The server's side of the same lines.
  const server = readFileSync('../web/src/lib/mobile/activity.ts', 'utf8');
  const app = readFileSync('src/activity/timeline.ts', 'utf8');
  for (const line of ['Delivery could not be confirmed. Check Sent before trying again.', 'The message could not be sent.', 'Check the mailbox connection.',
    'A recipient was refused. No email was sent.', 'The sending limit was reached. No email was sent.', 'The email was too large. No email was sent.',
    'The email provider could not be reached. No email was sent.'])
    assert.ok(server.includes("'" + line + "'") && app.includes("case '" + line + "'"), line);
});

test('an email that went out on its approval was not scheduled by anyone', () => {
  const approval: ActivityEntry = { ...scheduled, id: 'p', kind: 'approval', status: 'approved', sendAt: undefined, actor: 'You' };
  const send: ActivityEntry = { ...scheduled, status: 'sent', approvalId: 'p', actor: 'You' };
  assert.equal(sentOnApproval(send, [send, approval]), approval);
  // A time was chosen, nobody approved it, or the approval isn't there to tell.
  assert.equal(sentOnApproval(send, [{ ...approval, sendAt: send.sendAt }]), undefined);
  assert.equal(sentOnApproval({ ...send, approvalId: undefined }, [approval]), undefined);
  assert.equal(sentOnApproval(send, [{ ...approval, mailboxId: 'other' }]), undefined);
  assert.equal(sentOnApproval(send), undefined);
  assert.equal(sentOnApproval(approval, [approval]), undefined);
});

test('the filter names stand in fewer columns before one of them would break', () => {
  for (const language of languages) {
    const labels = filters.map(label => translate(language, label));
    if (language === 'en' || language === 'de') assert.equal(filterColumns(labels, 354, 3.6), 1, language);
    let last = 4;
    for (let scale = 1; scale <= 3.6; scale += .1) {
      const columns = filterColumns(labels, 354, scale);
      assert.ok(columns <= last && [4, 2, 1].includes(columns), language);
      last = columns;
    }
  }
  assert.equal(filterColumns([...filters], 354, 1), 4);
  assert.equal(filterColumns([...filters], 354, 1.5), 2);
  // React Native keeps the old width when only the style of a filter changes.
  assert.match(readFileSync('src/activity/Activity.tsx', 'utf8'), /<View key=\{columns\} style=\{\[s\.filters/);
});
