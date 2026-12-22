'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { useToast } from './Toast';
import { createClient } from '@/lib/supabase/client';
import { switchAccount } from '@/lib/auth/switch-account';

/**
 * Settings > Sign-in methods (Linear MCPE-16).
 *
 * People made a second account by signing in a different way (email and
 * password first, "Continue with Google" with another address later). Here
 * they attach Google and GitHub to THIS account, so every way they sign in
 * lands in the same place, and see which methods they already have.
 *
 * Supabase manual identity linking: linkIdentity sends the browser to the
 * provider and back through /auth/callback, which returns here with
 * ?linked=<provider>, or ?link_error=elsewhere when that Google or GitHub
 * login already belongs to another MCPEmails account (then the way out is to
 * sign in there). Needs `security_manual_linking_enabled` in the project's
 * auth config; without it linkIdentity fails and the card says linking is not
 * available. An email sign-in link always works for the account address, so it
 * is listed, not linked.
 */

/** Providers offered for linking, in display order. */
export const LINKABLE_PROVIDERS = ['google', 'github'];

const PROVIDER_LABEL_KEYS = {
  google: 'settings.signIn.google',
  github: 'settings.signIn.github',
  azure: 'settings.signIn.microsoft',
  email: 'settings.signIn.emailPassword',
};

/**
 * What the card lists, from Supabase identities. Pure, for the test.
 * @param {Array<{ provider: string, identity_data?: { email?: string } }>} identities
 */
export function signInMethodRows(identities) {
  const list = Array.isArray(identities) ? identities : [];
  const linked = list
    .filter((i) => i && typeof i.provider === 'string' && i.provider !== 'email')
    .map((i) => ({ provider: i.provider, email: typeof i.identity_data?.email === 'string' ? i.identity_data.email : null, identity: i }));
  const linkedProviders = new Set(linked.map((r) => r.provider));
  const linkable = LINKABLE_PROVIDERS.filter((p) => !linkedProviders.has(p));
  // Unlinking needs another identity left to sign in with (Supabase refuses
  // otherwise); a password on an account without an `email` identity still
  // counts for the person, but not for Supabase, so the rule is Supabase's.
  const canUnlink = list.length >= 2;
  return { linked, linkable, canUnlink };
}

/** The status line for ?linked= / ?link_error= on return from a provider. */
export function linkReturnStatus(search) {
  let params;
  try { params = new URLSearchParams(search ?? ''); } catch { return null; }
  const linked = params.get('linked');
  if (linked && LINKABLE_PROVIDERS.includes(linked)) return { kind: 'linked', provider: linked };
  const err = params.get('link_error');
  if (err === 'elsewhere') return { kind: 'elsewhere' };
  if (err) return { kind: 'failed' };
  return null;
}

function providerLabel(t, provider) {
  const key = PROVIDER_LABEL_KEYS[provider];
  return key ? t(key) : provider;
}

