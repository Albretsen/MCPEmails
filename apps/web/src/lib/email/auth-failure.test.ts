import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyAuthFailure, explainAuthFailure, isProviderRefusal } from './auth-failure.ts';
import { sanitizeAuthDiagnostic } from './connection-config.ts';
import {
  appPasswordPolicyFor,
  checkAppPasswordShape,
} from '@/lib/email-providers/app-password.ts';

test('Naver webmail hint requires setup without asserting IMAP is disabled', () => {
  const detail = 'NO [AUTH] Authentication failed. (Please check IMAP/SMTP settings in the webmail)';
  const explain = (host: string, text = detail) => explainAuthFailure({ host, detail: text, secret: 'example' });
  assert.equal(explain('imap.naver.com').fields.auth_reason, 'app_password_required');
  assert.equal(explain('imap.naver.com.example').reason, 'password_rejected');
  assert.equal(explain('imap.naver.com', 'NO IMAP is disabled for this user').reason, 'imap_disabled');
});

/** The route's own call shape, so the tests exercise what production runs. */
function classify(secret: string, provider: string | null, detail: string | null, usernameProvided = false) {
  const policy = appPasswordPolicyFor(provider);
  return classifyAuthFailure({
    detail,
    policy,
    shape: checkAppPasswordShape(policy, secret),
    usernameProvided,
  });
}

test('a mailbox with IMAP switched off outranks every credential explanation', () => {
  // No password can fix this, so pointing at the password field would send the
  // user round the loop that produced the 24-attempt worst case.
  assert.equal(classify('abcdefghijklmnop', 'zoho', 'NO [ALERT] Please enable IMAP access in your account'), 'imap_disabled');
  assert.equal(classify('Sommer2024!', 'zoho', 'NO IMAP is disabled for this user'), 'imap_disabled');
  // NOT imap_disabled: `[LOGINDISABLED]` is about plaintext auth on this
  // connection, not about a mailbox with IMAP turned off, and telling the user
  // to go and enable a setting that is already on is a wasted attempt.
  assert.equal(classify('Sommer2024!', null, 'NO [LOGINDISABLED] Plaintext authentication disallowed'), 'password_rejected');
});

test('a server that names the credential it wants is believed', () => {
  assert.equal(
    classify('Sommer2024!', null, 'NO [ALERT] Application-specific password required'),
    'app_password_required'
  );
  assert.equal(classify('Sommer2024!', null, 'NO Please use an app password'), 'app_password_required');
});

test('providers that name an app password in their own words are believed', () => {
  // Real answers, probed 2026-12-26 with made-up accounts or seen in our logs.
  assert.equal(classify('Sommer2024!', null, '535 5.7.0 NEOBHODIM parol prilozheniya / Application password is REQUIRED'), 'app_password_required');
  assert.equal(classify('Sommer2024!', null, 'NO Requesting two-factor verification, please visit https://ucet.seznam.cz/protocol-password'), 'app_password_required');
  assert.equal(classify('Sommer2024!', null, 'NO LOGIN Login error ERR.LOGIN.REQCODE'), 'app_password_required');
});

test("Yandex's one answer to every refused login is not a mailbox with IMAP off", () => {
  const detail = 'NO [AUTHENTICATIONFAILED] LOGIN invalid credentials or IMAP is disabled sc=abc';
  assert.notEqual(classify('Sommer2024!', 'yandex', detail), 'imap_disabled');
  assert.equal(classify('Sommer2024!', null, detail), 'password_rejected');
  // A server that says only that IMAP is off still means it.
  assert.equal(classify('Sommer2024!', null, 'NO IMAP is disabled'), 'imap_disabled');
});

test('an unrecognised login name is a separate case from a wrong password', () => {
  // Several hosts issue a mail login that is not the address. The fix is a
  // different field, so it must not be reported as a password problem.
  assert.equal(classify('abcdefghijklmnop', null, 'NO Unknown user'), 'login_username_required');
  assert.equal(classify('abcdefghijklmnop', null, 'NO [AUTHENTICATIONFAILED] no such user'), 'login_username_required');
});

test('a login name the user already supplied is not evidence of a missing one', () => {
  // They gave us a login and it was refused; telling them to find a login name
  // is telling them to redo what just failed.
  assert.equal(classify('abcdefghijklmnop', null, 'NO Unknown user', true), 'password_rejected');
});

