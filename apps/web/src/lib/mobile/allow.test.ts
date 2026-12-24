import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { encryptToken } from '@/lib/crypto';
import { allowAlways, allowOffer, allowRules, changeRule } from './allow';
import type { MobileContext } from './auth';

/* eslint-disable @typescript-eslint/no-explicit-any */

process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const id = (n: number) => `${String(n).repeat(8)}-aaaa-4111-8111-aaaaaaaaaaaa`;
const [me, workspaceId, approvalId, mailboxId, automationId, otherId] = [1, 2, 3, 4, 5, 6].map(id);
const key = { id: approvalId, mailboxId, revision: 3, createdAt: '2026-12-22T10:00:00.000Z' };
const to = ['books@example.com'];
const seal = (v: unknown) => ({ v: 1, data: encryptToken(JSON.stringify(v)) });
const print = (rule: any) => JSON.stringify([rule.filter, rule.action, rule.inbox_id, rule.api_key_id]);

/**
 * In-memory tables with the parts of the no_approval_* functions this relies on.
 * The functions themselves are covered by supabase/tests/no_approval_*.sql.
 */
function setup({ payload = {}, row = {}, box = {}, rule = {}, role = 'owner' }: Record<string, any> = {}) {
  const inboxes: any = { id: mailboxId, workspace_id: workspaceId, visibility: 'company', owner_user_id: me, status: 'active',
    email_address: 'me@example.org', provider: 'gmail', deleted_at: null, parked_at: null, ...box };
  const automation: any = { id: automationId, workspace_id: workspaceId, inbox_id: mailboxId, api_key_id: 'k', name: 'Invoices',
    filter: { from: 'billing@example.net', has_attachment: true }, action: { type: 'forward', to }, deleted_at: null, ...rule };
  const approval: any = {
    id: approvalId, workspace_id: workspaceId, inbox_id: mailboxId, revision: 3, created_at: key.createdAt, status: 'pending',
    operation: 'email_forward', triage_rule_id: automationId, triage_rule_name: 'Invoices', hold_reason: null,
    no_approval_wait_reason: null, requested_by: 'someone', api_key_id: 'k', send_at: null, expires_at: null,
    decided_by: null, decided_at: null, payload_encrypted: true, inboxes,
    payload: seal({ inbox_id: mailboxId, message_id: 'm1', to, ...payload }), summary: seal({ to, subject: 'Fwd: Invoice' }), ...row,
  };
  const tables: Record<string, any[]> = {
    send_approvals: [approval], inboxes: [inboxes], triage_rules: [automation], no_approval_rules: [], no_approval_workspace_state: [],
  };
  const state = { role, tick: 0, beforeSave: undefined as undefined | ((args: any) => any), saves: [] as any[],
    calls: [] as any[], missing: false, loseAnswer: false };
  const covers = (r: any, list: string[]) => list.every(a => r.recipients.includes(a)) &&
    (r.scope === 'all_automations' || r.no_approval_rule_automations.some((a: any) => a.triage_rule_id === automationId));

  function from(name: string) {
    let rows = [...tables[name]];
    let one = false;
    const chain: any = {
      select: () => chain, order: () => chain, or: () => chain,
      eq: (f: string, v: unknown) => { rows = rows.filter(r => r[f] === v); return chain; },
      in: (f: string, v: unknown[]) => { rows = rows.filter(r => v.includes(r[f])); return chain; },
      is: (f: string, v: unknown) => { if (!f.includes('.')) rows = rows.filter(r => r[f] === v); return chain; },
      maybeSingle: () => { one = true; return chain; },
      then: (ok: any, no: any) => Promise.resolve({ data: structuredClone(one ? rows[0] ?? null : rows), error: null }).then(ok, no),
    };
    return chain;
  }
  // The database compares and saves under a row lock, so nothing gets in between.
  let lock: Promise<any> = Promise.resolve();
  async function fromForward(args: any) {
    if (state.missing) return { data: null, error: { code: 'PGRST202', message: 'not found' } };
    state.calls.push(args);
    const failed = args.p_check_only ? undefined : await state.beforeSave?.(args);
    if (failed) return { data: null, error: failed };
    const now = { filter: automation.filter, action: automation.action, inbox_id: automation.inbox_id, api_key_id: automation.api_key_id };
    const answer = (result: string) => ({ data: { result }, error: null });
    if (automation.deleted_at || !isDeepStrictEqual(now, args.p_expected)) return answer('changed');
    if (tables.no_approval_workspace_state.some(s => s.paused_at)) return answer('blocked');
    const { data } = await db.rpc('no_approval_evaluate', args);
    if (data.covered) return answer('covered');
    if (data.reason) return answer('blocked');
    if (args.p_check_only) return answer('open');
    const saved = await auth.rpc('no_approval_rule_save_as_shown', { p_workspace_id: args.p_workspace_id, p_rule_id: null, p_name: args.p_name,
      p_recipients: args.p_recipients, p_scope: 'chosen_automations', p_automation_ids: [args.p_triage_rule_id],
      p_inbox_ids: [now.inbox_id], p_daily_limit: args.p_daily_limit, p_time_zone: args.p_time_zone,
      p_verified_senders_only: true, p_enabled: true });
    assert.equal(saved.error, null);
    // Saved, but the answer never arrives.
    if (state.loseAnswer) { state.loseAnswer = false; return { data: null, error: { code: '', message: 'fetch failed' } }; }
    return answer('saved');
  }
  const db: any = { from, rpc: async (name: string, args: any) => {
    if (name === 'visible_inbox_ids') return { data: ctx.inboxIds, error: null };
    if (name === 'no_approval_rules_overview') return { error: null, data: {
      paused_all: false, rules: tables.no_approval_rules.map(r => ({ ...r, used_today: 2,
        automations: r.no_approval_rule_automations.map((a: any) => ({ id: a.triage_rule_id, name: automation.name, voided: false })) })),
    } };
    assert.equal(name, 'no_approval_evaluate');
    const rules = tables.no_approval_rules.filter(r => covers(r, args.p_recipients));
    const live = rules.find(r => r.enabled && !r.paused_at && (r.scope === 'all_automations' ||
      r.no_approval_rule_automations[0].fingerprint === print(automation)));
    return { error: null, data: live ? { covered: true, reason: null } : { covered: false,
      reason: !rules.length ? null : !rules.some(r => r.enabled) ? 'coverage_off' : rules.some(r => r.paused_at) ? 'coverage_paused' : 'coverage_voided' } };
  } };
  const auth: any = { rpc: async (name: string, args: any) => {
    if (!['owner', 'admin'].includes(state.role)) return { data: null, error: { code: '42501', message: 'no_approval_forbidden' } };
    if (name === 'no_approval_rule_delete') {
      const before = tables.no_approval_rules.length;
      tables.no_approval_rules = tables.no_approval_rules.filter(r => r.id !== args.p_rule_id);
      return { data: tables.no_approval_rules.length < before, error: null };
    }
    if (name === 'no_approval_rule_from_forward') return lock = lock.then(() => fromForward(args));
    assert.equal(name, 'no_approval_rule_save_as_shown');
    state.saves.push(args);
    let saved = tables.no_approval_rules.find(r => r.id === args.p_rule_id);
    if (!saved) {
      saved = { id: id(7).slice(0, -1) + state.tick, workspace_id: workspaceId, created_by: me, paused_at: null, no_approval_rule_automations: [] };
      tables.no_approval_rules.push(saved);
    }
    if (args.p_enabled && !saved.enabled) saved.paused_at = null;
    Object.assign(saved, { name: args.p_name, recipients: args.p_recipients, scope: args.p_scope, inbox_ids: args.p_inbox_ids,
      daily_limit: args.p_daily_limit, time_zone: args.p_time_zone, verified_senders_only: args.p_verified_senders_only,
      enabled: args.p_enabled, updated_at: 'v' + ++state.tick });
    saved.no_approval_rule_automations = args.p_automation_ids.map((a: string) =>
      saved.no_approval_rule_automations.find((x: any) => x.triage_rule_id === a) ??
      { triage_rule_id: a, fingerprint: print(automation), triage_rules: { deleted_at: null, action: { type: 'forward' } } });
    return { data: saved.id, error: null };
  } };
  const ctx = { db, fixture: false, workspaceId, userId: me, email: 'me@example.org', inboxIds: [mailboxId], role } as MobileContext;
  return {
    ctx, auth, approval, automation, inboxes, state, tables, get rules() { return tables.no_approval_rules; },
    offer: () => allowOffer(ctx, auth, key),
    approve: (by = me) => Object.assign(approval, { status: 'approved', decided_by: by, decided_at: new Date().toISOString() }),
    create: (version: string, patch = {}) => allowAlways(ctx, auth, { ...key, version, timeZone: 'Europe/Oslo', ...patch }),
  };
}

