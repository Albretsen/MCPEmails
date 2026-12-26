import { strict as assert } from 'node:assert';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { emailOf, filters, needsTime, permitted, reasonOf, scheduleIssue, statusOf, stepsOf, stillCurrent, stories, storyOf, subjectOf, timeline, unconfirmed,
  type Story } from '../src/activity/timeline.ts';
import { dayName, moment } from '../src/i18n/dates.ts';
import { languages, translate } from '../src/i18n/index.ts';
import { segmentColumns } from '../src/ui/segmentColumns.ts';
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
  const ids = (rows: ActivityEntry[], filter: typeof filters[number]) =>
    timeline(stories(rows), filter, new Date(2030, 0, 4, 12)).flatMap(group => group.data.map(({ entry }) => entry.id));
  assert.deepEqual(ids(rows, 'All'), ['c', 'a', 'b']);
  assert.deepEqual(ids(rows, 'Scheduled'), ['b', 'a']);
  assert.deepEqual(ids(rows, 'Decisions'), ['c']);
  assert.deepEqual(ids(rows, 'Problems'), []);
  assert.deepEqual(ids([failed], 'Problems'), ['a']);
  assert.deepEqual(rows, [scheduled, soon, approval]);
});

// One email the way it usually goes: asked for on the 1st at 10, approved on the 2nd, sent on the 3rd.
const asked: ActivityEntry = { id: 'ask', mailboxId: 'm', version: '1', kind: 'approval', status: 'approved', actor: 'You', assistant: 'Claude',
  createdAt: iso(1), updatedAt: iso(2), subject: 'Delivery date', recipients: ['maya@example.com'], body: 'Thursday.' };
const sent: ActivityEntry = { ...asked, id: 'send', kind: 'send', status: 'sent', version: iso(3), approvalId: 'ask', assistant: undefined,
  createdAt: iso(2), updatedAt: iso(3), sendAt: iso(2) };
const noon = new Date(2030, 0, 4, 12);
const say = (rows: ActivityEntry[], now = noon) => stories(rows).map(story => statusOf(story, now).text);
const told = (story: Story, now = noon) => stepsOf(story, now).map(({ text, at }) => at ? text + ' · ' + new Date(at).getDate() : text);

function orders<Item>(items: Item[]): Item[][] {
  return items.length < 2 ? [items] : items.flatMap((item, index) => orders(items.toSpliced(index, 1)).map(rest => [item, ...rest]));
}

test('one email is one row, in whatever order its parts arrive, and says where it ended', () => {
  for (const rows of orders([asked, sent, scheduled])) {
    const all = stories(rows);
    assert.equal(all.length, 2);
    const story = storyOf(rows, asked)!;
    assert.deepEqual(story, { requests: [asked], sends: [sent], entry: sent });
    // Opened from the row, or from an older page that knew the request.
    assert.deepEqual(storyOf(rows, sent), story);
    assert.equal(statusOf(story, noon).text, 'Sent');
    assert.deepEqual(told(story), ['Asked by Claude · 1', 'Approved by you · 2', 'Sent · 3']);
  }
});

test('an entry whose partner is not in the list stays alone', () => {
  assert.deepEqual(say([sent]), ['Sent']);
  assert.deepEqual(say([asked]), ['Approved']);
  // The same id in another inbox is another email.
  assert.equal(stories([asked, { ...sent, mailboxId: 'other' }]).length, 2);
  assert.deepEqual(told(storyOf([sent], sent)!), ['Sent · 3']);
  assert.deepEqual(told(storyOf([{ ...asked, assistant: undefined, actor: undefined }], asked)!), ['Asked for approval · 1', 'Approved · 2']);
  assert.equal(storyOf([sent], asked), undefined);
  // On the test account a request and its send have the same id.
  assert.equal(stories([asked, { ...sent, id: 'ask' }]).length, 1);
});

