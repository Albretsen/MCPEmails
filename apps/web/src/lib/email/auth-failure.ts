import {
  checkAppPasswordShape,
  identifyAppPasswordProvider,
  type AppPasswordPolicy,
  type AppPasswordShapeResult,
} from '@/lib/email-providers/app-password';

/**
 * What a rejected login actually means, so the user can be told which of four
 * different mistakes they made.
 *
 * `AUTH_FAILED` is 72.9% of every inbox-connection failure (304 events across
 * 78 workspaces), and until now every one of them produced the same sentence:
 * the server rejected that password. That sentence is true and useless. Behind
 * it sit at least four unrelated situations with four different fixes:
 *
 *   - the mailbox has IMAP switched off, so no credential can ever work;
 *   - the provider will not accept an account password from a mail client and
 *     wants a generated app password (which itself requires 2FA to be on);
 *   - the account password was submitted where an app password belongs, which
 *     the credential's own shape gives away;
 *   - a real app password that was only half-copied, which the same shape check
 *     tells apart from the case above by WHICH rule it broke;
 *   - the host issues a login name that is not the email address;
 *   - and, finally, an ordinary wrong password.
 *
 * Telling them apart is what turns 3.9 attempts per affected workspace into
 * one. The classifier is pure and takes everything it needs as an argument so
 * the policy is testable without a mail server, in the same shape as
 * `transport-autodetect.ts`.
 *
 * IMPORTANT: this decides a REASON, never a message, and the server hands the
 * client only the reason. The server's rejection text is sanitized before it
 * ever reaches here (see `sanitizeAuthDiagnostic`) and is still not forwarded:
 * a mail server controls that string, and the enum cannot carry a credential
 * out of the process the way an echoed line can.
 */
export type AuthFailureReason =
  /** The mailbox does not allow IMAP logins at all. */
  | 'imap_disabled'
  /** The provider requires a generated app password; the account one never works. */
  | 'app_password_required'
  /** What was submitted is shaped like an account password, not a generated token. */
  | 'account_password_used'
  /**
   * The right alphabet but the wrong number of characters: a truncated or
   * doubled paste of a real app password.
   *
   * Its own reason rather than a sub-case of `account_password_used`, because
   * the browser already decides exactly this before submitting and calls it
   * `app_password_length`. Collapsing the two here is what let one truncated
   * token produce two contradictory sentences on two consecutive clicks: the
   * client's own rule speaks once (`shapeWarnedFor` in ConnectModal), so the
   * second Connect reached the server and came back saying the value looked
   * like a normal account password, about a string the first click had already
   * named as an incomplete app password.
   */
  | 'app_password_length'
  /**
   * The provider turned the sign-in down with a refusal of its own, which is
   * not how its server answers a wrong password. See `isProviderRefusal`.
   */
  | 'provider_refused_signin'
  /** The server did not recognise the login name (which may not be the address). */
  | 'login_username_required'
  /** Nothing more specific: the credential was simply refused. */
  | 'password_rejected';

/**
 * IMAP/POP access switched off in the account's own settings. Zoho ships with
 * it off by default and is the reason this case is not hypothetical.
 *
 * `[LOGINDISABLED]` is deliberately NOT matched here, tempting as it looks. In
 * RFC 3501 it advertises that the LOGIN command is refused on THIS connection,
 * which in practice means plaintext auth before TLS, not a mailbox with IMAP
 * turned off. Reading it as the latter would tell a user to go and enable a
 * setting that is already on.
 */
const IMAP_DISABLED = /\b(imap|pop)\b[^.]{0,40}\b(disabled|not enabled|not allowed|turned off)\b|\benable\s+(imap|pop)\b/i;

/**
 * Yandex's one answer to every refused login, a made-up address included:
 * "invalid credentials or IMAP is disabled". It names IMAP only as the other
 * possibility, so it is not evidence that IMAP is off.
 */
const EITHER_PASSWORD_OR_IMAP = /\binvalid credentials or IMAP is disabled\b/i;