async function offered(options?: Record<string, any>) {
  const s = setup(options);
  const offer = await s.offer();
  assert.ok(offer);
  s.approve();
  return { s, offer };
}

test('offers exactly the held recipients, this automation and its conditions', async () => {
  const s = setup();
  const offer = await s.offer();
  assert.deepEqual({ ...offer, version: '' }, { recipients: to, automation: 'Invoices', dailyLimit: 25, version: '', note: '',
    conditions: [{ field: 'from', value: 'billing@example.net' }, { field: 'has_attachment', value: true }] });
  assert.equal(s.rules.length, 0);
  assert.equal(s.state.saves.length, 0);
  // Only a rule someone approves is written.
  assert.ok(s.state.calls.every(a => a.p_check_only));
});

test('creates one narrow rule and repeats safely', async () => {
  const { s, offer } = await offered();
  assert.equal(await s.create(offer.version), 'saved');
  const { p_rule_id, p_enabled, ...args } = s.state.saves[0];
  assert.equal(p_rule_id, null);
  assert.equal(p_enabled, true);
  assert.deepEqual(args, { p_workspace_id: workspaceId, p_name: 'books@example.com', p_recipients: to, p_scope: 'chosen_automations',
    p_automation_ids: [automationId], p_inbox_ids: [mailboxId], p_daily_limit: 25, p_time_zone: 'Europe/Oslo', p_verified_senders_only: true });
  assert.equal(await s.create(offer.version), 'saved');
  assert.equal(s.rules.length, 1);
  assert.equal(s.state.saves.length, 1);
});