test('Yahoo’s standard rejection is not read as a login problem', () => {
  // "Incorrect username or password" names both halves precisely because the
  // server will not say which. Reading it as a login problem would send users
  // to change a field that was right.
  const policy = appPasswordPolicyFor('yahoo');
  assert.equal(
    classifyAuthFailure({
      detail: 'NO (#MBR1212) Incorrect username or password.',
      policy,
      shape: checkAppPasswordShape(policy, 'qwertyuiopasdfgh'),
    }),
    'app_password_required'
  );
});

test('a submitted account password is named as one', () => {
  // The strongest signal available, because it is about what the user actually
  // typed rather than about the provider in general.
  assert.equal(classify('Sommer2024!', 'icloud', 'NO [AUTHENTICATIONFAILED] Authentication failed'), 'account_password_used');
  assert.equal(classify('MyYahooPw2024', 'yahoo', 'NO (#MBR1212) Incorrect username or password.'), 'account_password_used');
});

test('a half-pasted token is named as a length problem, not as an account password', () => {
  // The two shape problems are different mistakes with different fixes: one
  // person has to paste the rest of the token they already hold, the other has
  // to go and generate one. They used to collapse into `account_password_used`
  // here, which is how one truncated string got two contradictory diagnoses on
  // two consecutive clicks: the browser's own rule (ConnectModal's
  // `shapeWarnedFor`) speaks once and says "not a complete app password", then
  // the second Connect reached this classifier and came back saying it looked
  // like a normal password.
  assert.equal(classify('qwertyuiop', 'yahoo', 'NO Invalid credentials'), 'app_password_length');
  // Right alphabet, too MANY characters: a doubled paste is the same problem.
  assert.equal(classify('abcdefghijklmnopqrstuvwxyz', 'icloud', 'NO [AUTHENTICATIONFAILED] Authentication failed'), 'app_password_length');
  // Apple displays its token hyphenated, so the separators must not be counted
  // as the thing that made it the wrong length.
  assert.equal(classify('abcd-efgh-ijkl-mnop', 'icloud', 'NO [AUTHENTICATIONFAILED] Authentication failed'), 'app_password_required');
  // And the distinction survives the route-level wrapper, which is what the
  // dashboard actually reads: it maps the reason to its own headline, and
  // `app_password_length` has a different one from `account_password_used`.
  const { reason, fields } = explainAuthFailure({
    detail: 'NO (#MBR1212) Incorrect username or password.',
    email: 'someone@yahoo.com',
    host: 'imap.mail.yahoo.com',
    secret: 'qwertyuiop',
  });
  assert.equal(reason, 'app_password_length');
  assert.equal(fields.auth_reason, 'app_password_length');
  assert.equal(fields.auth_provider, 'yahoo');
});

test('a length problem still needs a provider that fixes a format', () => {
  // Zoho publishes no format, so nothing is claimed about the string's length
  // and the answer stays the policy-level one.
  assert.equal(classify('qwertyuiop', 'zoho', 'NO Invalid credentials'), 'app_password_required');
  // An unidentified host has no shape rule at all, so an odd-length password is
  // just a password.
  assert.equal(classify('qwertyuiop', null, 'NO Invalid credentials'), 'password_rejected');
});

test('a well-formed token on an app-password provider still says an app password is required', () => {
  // It looks right and was refused: expired, revoked, or generated for another
  // account. The user's normal password is still not the answer, so the
  // message must not send them to try it.
  assert.equal(classify('abcdefghijklmnop', 'icloud', 'NO [AUTHENTICATIONFAILED] Authentication failed'), 'app_password_required');
});

test('an ordinary mailbox falls back to a plain rejection', () => {
  // A host that authenticates with a real account password gets no app-password
  // advice: it would be wrong, and wrong advice is what produced 3.9 attempts.
  assert.equal(classify('Sommer2024!', null, 'NO [AUTHENTICATIONFAILED] Invalid credentials'), 'password_rejected');
  assert.equal(classify('Sommer2024!', null, null), 'password_rejected');
  assert.equal(classify('Sommer2024!', null, ''), 'password_rejected');
});

test('Zoho gets policy-level guidance without a shape claim', () => {
  // No published format, so nothing is asserted about the string; the provider
  // still refuses account passwords, and that is worth saying.
  assert.equal(classify('Sommer2024!', 'zoho', 'NO Invalid credentials'), 'app_password_required');
});