/**
 * The server naming the credential it wants. Gmail's `[ALERT] Application-
 * specific password required` is the archetype, and several smaller hosts copy
 * the wording. The rest are real refusals that say the same in their own words:
 * Mail.ru "Application password is REQUIRED", Seznam "Requesting two-factor
 * verification, please visit .../protocol-password", and NetEase's company mail
 * "ERR.LOGIN.REQCODE" (its authorization code).
 */
const APP_PASSWORD_NAMED =
  /\bapp(lication)?[-\s]?(specific\s+)?password\b|\btwo-factor verification\b|\bprotocol-password\b|\bERR\.LOGIN\.REQCODE\b/i;

/**
 * The server rejecting the IDENTITY rather than the secret.
 *
 * Deliberately narrow. "Incorrect username or password" — Yahoo's standard
 * rejection — must NOT match: it names both halves precisely because the server
 * will not say which, and reading it as a login problem would send users to
 * change a field that was right.
 */
const UNKNOWN_LOGIN = /\b(unknown user|user unknown|no such user|user not found|user does not exist|invalid mailbox name|authentication identity)\b/i;

/** Hosts whose `[ALERT]` refusal is known not to be their wrong-password answer. */
const PROVIDER_REFUSAL_HOST_SUFFIXES = ['orange.fr'];

/**
 * Exactly Orange's refusal, and nothing looser. `[ALERT]` on its own means
 * nothing: Gmail, Zoho and Titan all put ordinary credential errors behind it.
 */
const PROVIDER_REFUSAL_DETAIL = /^NO \[ALERT\] Authentication failed\.?$/i;

/**
 * True when a rejected login is the provider refusing the sign-in rather than
 * the password.
 *
 * `imap.orange.fr` is Dovecot. Its answer to a wrong password, and to an
 * address that does not exist, is `NO [AUTHENTICATIONFAILED] Authentication
 * failed.`, measured from AWS, from Hetzner and from a residential line.
 * `NO [ALERT] Authentication failed.` is a different code path: Dovecot sends
 * `[ALERT]` only when the auth backend attached a refusal reason of its own
 * (imap-login/client-authenticate.c, CLIENT_AUTH_RESULT_AUTHFAILED_REASON),
 * which is how a policy server or a per-account `nologin` speaks. Every Orange
 * login this app has ever attempted got it, and the customers involved report
 * the same password working from their own mail client.
 *
 * So for this host that exact line is not evidence about the password, and
 * telling the user to check their password sends them round a loop that cannot
 * end. Scoped to the one host it was measured on.
 */