test('addresses, names or scope from the phone are never read', async () => {
  const { s, offer } = await offered();
  assert.equal(await s.create(offer.version, { recipients: ['evil@example.com'], to: ['evil@example.com'], name: 'x',
    scope: 'all_automations', note: 'x' }), 'saved');
  assert.deepEqual(s.rules[0].recipients, to);
  assert.equal(s.rules[0].scope, 'chosen_automations');
});

for (const [name, options] of Object.entries<Record<string, any>>({
  'an ordinary assistant send': { row: { operation: 'email_send', triage_rule_id: null }, payload: { subject: 'Hi', body: 'Hi', cc: [], bcc: [] } },
  'a forward no automation made': { row: { triage_rule_id: null, triage_rule_name: null } },
  'a failed sender': { row: { no_approval_wait_reason: 'sender_failed' } },
  'an unverified sender': { row: { no_approval_wait_reason: 'sender_unverified' } },
  'a recipient rule hold': { row: { hold_reason: 'recipient_rule' } },
  'a removed automation': { rule: { deleted_at: '2026-12-22' } },
  'an automation that no longer forwards': { rule: { action: { type: 'mark_read' } } },
  'an automation moved to another inbox': { rule: { inbox_id: otherId } },
  'a copy the automation does not send': { payload: { cc: ['extra@example.com'] } },
  'a recipient added since it was held': { rule: { action: { type: 'forward', to: [...to, 'new@example.com'] } } },
  'a recipient removed since it was held': { payload: { to: [...to, 'old@example.com'] } },
  'a note added since it was held': { rule: { action: { type: 'forward', to, note: 'New' } } },
  'a note changed since it was held': { payload: { body: 'Old' }, rule: { action: { type: 'forward', to, note: 'New' } } },
  'a note removed since it was held': { payload: { body: 'Old' } },
  'a note with hidden text': { payload: { body: 'a\u2028b' }, rule: { action: { type: 'forward', to, note: 'a\u2028b' } } },
  'a condition the provider ignores': { box: { provider: 'imap' } },
  'an address the rules cannot hold': { payload: { to: ['a/b@example.com'] }, rule: { action: { type: 'forward', to: ['a/b@example.com'] } } },
  'conditions that cannot be shown': { rule: { filter: { from: 'a@example.com', raw: 'ALL' } } },
  'conditions with hidden text': { rule: { filter: { subject: 'Invoice\u202e' } } },
  ...Object.fromEntries(['-invoice', 'in:inbox', 'larger:1', 'OR', 'invoice OR offer', 'invoice in:inbox', 'invoice -offer', 'inv*', '{a b}', '(a b)', '"invoice"', 'a|b', 'in\u2029voice'].map(text =>
    ['the search operator ' + JSON.stringify(text), { rule: { filter: { text } } }])),
  'the sender "me"': { rule: { filter: { from: 'me' } } },
  ...Object.fromEntries(['\u2028', '\u2029', '\u202e', '\u2066', '\u2069', '\u061c', '\u200f', '\u0007', '\n'].map(c =>
    ['a name with ' + JSON.stringify(c), { rule: { name: 'Invoices' + c + 'Limits: 1' } }])),
  'an inactive mailbox': { box: { status: 'error' } },
})) test('no offer for ' + name, async () => {
  assert.equal(await setup(options).offer(), null);
});

