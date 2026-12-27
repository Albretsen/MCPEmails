// ---------------------------------------------------------------------------
// The newsletter notices and the dispatch route's secret.
// Run with: npm run test:newsletter-page
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let dispatched = 0;
nodeMock.module('@/lib/newsletters/context', { namedExports: { newsletterDeps: () => ({ appUrl: 'https://mcpemails.com' }) } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({}) } });
nodeMock.module(new URL('../../../../../supabase/functions/mcp-server/newsletters/core.ts', import.meta.url).href, {
  namedExports: { runDispatch: async () => { dispatched += 1; return { notices: 2, checked: 1, failed: 0 }; } },
});

const { composeNotice, deliverNotice } = await import('./notices.ts');
const { SupabaseRequestStore } = await import('../approvals/request-notices-store.ts');
const route = await import('../../../app/api/internal/newsletters/dispatch/route.ts');

const NOTICE = {
  kind: 'asked' as const, checked: true, requestId: 'req-1', workspaceId: 'ws-1', request: 'send' as const, subject: 'A new rye loaf',
  listName: 'Regular customers', people: 1842, platformName: 'Mailchimp', sendAt: '2027-01-08T08:00:00Z',
  decideBy: '2027-01-08T07:50:00Z', timeZone: 'Europe/Oslo', appName: 'Claude', askedBy: 'u-owner', decidedBy: null,
};

/** The real member lookup, so roles, viewers, leavers and opt-outs are the store's own rules. */
function store(webhook: string | null = null) {
  const tables: Record<string, any[]> = {
    workspaces: [{ id: 'ws-1', deleted_at: null }],
    workspace_members: ['owner', 'admin', 'member', 'viewer'].map((role) => ({ workspace_id: 'ws-1', user_id: `u-${role}`, role }))
      .concat({ workspace_id: 'ws-1', user_id: 'u-quiet', role: 'admin' }),
    users: ['owner', 'admin', 'member', 'viewer', 'quiet', 'left'].map((name) => ({
      id: `u-${name}`, email: `${name}@bakery.example`, unsubscribe_token: `t-${name}`, deleted_at: null,
      unsubscribed_categories: name === 'quiet' ? ['approval_notices'] : [],
    })),
  };
  const db = {
    from: (table: string) => {
      const filters: Array<(r: any) => boolean> = [];
      const builder: any = {
        select: () => builder,
        eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder),
        in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), builder),
        is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), builder),
        maybeSingle: async () => ({ data: tables[table].find((r) => filters.every((f) => f(r))) ?? null, error: null }),
        then: (resolve: any) => Promise.resolve({ data: tables[table].filter((r) => filters.every((f) => f(r))), error: null }).then(resolve),
      };
      return builder;
    },
  };
  const real = new SupabaseRequestStore(db);
  return { approvers: real.approvers.bind(real), slackWebhook: async () => webhook };
}

async function deliver(notice: any, options: { webhook?: string; fail?: boolean } = {}) {
  const mails: any[] = [];
  const posts: any[] = [];
  const run = deliverNotice(notice, {
    store: store(options.webhook ?? null),
    send: async (mail) => (mails.push(mail), options.fail ? { ok: false, reason: 'down' } : { ok: true, id: 'x' }),
    slack: async (_url, message) => (posts.push(message), { ok: true }),
    appUrl: 'https://mcpemails.com',
  });
  if (options.fail) await assert.rejects(run);
  else await run;
  return { mails, posts, to: mails.map((m) => m.to.split('@')[0]).sort() };
}

test('owners and admins who did not opt out are asked; nobody else', async () => {
  const { to, mails, posts } = await deliver(NOTICE);
  assert.deepEqual(to, ['admin', 'owner']);
  assert.equal(posts.length, 0);
  const mail = mails[0];
  assert.equal(mail.subject, 'Approve a newsletter: Regular customers, Friday 8 January 2027, 09:00 Oslo time');
  for (const part of ['1,842', 'A new rye loaf', 'Claude', 'https://mcpemails.com/approvals/req-1', 'Friday 8 January 2027, 08:50 Oslo time']) {
    assert.ok(mail.text.includes(part), part);
  }
  assert.ok(!/approvals\/link|approve\?|>Approve</i.test(mail.html), 'no approve button');
  assert.ok(mail.unsubscribe.includes('c=approval_notices'));
});

test('scheduled leaves out whoever approved; the others are told when cancelling ends', async () => {
  const { to, mails } = await deliver({ ...NOTICE, kind: 'scheduled', decidedBy: 'u-owner' });
  assert.deepEqual(to, ['admin']);
  assert.ok(mails[0].text.includes('You can cancel until 08:55'));
  assert.ok(mails[0].subject.startsWith('Scheduled:'));
});