export function SignInMethodsSection({ email, hasPassword }) {
  const t = useTranslations('dashboard');
  const { toast } = useToast();
  const [identities, setIdentities] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(null);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus(linkReturnStatus(window.location.search));
    // Said once: drop ?linked / ?link_error from the address, so a reload or a
    // bookmark does not bring the line back.
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('linked') || url.searchParams.has('link_error')) {
        url.searchParams.delete('linked');
        url.searchParams.delete('link_error');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    } catch { /* keep the address as it is */ }
    // Never let this card break Settings: a client without the call (a test
    // stub, an old SDK) reads as "could not load".
    let pending;
    try {
      pending = Promise.resolve(createClient().auth.getUserIdentities());
    } catch (error) {
      pending = Promise.reject(error);
    }
    pending
      .then(({ data, error }) => {
        if (!live) return;
        if (error) { setLoadFailed(true); return; }
        setIdentities(data?.identities ?? []);
      })
      .catch(() => { if (live) setLoadFailed(true); });
    return () => { live = false; };
  }, []);

  const link = async (provider) => {
    setBusy(provider);
    const next = `/dashboard/settings?linked=${provider}`;
    const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error } = await createClient().auth.linkIdentity({ provider, options: { redirectTo } });
    if (error) {
      setBusy(null);
      const disabled = /manual linking/i.test(error.message ?? '');
      toast({ message: disabled ? t('settings.signIn.linkUnavailable') : t('settings.signIn.linkFailed'), variant: 'error' });
    }
    // On success the browser is already on its way to the provider.
  };

  const unlink = async (row) => {
    setBusy(row.provider);
    const { error } = await createClient().auth.unlinkIdentity(row.identity);
    setBusy(null);
    if (error) {
      toast({ message: t('settings.signIn.unlinkFailed'), variant: 'error' });
      return;
    }
    setIdentities((xs) => (xs ?? []).filter((i) => i !== row.identity));
    toast({ message: t('settings.signIn.unlinked', { provider: providerLabel(t, row.provider) }), variant: 'success' });
  };

  const rows = identities ? signInMethodRows(identities) : null;
  const lineStyle = { display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)', minHeight: 32 };
  // A result line (linked, already elsewhere, failed): an inset box, set off
  // from the rows below it.
  const noticeStyle = {
    display: 'flex', alignItems: 'center', gap: '8px 12px', flexWrap: 'wrap',
    padding: '10px 12px', marginBottom: 4, border: '1px solid', borderRadius: 8,
    fontFamily: 'var(--font-sans)', fontSize: 13, lineHeight: 1.5,
  };

  return (
    <div className="card" id="sign-in-methods" data-testid="sign-in-methods" style={{ maxWidth: 640, marginTop: 14, scrollMarginTop: 28 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.signIn.title')}</div>
          <div className="sub">{t('settings.signIn.sub')}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {status?.kind === 'linked' && (
          <div role="status" style={{ ...noticeStyle, background: 'var(--mint-50, #ecfdf5)', borderColor: 'var(--mint-200, #a7f3d0)', color: 'var(--mint-700, #15803d)' }}>
            {t('settings.signIn.linkedNow', { provider: providerLabel(t, status.provider) })}
          </div>
        )}
        {status?.kind === 'elsewhere' && (
          <div role="alert" data-testid="link-elsewhere" style={{ ...noticeStyle, background: 'var(--amber-50)', borderColor: 'var(--amber-200)', color: 'var(--amber-800)' }}>
            <span style={{ flex: '1 1 240px', minWidth: 0 }}>{t('settings.signIn.linkElsewhere')}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => { switchAccount('/dashboard'); }}>
              {t('settings.signIn.signInThere')}
            </button>
          </div>
        )}
        {status?.kind === 'failed' && (
          <div role="alert" style={{ ...noticeStyle, background: 'var(--red-50)', borderColor: 'var(--red-200, var(--red-500))', color: 'var(--red-700)' }}>{t('settings.signIn.linkFailed')}</div>
        )}

        {/* Always there: the account address takes a sign-in link. */}
        <div style={lineStyle}>
          <span style={{ flex: 1 }}>{t('settings.signIn.emailLink', { email })}</span>
        </div>
        <div style={lineStyle}>
          <span style={{ flex: 1 }}>
            {hasPassword === false ? t('settings.signIn.passwordNotSet') : t('settings.signIn.passwordSet')}
          </span>
        </div>

        {!rows && !loadFailed && <div style={lineStyle}>{t('settings.signIn.loading')}</div>}
        {loadFailed && <div style={{ ...lineStyle, color: 'var(--red-700)' }}>{t('settings.signIn.loadFailed')}</div>}
        {rows && rows.linked.map((row) => (
          <div key={`${row.provider}:${row.email ?? ''}`} style={lineStyle}>
            <span style={{ flex: 1 }}>
              {row.email
                ? t('settings.signIn.linkedAs', { provider: providerLabel(t, row.provider), email: row.email })
                : providerLabel(t, row.provider)}
            </span>
            {rows.canUnlink && (
              <Btn variant="ghost" size="sm" disabled={busy !== null} onClick={() => unlink(row)}>
                {t('settings.signIn.unlink')}
              </Btn>
            )}
          </div>
        ))}
        {rows && hasPassword !== false && rows.linked.length === 0 && rows.linkable.length > 0 && (
          <p data-testid="link-resets" style={{ margin: '4px 0', fontFamily: 'var(--font-sans)', fontSize: 12, lineHeight: 1.5, color: 'var(--fg-3)' }}>
            {t('settings.signIn.linkResets')}
          </p>
        )}
        {rows && rows.linkable.map((provider) => (
          <div key={provider} style={lineStyle}>
            <span style={{ flex: 1 }}>{providerLabel(t, provider)}</span>
            <Btn variant="secondary" size="sm" disabled={busy !== null} onClick={() => link(provider)}>
              {busy === provider ? t('settings.signIn.linking') : t('settings.signIn.link', { provider: providerLabel(t, provider) })}
            </Btn>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * "Set a password" for an account that has none (a Google or GitHub signup).
 * The change-password form asks for a current password these accounts never
 * had; PATCH /api/user/password accepts a missing one only when the database
 * says the account has no password (public.my_has_password()).
 */
export function SetPasswordSection() {
  const t = useTranslations('dashboard');
  const router = useRouter();
  const { toast } = useToast();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [inlineError, setInlineError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setInlineError(null);
    if (!newPassword) { setInlineError(t('settings.password.errNewRequired')); return; }
    if (newPassword.length < 8) { setInlineError(t('settings.password.errTooShort')); return; }
    if (newPassword !== confirmPassword) { setInlineError(t('settings.password.errMismatch')); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/user/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      if (!res.ok) {
        toast({ message: t('settings.password.errUpdateFailed'), variant: 'error' });
        return;
      }
      const body = await res.json().catch(() => ({}));
      setNewPassword('');
      setConfirmPassword('');
      if (body?.emailSent) {
        toast({ message: t('settings.signIn.setPasswordEmailSent'), variant: 'success' });
        return;
      }
      toast({ message: t('settings.signIn.passwordSaved'), variant: 'success' });
      router.refresh();
    } catch {
      toast({ message: t('settings.password.networkError'), variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const labelStyle = { display: 'block', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 500, color: 'var(--fg-2)', marginBottom: 6 };

  return (
    <div className="card" data-testid="set-password" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.signIn.setPasswordTitle')}</div>
          <div className="sub">{t('settings.signIn.setPasswordSub')}</div>
        </div>
      </div>
      <form onSubmit={submit}>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="field">
            <label htmlFor="pwd-set-new" style={labelStyle}>{t('settings.password.new')}</label>
            <input id="pwd-set-new" className="input" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} disabled={saving} autoComplete="new-password" style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
          <div className="field">
            <label htmlFor="pwd-set-confirm" style={labelStyle}>{t('settings.password.confirm')}</label>
            <input id="pwd-set-confirm" className="input" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} disabled={saving} autoComplete="new-password" style={{ width: '100%', boxSizing: 'border-box' }} />
          </div>
          {inlineError && (
            <div role="alert" style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--red-700)' }}>{inlineError}</div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Btn variant="primary" type="submit" disabled={saving}>
              {saving ? t('settings.password.updating') : t('settings.signIn.setPasswordBtn')}
            </Btn>
          </div>
        </div>
      </form>
    </div>
  );
}