test('members and viewers get no offer and cannot create', async () => {
  // A member decides for their own private mailbox, but not on rules.
  for (const role of ['member', 'viewer']) {
    const s = setup({ role, box: { visibility: 'private' } });
    assert.equal(await s.offer().catch(error => error.status === 403 ? null : error), null);
    s.approve();
    assert.equal(await s.create('any'), 'changed');
    assert.equal(s.state.saves.length, 0);
  }
});

test('a private mailbox is its owner’s alone', async () => {
  assert.ok(await setup({ box: { visibility: 'private' } }).offer());
  const s = setup({ box: { visibility: 'private', owner_user_id: otherId } });
  await assert.rejects(s.offer(), { status: 403 });
  s.approve();
  assert.equal(await s.create('any'), 'changed');
  s.ctx.inboxIds = [];
  await assert.rejects(s.offer(), { status: 403 });
});

test('a stale revision is refused before anything is offered', async () => {
  const s = setup({ row: { revision: 4 } });
  await assert.rejects(s.offer(), { status: 409 });
});

test('a rule needs this person’s own recent approval of the same version', async () => {
  const { s, offer } = await offered();
  for (const patch of [
    { status: 'pending' }, { status: 'rejected' }, { decided_by: otherId }, { revision: 4 },
    { decided_at: new Date(Date.now() - 31 * 60_000).toISOString() }, { decided_at: null },
  ]) {
    const before = { ...s.approval };
    Object.assign(s.approval, patch);
    assert.equal(await s.create(offer.version), 'changed', JSON.stringify(patch));
    Object.assign(s.approval, before);
  }
  assert.equal(await s.create(offer.version, { createdAt: '2026-12-22T10:00:01.000Z' }), 'changed');
  assert.equal(s.state.saves.length, 0);
});

test('an automation edited after the person read it is refused', async () => {
  for (const change of [{ filter: { from: 'anyone@example.net' } }, { action: { type: 'forward', to, note: 'hi' } },
    { api_key_id: 'other' }, { deleted_at: 'now' }]) {
    const { s, offer } = await offered();
    Object.assign(s.automation, change);
    assert.equal(await s.create(offer.version), 'changed');
    assert.equal(s.state.saves.length, 0);
  }
});

