// Run: npm run test:account-link-reset-email
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const sent: { to: string; subject: string }[] = [];
mock.module('@/lib/email/resend', {
  namedExports: {
    createResend: () => ({ emails: { send: async (m: { to: string; subject: string }) => { sent.push(m); return { error: null }; } } }),
  },
});

const { ACCOUNT_LINK_RESET_COPY, ACCOUNT_LINK_RESET_LOCALES } = await import('./account-link-reset-copy.ts');
const { buildAccountLinkResetEmail, mayHaveLinkReset, sendAccountLinkResetNotice } = await import('./account-link-reset.ts');

test('every locale names the provider, the address and support, and follows the copy rules', () => {
  for (const locale of ACCOUNT_LINK_RESET_LOCALES) {
    const mail = buildAccountLinkResetEmail({ email: 'o@example.test', provider: 'github', locale, support: 's@example.test' });
    for (const part of ['GitHub', 'o@example.test', 's@example.test']) assert.ok(mail.text.includes(part), `${locale}: ${part}`);
    assert.ok(mail.html.includes(`lang="${locale}"`), locale);
    assert.ok(!/[—<>]|MCP Emails/.test(mail.subject + mail.text), locale);
    assert.ok(ACCOUNT_LINK_RESET_COPY[locale].subject.length > 0, locale);
  }
});

test('html escapes the address', () => {
  assert.ok(!buildAccountLinkResetEmail({ email: 'a<b>@x.test', provider: 'google', locale: 'en' }).html.includes('<b>'));
});

test('only an account with more than one sign-in method is looked up', () => {
  assert.equal(mayHaveLinkReset({ app_metadata: { providers: ['email', 'google'] } }), true);
  assert.equal(mayHaveLinkReset({ app_metadata: { providers: ['github', 'google'] } }), true);
  assert.equal(mayHaveLinkReset({ app_metadata: { providers: ['google'] } }), false);
  assert.equal(mayHaveLinkReset({ app_metadata: { providers: ['email'] } }), false);
  assert.equal(mayHaveLinkReset({ app_metadata: {} }), false);
  assert.equal(mayHaveLinkReset(null), false);
});

/** A service client whose reset row can be claimed once. */
function fakeService(rows: { email: string; provider: string }[]) {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      for (const m of ['update', 'eq', 'is', 'not', 'limit']) q[m] = () => q;
      q.select = () => (table === 'account_link_resets' ? Promise.resolve({ data: rows.splice(0), error: null }) : q);
      q.maybeSingle = async () => ({ data: { acquisition_locale: 'de' } });
      return q;
    },
  } as never;
}

test('sends once, in the workspace language, to the reset address', async () => {
  process.env.RESEND_API_KEY = 'test';
  const service = fakeService([{ email: 'o@example.test', provider: 'google' }]);
  await sendAccountLinkResetNotice(service, 'u1');
  await sendAccountLinkResetNotice(service, 'u1');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'o@example.test');
  assert.equal(sent[0].subject, ACCOUNT_LINK_RESET_COPY.de.subject);
});
