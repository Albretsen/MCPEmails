// A send the workspace recipient rule held (send_approvals.hold_reason =
// 'recipient_rule', migration 20261111190100) on a company mailbox is decided
// by an owner or admin only. Since 20261201220000 (MCPE-4) a personal mailbox
// is its owner's alone: they decide every hold on it, recipient-rule holds
// included, and nobody else (owner and admins included) sees it. Plus the
// never-throwing audit writer.
//
// Run: npm run test:approvals
import assert from 'node:assert/strict';
import test from 'node:test';
import { approvalAccess, holdReasonOf, RECIPIENT_RULE_HOLD_REASON } from './access.ts';
import { recordWorkspaceAuditEvent, workspaceAuditRow, WORKSPACE_AUDIT_KINDS } from '../workspace/audit-events.ts';

const ME = 'user-me';
const mine = { visibility: 'private', owner_user_id: ME };
const company = { visibility: 'company', owner_user_id: 'someone' };

test('the owner of a personal mailbox decides every hold on it, recipient-rule holds included, in full view', () => {
  for (const role of ['member', 'admin', 'owner']) {
    for (const reason of [undefined, null, RECIPIENT_RULE_HOLD_REASON]) {
      assert.deepEqual(approvalAccess(role, ME, mine, reason), { hidden: false, redacted: false, canDecide: true }, `${role} ${reason}`);
      // canRead from SQL does not widen or narrow the owner's own mailbox.
      assert.deepEqual(approvalAccess(role, ME, mine, reason, false), { hidden: false, redacted: false, canDecide: true }, `${role} ${reason} canRead=false`);
    }
  }
});

test("someone else's personal mailbox is hidden from everyone, owner and admins included, whatever the hold or canRead", () => {
  const theirs = { visibility: 'private', owner_user_id: 'other' };
  for (const role of ['owner', 'admin', 'member', 'viewer']) {
    for (const reason of [null, RECIPIENT_RULE_HOLD_REASON]) {
      for (const canRead of [undefined, true, false]) {
        const a = approvalAccess(role, ME, theirs, reason, canRead);
        assert.equal(a.hidden, true, `${role} ${reason} ${canRead}`);
        assert.equal(a.canDecide, false, `${role} ${reason} ${canRead}`);
        assert.equal(a.showRecipients, undefined, `${role} ${reason} ${canRead}`);
      }
    }
  }
  // An inbox id whose row did not embed reads as a personal mailbox of nobody.
  assert.equal(approvalAccess('owner', ME, { visibility: 'private', owner_user_id: null }).hidden, true);
});

test('owners and admins decide a recipient-rule hold on a company mailbox, readable or not, and on a send with no inbox', () => {
  for (const role of ['owner', 'admin']) {
    assert.equal(approvalAccess(role, ME, company, RECIPIENT_RULE_HOLD_REASON).canDecide, true, role);
    assert.equal(approvalAccess(role, ME, company, RECIPIENT_RULE_HOLD_REASON, false).canDecide, true, role);
    assert.equal(approvalAccess(role, ME, null, RECIPIENT_RULE_HOLD_REASON).canDecide, true, role);
  }
});

test('a company mailbox: canRead decides visibility; without it, the row (everyone_access) does', () => {
  const chosen = { visibility: 'company', owner_user_id: 'other', everyone_access: null };
  for (const role of ['owner', 'admin']) {
    assert.deepEqual(approvalAccess(role, ME, company, null, true), { hidden: false, redacted: false, canDecide: true }, role);
    assert.deepEqual(approvalAccess(role, ME, company, null, false), { hidden: false, redacted: true, canDecide: true }, role);
    assert.deepEqual(approvalAccess(role, ME, chosen, null), { hidden: false, redacted: true, canDecide: true }, role);
    // A per-person grant (canRead from SQL) opens a chosen-people mailbox.
    assert.deepEqual(approvalAccess(role, ME, chosen, null, true), { hidden: false, redacted: false, canDecide: true }, role);
  }
  for (const level of ['read', 'send', undefined]) {
    assert.deepEqual(approvalAccess('member', ME, { ...company, everyone_access: level }), { hidden: false, redacted: false, canDecide: false }, String(level));
  }
  assert.equal(approvalAccess('member', ME, chosen).hidden, true);
  assert.equal(approvalAccess('member', ME, company, null, false).hidden, true);
  assert.deepEqual(approvalAccess('member', ME, chosen, null, true), { hidden: false, redacted: false, canDecide: false });
});