test('a filter flipped while the rule is saved is never confirmed, even when flipped back', async () => {
  const { s, offer } = await offered();
  const shown = s.automation.filter;
  s.state.beforeSave = () => { s.automation.filter = { from: 'anyone@example.net' }; };
  assert.equal(await s.create(offer.version), 'changed');
  assert.equal(s.rules.length, 0);
  assert.deepEqual(s.state.calls.at(-1).p_expected.filter, shown);
  s.automation.filter = shown;
  s.state.beforeSave = undefined;
  assert.equal(await s.create(offer.version), 'saved');
  assert.equal(s.rules[0].no_approval_rule_automations[0].fingerprint, print(s.automation));
});

test('before the migration nothing is offered or saved', async () => {
  const { s, offer } = await offered();
  s.state.missing = true;
  assert.equal(await s.create(offer.version), 'unknown');
  s.approval.status = 'pending';
  assert.equal(await s.offer(), null);
  assert.equal(s.state.saves.length, 0);
});

test('a role lost between approving and saving leaves no rule', async () => {
  const { s, offer } = await offered();
  s.state.role = 'member';
  assert.equal(await s.create(offer.version), 'changed');
  assert.equal(s.rules.length, 0);
});

test('an unknown outcome says so, and a retry ends in the truth', async () => {
  for (const minutes of [0, 45]) {
    const { s, offer } = await offered();
    s.state.loseAnswer = true;
    assert.equal(await s.create(offer.version), 'unknown');
    assert.equal(s.rules.length, 1);
    // Also when the retry comes too late to make a rule.
    s.approval.decided_at = new Date(Date.now() - minutes * 60_000).toISOString();
    assert.equal(await s.create(offer.version), 'saved');
    assert.equal(s.rules.length, 1);
  }
  const { s, offer } = await offered();
  s.state.beforeSave = () => ({ code: '57014', message: 'timeout' });
  assert.equal(await s.create(offer.version), 'unknown');
  s.state.beforeSave = () => ({ code: '22023', message: 'no_approval_not_covered' });
  assert.equal(await s.create(offer.version), 'changed');
  s.state.beforeSave = undefined;
  assert.equal(await s.create(offer.version), 'saved');
  assert.equal(s.rules.length, 1);
});

test('the note is shown, with or without a signature after it', async () => {
  const rule = { action: { type: 'forward', to, note: 'For the books' } };
  for (const body of ['For the books', 'For the books\n\n-- \nMe'])
    assert.equal((await setup({ rule, payload: { body } }).offer())?.note, 'For the books');
  assert.equal((await setup({ payload: { body: '\n\n-- \nMe' } }).offer())?.note, '');
});

test('Gmail matches a text condition anywhere in the message, and it says so', async () => {
  const rule = { filter: { body: 'Invoice 2026' } };
  assert.equal((await setup({ rule }).offer())?.conditions[0].field, 'text');
  assert.equal((await setup({ rule, box: { provider: 'imap' } }).offer())?.conditions[0].field, 'body');
});

test('a double tap keeps one rule', async () => {
  const { s, offer } = await offered();
  const results = await Promise.all([s.create(offer.version), s.create(offer.version)]);
  assert.deepEqual(results, ['saved', 'saved']);
  assert.equal(s.rules.length, 1);
  assert.equal(await s.create(offer.version), 'saved');
  assert.equal(s.rules.length, 1);
});

test('a rule someone switched off or paused, or Pause all, is not worked around', async () => {
  for (const patch of [{ enabled: false }, { paused_at: 'now' }, { fingerprint: 'old' }, 'all'] as any[]) {
    const { s, offer } = await offered();
    if (patch === 'all') s.tables.no_approval_workspace_state.push({ workspace_id: workspaceId, paused_at: 'now' });
    else {
      await s.create(offer.version);
      Object.assign(s.rules[0], patch);
      if (patch.fingerprint) s.rules[0].no_approval_rule_automations[0].fingerprint = 'old';
    }
    const saves = s.state.saves.length;
    assert.equal(await s.create(offer.version), 'blocked');
    assert.equal(s.state.saves.length, saves);
    s.approval.status = 'pending';
    assert.equal(await s.offer(), null);
  }
});