test('a failure after an approval is what the row says, and the last of several sends decides', () => {
  const lost: ActivityEntry = { ...sent, id: 'first', status: 'failed', reason: 'The message could not be sent.', updatedAt: iso(2) };
  for (const rows of orders([asked, lost])) {
    assert.deepEqual(say(rows), ['Not sent']);
    assert.equal(timeline(stories(rows), 'Problems').length, 1);
  }
  const second = { ...sent, createdAt: iso(3) };
  for (const rows of orders([asked, lost, second])) {
    const [story] = stories(rows);
    assert.deepEqual([stories(rows).length, story.entry.id, statusOf(story, noon).text], [1, 'send', 'Sent']);
    assert.equal(timeline([story], 'Problems').length, 0);
    assert.deepEqual(told(story), ['Asked by Claude · 1', 'Approved by you · 2', 'Not sent · 2', 'Sent · 3']);
  }
  // Two from the same moment: the one a person has to know about.
  for (const rows of orders([asked, lost, sent])) assert.deepEqual(say(rows), ['Not sent']);
  const doubt = { ...lost, outcomeUnknown: true };
  assert.deepEqual(stories([asked, doubt]).map(story => statusOf(story, noon)), [{ state: 'unconfirmed', text: 'Not confirmed as sent', tone: 'amber' }]);
});

test('a request that was put up again is the same email, and says so until the new one is decided', () => {
  const old: ActivityEntry = { ...asked, id: 'old', status: 'expired', actor: undefined, createdAt: iso(1), updatedAt: iso(2), renewedAs: 'newer' };
  // The new one waits in Attention, where Activity doesn't list it.
  assert.deepEqual(say([old]), ['Requested again']);
  assert.deepEqual(told(stories([old])[0]), ['Asked by Claude · 1', 'Expired · 2', 'Requested again']);
  const newer: ActivityEntry = { ...old, id: 'newer', createdAt: iso(2), updatedAt: iso(3), renewedAs: 'newest' };
  const newest: ActivityEntry = { ...asked, id: 'newest', createdAt: iso(3), updatedAt: iso(4) };
  const gone: ActivityEntry = { ...sent, approvalId: 'newest', createdAt: iso(4), updatedAt: iso(4) };
  for (const rows of orders([old, newer, newest, gone])) {
    const all = stories(rows);
    assert.deepEqual(all, [{ requests: [old, newer, newest], sends: [gone], entry: gone }]);
    for (const part of rows) assert.deepEqual(storyOf(rows, part), all[0]);
    assert.deepEqual(told(all[0]), ['Asked by Claude · 1', 'Expired · 2', 'Requested again · 2', 'Expired · 3', 'Requested again · 3', 'Approved by you · 4', 'Sent · 4']);
  }
  assert.deepEqual(say([old, { ...newer, renewedAs: undefined, status: 'rejected', actor: 'Sam' }]), ['Rejected']);
  // One in the middle is missing: what is left still tells the truth.
  assert.deepEqual(say([old, newest, gone]).sort(), ['Requested again', 'Sent']);
  // Never for ever, whatever the server says.
  for (const circle of [[{ ...old, renewedAs: 'old' }], [old, { ...newer, renewedAs: 'old' }]])
    assert.deepEqual(stories(circle).flatMap(({ requests }) => requests).length, circle.length);
});

test('a time somebody chose is told, and one the queue gave an approved email is not', () => {
  const later: ActivityEntry = { ...asked, sendAt: iso(5) };
  const waits: ActivityEntry = { ...sent, status: 'scheduled', sendAt: iso(5), updatedAt: iso(2) };
  const at = moment(iso(5), noon, true);
  assert.equal(at.slice(0, 10), 'tomorrow, ');
  assert.deepEqual(say([later, waits]), ['Scheduled for ' + at]);
  assert.deepEqual(told(stories([later, waits])[0]), ['Asked by Claude · 1', 'Approved by you · 2', 'Scheduled for ' + at]);
  assert.equal(timeline(stories([later, waits]), 'Scheduled', noon).length, 1);
  // Its time has come. The server says so only once it has been picked up.
  const due = new Date(iso(5));
  assert.deepEqual(say([later, waits], due), ['Sending…']);
  assert.equal(timeline(stories([later, waits]), 'Scheduled', due).length, 0);
  // Approved without a time: on its way at once, also when the phone's clock is a little behind.
  const now = new Date(Date.parse(iso(2)) - 30_000);
  assert.deepEqual(say([asked, { ...sent, status: 'scheduled' }], now), ['Sending…']);
  // Scheduled by an assistant without asking anyone.
  const alone: ActivityEntry = { ...waits, approvalId: undefined, actor: 'You' };
  assert.deepEqual(told(stories([alone])[0]), ['Scheduled by you · 2', 'Scheduled for ' + at]);
  assert.deepEqual(told(stories([{ ...alone, assistant: 'ChatGPT' }])[0])[0], 'Scheduled by ChatGPT · 2');
  // Sent from Drafts, or by an assistant that didn't have to ask.
  assert.deepEqual(told(stories([{ ...sent, approvalId: undefined, sendAt: undefined, actor: undefined, sentBy: 'You' }])[0]), ['Sent by you · 3']);
  assert.deepEqual(told(stories([{ ...sent, approvalId: undefined, assistant: 'Claude' }])[0]), ['Sent by Claude · 3']);
});