test('a recipient-rule hold on a company mailbox they cannot read shows owner/admin the recipients; an ordinary hold does not', () => {
  const unreadable = { visibility: 'company', owner_user_id: 'other', everyone_access: null };
  for (const role of ['owner', 'admin']) {
    const rule = approvalAccess(role, ME, unreadable, RECIPIENT_RULE_HOLD_REASON);
    assert.equal(rule.redacted, true, role);
    assert.equal(rule.showRecipients, true, role);
    assert.equal(approvalAccess(role, ME, unreadable, null).showRecipients, undefined, role);
    assert.equal(approvalAccess(role, ME, company, RECIPIENT_RULE_HOLD_REASON, false).showRecipients, true, role);
  }
  assert.equal(approvalAccess('member', ME, unreadable, RECIPIENT_RULE_HOLD_REASON).hidden, true);
});

test('viewers and members never decide a recipient-rule hold on a company inbox', () => {
  assert.equal(approvalAccess('viewer', ME, company, RECIPIENT_RULE_HOLD_REASON).canDecide, false);
  assert.equal(approvalAccess('member', ME, company, RECIPIENT_RULE_HOLD_REASON).canDecide, false);
});

test('holdReasonOf reads the selected column', () => {
  assert.equal(holdReasonOf({ hold_reason: 'recipient_rule' }), 'recipient_rule');
  assert.equal(holdReasonOf({ hold_reason: null }), null);
  assert.equal(holdReasonOf({}), null);
  assert.equal(holdReasonOf(null), null);
});

test('workspaceAuditRow: column names, target capped, details default', () => {
  assert.deepEqual(workspaceAuditRow({ workspaceId: 'w', actorUserId: 'u', kind: 'member_left' }), {
    workspace_id: 'w', actor_user_id: 'u', kind: 'member_left', target: null, details: {},
  });
  assert.equal((workspaceAuditRow({ workspaceId: 'w', actorUserId: null, kind: 'invite_sent', target: 'x'.repeat(400) }).target as string).length, 320);
  assert.equal(WORKSPACE_AUDIT_KINDS.length, 23, 'mirrors the workspace_audit_events kind CHECK including address book management');
  for (const kind of ['ownership_transferred', 'inbox_access_changed', 'inbox_made_personal', 'approval_decided', 'mail_settings_changed', 'address_book_connected', 'address_book_disconnected', 'contact_approved', 'contact_rejected', 'contact_created', 'contact_updated', 'contact_deleted'] as const) {
    assert.ok(WORKSPACE_AUDIT_KINDS.includes(kind), kind);
  }
});

test('recordWorkspaceAuditEvent never throws: an error, a throw, a factory that throws', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const inserted: unknown[] = [];
    const ok = { from: (t: string) => ({ insert: async (row: unknown) => { inserted.push([t, row]); return { error: null }; } }) };
    assert.equal(await recordWorkspaceAuditEvent(ok, { workspaceId: 'w', actorUserId: 'u', kind: 'role_changed', target: 't', details: { from: 'member', to: 'admin' } }), true);
    assert.deepEqual(inserted, [['workspace_audit_events', { workspace_id: 'w', actor_user_id: 'u', kind: 'role_changed', target: 't', details: { from: 'member', to: 'admin' } }]]);
    const err = { from: () => ({ insert: async () => ({ error: { message: 'nope' } }) }) };
    assert.equal(await recordWorkspaceAuditEvent(err, { workspaceId: 'w', actorUserId: 'u', kind: 'member_left' }), false);
    const throws = { from: () => { throw new Error('boom'); } };
    assert.equal(await recordWorkspaceAuditEvent(throws, { workspaceId: 'w', actorUserId: 'u', kind: 'member_left' }), false);
    assert.equal(await recordWorkspaceAuditEvent(() => { throw new Error('no env'); }, { workspaceId: 'w', actorUserId: 'u', kind: 'member_left' }), false);
  } finally {
    console.error = original;
  }
});