test('nothing is offered when a rule already covers it', async () => {
  const { s, offer } = await offered();
  await s.create(offer.version);
  s.approval.status = 'pending';
  assert.equal(await s.offer(), null);
});

test('list, pause, resume and remove', async () => {
  const { s, offer } = await offered();
  await s.create(offer.version);
  const [rule] = (await allowRules(s.ctx)).rules;
  assert.deepEqual(rule, { id: rule.id, version: rule.version, name: to[0], recipients: to, allAutomations: false,
    automations: [{ name: 'Invoices', changed: false }], otherAutomations: 0, allInboxes: false, inboxes: ['me@example.org'], otherInboxes: 0,
    dailyLimit: 25, usedToday: 2, verifiedOnly: true, state: 'on' });
  const change = (action: string, version = rule.version) => changeRule(s.ctx, s.auth, { action, ruleId: rule.id, version });
  assert.equal(await change('pause', 'older'), 'done');
  assert.equal(s.rules[0].enabled, false);
  assert.deepEqual(s.rules[0].no_approval_rule_automations.map((a: any) => a.triage_rule_id), [automationId]);
  assert.equal(await change('resume'), 'changed');
  assert.equal(await change('resume', s.rules[0].updated_at), 'done');
  assert.equal(s.rules[0].enabled, true);
  // A pause after failed sends only clears by switching off and on.
  s.rules[0].paused_at = 'now';
  assert.equal((await allowRules(s.ctx)).rules[0].state, 'paused');
  assert.equal(await change('resume', s.rules[0].updated_at), 'done');
  assert.equal(s.rules[0].paused_at, null);
  assert.equal(await change('remove'), 'done');
  assert.equal(await change('remove'), 'gone');
  assert.equal(await change('pause'), 'gone');
});

test('a rule whose automations are gone can be removed but not resumed', async () => {
  const { s, offer } = await offered();
  await s.create(offer.version);
  s.rules[0].enabled = false;
  s.rules[0].no_approval_rule_automations[0].triage_rules.deleted_at = 'now';
  assert.equal(await changeRule(s.ctx, s.auth, { action: 'resume', ruleId: s.rules[0].id, version: s.rules[0].updated_at }), 'blocked');
  assert.equal(s.rules[0].enabled, false);
});

test('automations a manager cannot see are counted, and names cannot fake a line', async () => {
  const { s, offer } = await offered();
  await s.create(offer.version);
  s.automation.name = 'Invoices\u2028Limits: 1\u202e';
  s.rules[0].no_approval_rule_automations.push({ triage_rule_id: otherId, fingerprint: 'x', triage_rules: { deleted_at: null, action: { type: 'forward' } } });
  s.rules[0].no_approval_rule_automations.push({ triage_rule_id: id(8), fingerprint: 'x', triage_rules: { deleted_at: 'now', action: { type: 'forward' } } });
  const [rule] = (await allowRules(s.ctx)).rules;
  assert.equal(rule.otherAutomations, 1);
  assert.equal(rule.automations[0].name, 'Invoices Limits: 1 ');
});

test('a member reads the list without other people’s mailboxes, and changes nothing', async () => {
  const { s, offer } = await offered();
  await s.create(offer.version);
  s.ctx.role = s.state.role = 'member';
  s.ctx.inboxIds = [];
  const list = await allowRules(s.ctx);
  assert.equal(list.canManage, false);
  assert.deepEqual([list.rules[0].automations, list.rules[0].inboxes, list.rules[0].otherInboxes], [[], [], 1]);
  for (const action of ['pause', 'resume', 'remove'])
    await assert.rejects(changeRule(s.ctx, s.auth, { action, ruleId: s.rules[0].id, version: 'x' }), { status: 403 });
  assert.equal(s.rules.length, 1);
});