test('the route-level explanation carries the provider the address identifies', () => {
  // The generic-form case that had no guidance at all: a Yahoo mailbox typed
  // into the IMAP/SMTP form, with no service and no branded card clicked.
  const { reason, fields } = explainAuthFailure({
    detail: 'NO (#MBR1212) Incorrect username or password.',
    email: 'someone@yahoo.com',
    host: 'imap.mail.yahoo.com',
    secret: 'MyYahooPw2024',
  });
  assert.equal(reason, 'account_password_used');
  assert.equal(fields.auth_reason, 'account_password_used');
  assert.equal(fields.auth_provider, 'yahoo');
  assert.match(fields.app_password_url, /^https:\/\//);
});

test('an unidentified host is explained without inventing a provider', () => {
  // No label and no link: naming the wrong company, or sending someone to the
  // wrong settings page, is worse than saying only what we know.
  const { reason, fields } = explainAuthFailure({
    detail: 'NO [AUTHENTICATIONFAILED] Invalid credentials',
    email: 'me@some-random-domain.example',
    host: 'imap.some-random-domain.example',
    secret: 'Sommer2024!',
  });
  assert.equal(reason, 'password_rejected');
  assert.equal(fields.auth_provider, undefined);
  assert.equal(fields.app_password_url, undefined);
});

test('real provider rejections survive sanitisation and still classify', () => {
  // End-to-end from the wire: the raw tagged line goes through the sanitizer
  // that guards it (credential, address and SASL token stripped) and only then
  // reaches the classifier, which is exactly the route's path.
  const icloud = appPasswordPolicyFor('icloud');
  const appleDetail = sanitizeAuthDiagnostic('NO', '[AUTHENTICATIONFAILED] Authentication failed', [
    'someone@icloud.com',
    'Sommer2024!',
  ]);
  assert.equal(
    classifyAuthFailure({
      detail: appleDetail,
      policy: icloud,
      shape: checkAppPasswordShape(icloud, 'Sommer2024!'),
    }),
    'account_password_used'
  );

  // Gmail's wording, which several smaller hosts copy verbatim.
  assert.equal(
    classifyAuthFailure({
      detail: sanitizeAuthDiagnostic('NO', '[ALERT] Application-specific password required.', []),
      policy: null,
    }),
    'app_password_required'
  );

  // Zoho's IMAP-off case, the one that no credential can fix.
  assert.equal(
    classifyAuthFailure({
      detail: sanitizeAuthDiagnostic('NO', 'IMAP access is disabled for this account', []),
      policy: appPasswordPolicyFor('zoho'),
    }),
    'imap_disabled'
  );

  // And the sanitizer must not have left the credential behind for us to leak.
  assert.ok(!appleDetail.includes('Sommer2024!'));
  assert.ok(!appleDetail.includes('someone@icloud.com'));
});

test("Orange's own refusal is not read as a rejected password", () => {
  // What every Orange login from this app has been answered with. Dovecot sends
  // [ALERT] only when the auth backend attached a reason of its own.
  const refusal = 'NO [ALERT] Authentication failed.';
  assert.equal(isProviderRefusal({ host: 'imap.orange.fr', detail: refusal }), true);
  const explained = explainAuthFailure({
    detail: refusal,
    email: 'nom@orange.fr',
    host: 'imap.orange.fr',
    secret: 'abcde-fghij-klmno-pqrst',
  });
  assert.equal(explained.reason, 'provider_refused_signin');
  assert.deepEqual(explained.fields, { auth_reason: 'provider_refused_signin' });
});

test('the refusal is matched exactly, on the one host it was measured on', () => {
  // The same server's answer to a wrong password, or to an unknown address.
  assert.equal(isProviderRefusal({ host: 'imap.orange.fr', detail: 'NO [AUTHENTICATIONFAILED] Authentication failed.' }), false);
  // [ALERT] alone means nothing: other providers put credential errors behind it.
  assert.equal(isProviderRefusal({ host: 'imap.gmail.com', detail: 'NO [ALERT] Authentication failed.' }), false);
  assert.equal(isProviderRefusal({ host: 'imap.orange.fr', detail: 'NO [ALERT] Invalid credentials (Failure)' }), false);
  // A lookalike name is not the host.
  assert.equal(isProviderRefusal({ host: 'imap.notorange.fr', detail: 'NO [ALERT] Authentication failed.' }), false);
  assert.equal(isProviderRefusal({ host: null, detail: null }), false);
  assert.equal(
    explainAuthFailure({ detail: 'NO [AUTHENTICATIONFAILED] Authentication failed.', email: 'nom@orange.fr', host: 'imap.orange.fr', secret: 'x' }).reason,
    'password_rejected'
  );
});