export function isProviderRefusal(input: { host?: string | null; detail?: string | null }): boolean {
  const host = String(input.host ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (!PROVIDER_REFUSAL_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) return false;
  return PROVIDER_REFUSAL_DETAIL.test(String(input.detail ?? '').trim());
}

export interface AuthFailureInput {
  /** Sanitized server rejection text, when the server gave one. */
  detail?: string | null;
  /** The provider serving this mailbox, when one was identified. */
  policy?: AppPasswordPolicy | null;
  /** Result of shape-checking the submitted secret against that provider. */
  shape?: AppPasswordShapeResult | null;
  /**
   * True when the user supplied a login name distinct from their address. When
   * they did, "unknown user" is no longer evidence that a separate login exists
   * — they already gave us one, and it was wrong.
   */
  usernameProvided?: boolean;
  /** Result of `isProviderRefusal` for this host and rejection text. */
  providerRefusal?: boolean;
}

/**
 * Classify one rejected login.
 *
 * Order is the whole design. Evidence the SERVER gave us outranks anything we
 * inferred, because it is about this mailbox rather than about the provider in
 * general; among our own inferences, the shape of the submitted secret outranks
 * the provider's policy, because it names what the user actually did rather
 * than what they might have done.
 */
export function classifyAuthFailure(input: AuthFailureInput): AuthFailureReason {
  const detail = typeof input.detail === 'string' ? input.detail : '';

  // 0. The provider refused the sign-in itself. This is the server speaking
  //    about this login, and it is not about the credential, so no credential
  //    explanation below may claim it.
  if (input.providerRefusal) return 'provider_refused_signin';

  // 1. The server said the door is shut. No credential fixes this, so it has to
  //    outrank every credential explanation.
  if (IMAP_DISABLED.test(detail) && !EITHER_PASSWORD_OR_IMAP.test(detail)) return 'imap_disabled';

  // 2. The server named the credential it wants.
  if (APP_PASSWORD_NAMED.test(detail)) return 'app_password_required';

  // 3. The server rejected the identity, and the user has not already tried a
  //    login name of their own.
  if (UNKNOWN_LOGIN.test(detail) && !input.usernameProvided) return 'login_username_required';

  // 4. We can see what they typed, and it is not one of this provider's tokens.
  //    Only for providers that refuse account passwords outright: elsewhere an
  //    unusual-looking password is just a password.
  //
  //    WHICH rule it broke is carried through rather than flattened. A string
  //    of the right characters and the wrong length is a real app password that
  //    was cut off in the copy, and telling that person they submitted their
  //    normal password is both wrong and unactionable: the fix is to paste the
  //    whole token, not to go and generate a different one. The shape module
  //    already separates the two problems, and the client already has copy for
  //    both, so the only thing missing was carrying the distinction across.
  if (
    input.policy?.requiresAppPassword &&
    input.shape &&
    input.shape.ok === false
  ) {
    return input.shape.problem === 'wrong_length' ? 'app_password_length' : 'account_password_used';
  }

  // 5. The provider refuses account passwords, and the server told us nothing
  //    more specific. Saying so is still far better than "wrong password",
  //    which is advice that cannot work here.
  if (input.policy?.requiresAppPassword) return 'app_password_required';

  return 'password_rejected';
}

/**
 * The whole explanation for one rejected login, in the shape a connect route
 * needs it: a reason to record, and the extra response fields the dashboard
 * turns into a localised sentence and a link to the right generator page.
 *
 * All three connect routes have exactly these inputs and exactly this use, so
 * the identification, the shape check and the classification live together
 * here rather than being copied into each of them.
 *
 * `secret` is used only to measure the credential's shape and is never stored,
 * logged or returned. Nothing derived from the server's own text leaves this
 * function either: the caller gets an enum and the provider's public name.
 */
export function explainAuthFailure(input: {
  /** Sanitized server rejection text, when the server gave one. */
  detail?: string | null;
  /** The branded service the user picked, when they picked one. */
  service?: string | null;
  email?: string | null;
  /** The IMAP or SMTP host the attempt used. */
  host?: string | null;
  secret: string;
  usernameProvided?: boolean;
}): { reason: AuthFailureReason; fields: Record<string, string> } {
  const policy = identifyAppPasswordProvider({
    service: input.service,
    email: input.email,
    host: input.host,
  });
  let reason = classifyAuthFailure({
    detail: input.detail,
    policy,
    shape: checkAppPasswordShape(policy, input.secret),
    usernameProvided: input.usernameProvided,
    providerRefusal: isProviderRefusal({ host: input.host, detail: input.detail }),
  });
  // Naver asks users to check settings even for a bad app password. The
  // app password is mandatory, but the response does not prove IMAP is off.
  if (reason === 'password_rejected' && input.host?.trim().toLowerCase() === 'imap.naver.com'
    && /check IMAP\/SMTP settings in the webmail/i.test(input.detail ?? '')) {
    reason = 'app_password_required';
  }
  const fields: Record<string, string> = { auth_reason: reason };
  // Only when we actually know the provider. A label guessed from the address
  // would put the wrong company's name on the advice, and a link to the wrong
  // company's settings page is worse than no link.
  if (policy) {
    fields.auth_provider = policy.provider;
    fields.auth_provider_label = policy.label;
    fields.app_password_url = policy.helpUrl;
  }
  return { reason, fields };
}
