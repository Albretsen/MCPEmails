// The invite routes store what Resend actually answered (MCPE-8). The staging
// bug this guards: an allowlist skip answers like an accepted send, and used
// to read as "Invite sent".
import assert from 'node:assert/strict';
import test from 'node:test';

import { createResend, INVALID_RECIPIENT_ERROR, SKIPPED_ID_PREFIX } from '@/lib/email/resend';
import {
  deliveryColumns,
  emailReachedInvitee,
  linkOnlyColumns,
  outcomeFromSendAnswer,
  outcomeFromThrow,
} from '@/lib/workspace/invite-delivery';

test('an accepted send is sent, with its Resend id', () => {
  assert.deepEqual(outcomeFromSendAnswer({ data: { id: 'msg_123' }, error: null }), {
    status: 'sent', error: null, messageId: 'msg_123',
  });
});

test('a non-production allowlist skip is skipped, not sent', () => {
  const answer = { data: { id: `${SKIPPED_ID_PREFIX}-abc` }, error: null };
  assert.deepEqual(outcomeFromSendAnswer(answer), { status: 'skipped', error: 'not_allowlisted', messageId: null });
});

test('the real staging wrapper produces an answer read as skipped', async () => {
  const noReport = async () => {};
  const resend = createResend('re_test', { APP_ENV: 'staging', EMAIL_RECIPIENT_ALLOWLIST: 'listed@example.com' }, noReport);
  const answer = await resend.emails.send({
    from: 'MCPEmails <invites@mcpemails.com>', to: 'someone-else@example.com', subject: 's', text: 't',
  });
  assert.equal(outcomeFromSendAnswer(answer).status, 'skipped');
});

test('an invalid recipient and a provider refusal are failures with distinct codes', () => {
  assert.equal(
    outcomeFromSendAnswer({ data: null, error: { name: INVALID_RECIPIENT_ERROR, message: 'x' } }).error,
    'invalid_recipient',
  );
  const refused = outcomeFromSendAnswer({ data: null, error: { name: 'validation_error', message: 'domain not verified' } });
  assert.deepEqual(refused, { status: 'failed', error: 'provider_error', messageId: null });
});

test('a throw is a failure; a missing API key says so', () => {
  assert.equal(outcomeFromThrow(new Error('RESEND_API_KEY is not set')).error, 'not_configured');
  assert.equal(outcomeFromThrow(new Error('fetch failed')).error, 'provider_error');
  assert.equal(outcomeFromThrow('weird').status, 'failed');
});

test('stored columns match the outcome', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  assert.deepEqual(deliveryColumns({ status: 'skipped', error: 'not_allowlisted', messageId: null }, now), {
    email_status: 'skipped', email_error: 'not_allowlisted', email_message_id: null, email_attempted_at: now.toISOString(),
  });
  assert.equal(linkOnlyColumns(now).email_status, 'link');
});

test('only failed, skipped and bounced count as not reaching the person', () => {
  for (const s of ['failed', 'skipped', 'bounced']) assert.equal(emailReachedInvitee(s), false, s);
  for (const s of ['sent', 'link', null, undefined]) assert.equal(emailReachedInvitee(s), true, String(s));
});