test('the page shows the email that was sent, also when its details are gone', () => {
  const emptied: ActivityEntry = { ...sent, subject: 'Scheduled email', recipients: [], body: undefined };
  const [story] = stories([asked, emptied]);
  assert.equal(emailOf(story), asked);
  assert.equal(emailOf(stories([asked, sent])[0]), sent);
  assert.equal(subjectOf(emailOf(stories([emptied])[0])), 'An email');
  assert.equal(subjectOf({ ...emptied, subject: 'Email', recipients: ['maya@example.com'] }), 'Email');
  assert.equal(subjectOf({ ...asked, subject: 'No subject' }), 'No subject');
});

test('groups local days across year boundaries', () => {
  const now = new Date(2030, 0, 1, 1);
  assert.equal(dayName(new Date(2029, 11, 31).getTime(), now), 'Yesterday');
  assert.equal(dayName(new Date(2030, 0, 1).getTime(), now), 'Today');
  assert.equal(dayName(new Date(2030, 0, 2).getTime(), now), 'Tomorrow');
});

test('days are named the way people say them', () => {
  const now = new Date(2030, 0, 16, 15);
  const day = (month: number, date: number, year = 2030) => new Date(year, month, date).getTime();
  assert.equal(dayName(day(0, 14), now), 'Monday');
  assert.equal(dayName(day(0, 10), now), 'Thursday');
  assert.equal(dayName(day(0, 22), now), 'Tuesday');
  // A week away the same weekday would be two days.
  assert.equal(dayName(day(0, 9), now), 'January 9');
  assert.equal(dayName(day(0, 23), now), 'January 23');
  assert.equal(dayName(day(11, 31, 2029), now), 'December 31, 2029');
  assert.equal(dayName(day(0, 17), now, true), 'tomorrow');
  assert.equal(dayName(day(0, 14), now, true), 'Monday');
  assert.match(moment(new Date(2030, 0, 15, 14, 30), now), /^Yesterday, 2:30\sPM$/);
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

test('a send that may have gone out is not a failure, and is never offered again', () => {
  const doubt: ActivityEntry = { ...failed, outcomeUnknown: true, reason: 'Delivery could not be confirmed. Check Sent before trying again.' };
  assert.ok(unconfirmed(doubt));
  assert.equal(permitted(doubt, 'retry'), false);
  assert.equal(timeline(stories([doubt]), 'Problems').length, 1);
  for (const entry of [failed, { ...doubt, status: 'sent' as const }, { ...doubt, outcomeUnknown: undefined }]) assert.equal(unconfirmed(entry), false);
  // The list and the page only read the words and the color through one function.
  const page = readFileSync('src/activity/Activity.tsx', 'utf8');
  assert.equal(page.match(/statusOf\(/g)?.length, 2);
  assert.doesNotMatch(page, /t\('(?:Sent|Not sent|Failed|Approved)'\)/);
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

test('the filter names stand in fewer columns before one of them would break', () => {
  for (const language of languages) {
    const labels = filters.map(label => translate(language, label));
    if (language === 'en' || language === 'de') assert.equal(segmentColumns(labels, 354, 3.6), 1, language);
    let last = 4;
    for (let scale = 1; scale <= 3.6; scale += .1) {
      const columns = segmentColumns(labels, 354, scale);
      assert.ok(columns <= last && [4, 2, 1].includes(columns), language);
      last = columns;
    }
  }
  assert.equal(segmentColumns([...filters], 354, 1), 4);
  assert.equal(segmentColumns([...filters], 354, 1.5), 2);
  // React Native keeps the old width when only the style of a choice changes.
  assert.match(readFileSync('src/ui/Segments.tsx', 'utf8'), /<Choices key=\{columns\}/);
});