test('expired says nothing was sent', async () => {
  const { mails } = await deliver({ ...NOTICE, kind: 'expired' });
  assert.ok(mails[0].subject.startsWith('Nothing was sent:'));
});

test('a removal is asked about once, without any address', async () => {
  const removal = { ...NOTICE, request: 'unsubscribe' as const, subject: null, people: 1, sendAt: null };
  const { mails } = await deliver(removal);
  assert.ok(mails.length === 2 && !/leaver|@bakery\.example/.test(mails[0].subject + mails[0].text.replace(/token=[^\s]+/, '')));
  for (const kind of ['reminder', 'expired', 'scheduled'] as const) assert.equal((await deliver({ ...removal, kind })).mails.length, 0);
});

test('Slack gets the asked notice only, escaped; a failed send is reported', async () => {
  const webhook = 'https://hooks.slack.com/services/T000/B000/abcdefghij';
  const { posts } = await deliver({ ...NOTICE, subject: '<!channel> sale' }, { webhook });
  assert.equal(posts.length, 1);
  assert.ok(!JSON.stringify(posts[0]).includes('<!channel>'));
  assert.equal((await deliver({ ...NOTICE, kind: 'reminder' }, { webhook })).posts.length, 0);
  await deliver(NOTICE, { fail: true });
});

test('a list name cannot break the subject line', () => {
  const composed = composeNotice({ ...NOTICE, listName: 'A\r\nBcc: x@evil.example' }, 'https://mcpemails.com');
  assert.ok(!/[\r\n]/.test(composed.subject));
});

test('the dispatch route needs the secret and answers counts', async () => {
  const call = (secret?: string) => route.POST(new Request('https://mcpemails.com/api/internal/newsletters/dispatch', {
    method: 'POST', headers: secret ? { 'x-dispatch-secret': secret } : {},
  }));
  delete process.env.DISPATCH_SECRET;
  assert.equal((await call('anything')).status, 403);
  process.env.DISPATCH_SECRET = 'right';
  assert.equal((await call()).status, 403);
  assert.equal((await call('wrong')).status, 403);
  assert.equal(dispatched, 0);
  assert.deepEqual(await (await call('right')).json(), { ok: true, notices: 2, checked: 1, failed: 0 });
});

test('expired without a word from the platform never claims that nothing was sent', async () => {
  const { mails } = await deliver({ ...NOTICE, kind: 'expired', checked: false });
  const mail = mails[0];
  assert.ok(!/nothing was sent/i.test(mail.subject + mail.text + mail.html));
  assert.ok(mail.text.includes('MCPEmails did not schedule it. The draft stays in Mailchimp.'));
  assert.ok(mail.text.includes('Planned for: '));
});

test('not sent and stopped go to whoever approved and whoever asked, in text and HTML', async () => {
  for (const kind of ['not_sent', 'stopped'] as const) {
    const { to, mails, posts } = await deliver(
      { ...NOTICE, kind, askedBy: 'u-member', decidedBy: 'u-admin', subject: '<b>rye</b>' },
      { webhook: 'https://hooks.slack.com/services/T000/B000/abcdefghij' },
    );
    assert.deepEqual(to, ['admin', 'member'], kind);
    assert.equal(posts.length, 0);
    const mail = mails[0];
    assert.ok(mail.text.includes('https://mcpemails.com/approvals/req-1') && mail.html.includes('https://mcpemails.com/approvals/req-1'));
    assert.ok(mail.text.includes('you asked for or approved this newsletter') && !mail.text.includes('owner or admin of this workspace'));
    assert.ok(!mail.html.includes('<b>rye</b>'));
    assert.equal(mail.idempotencyKey.startsWith(`newsletter-${kind}-req-1-`), true);
  }
  const notSent = (await deliver({ ...NOTICE, kind: 'not_sent', decidedBy: 'u-owner' })).mails[0];
  assert.ok(notSent.subject.startsWith('Not sent:'));
  assert.ok(notSent.text.includes('it was not sent') && notSent.text.includes('it is a draft again'));
  const stopped = (await deliver({ ...NOTICE, kind: 'stopped', decidedBy: 'u-owner' })).mails[0];
  assert.ok(stopped.text.includes('some people may already have it. Mailchimp shows who got it.'));
  assert.ok(!/cancelled|not sent/i.test(stopped.subject + stopped.text));
});
