'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';

/**
 * Settings > Workspace > Company mailboxes: workspace AI instructions
 * (MCPE-13) and the company signature (MCPE-15), through
 * GET/PUT /api/workspaces/[id]/mail-settings.
 *
 * Owners and admins on Business only. Both apply to company-wide mailboxes
 * for every member: the instructions to every AI, the signature to every send
 * from a mailbox that has no signature of its own, with {name} {title}
 * {phone} {email} filled in for the sender. One Save, one result line.
 */
export function companyMailVisible({ userRole, plan }) {
  return (userRole === 'owner' || userRole === 'admin') && plan === 'pro';
}

// Passed as values so the literal braces reach the page (ICU would read them as arguments).
const PLACEHOLDERS = { name: '{name}', title: '{title}', phone: '{phone}', email: '{email}' };

/**
 * Rows for a textarea: enough for every line of `value` plus one to type on,
 * never fewer than `min`, never more than `max` (it scrolls past that).
 * Long lines that wrap are not counted; the field still scrolls for those.
 */
export function textareaRows(value, { min, max }) {
  const lines = typeof value === 'string' && value !== '' ? value.split('\n').length + 1 : 0;
  return Math.min(max, Math.max(min, lines));
}

const KNOWN_ERRORS = new Set(['too_long', 'signature_too_long', 'unavailable', 'business_required']);

export function CompanyMailSection({ workspace, userRole }) {
  const t = useTranslations('dashboard');
  const visible = Boolean(workspace?.id) && companyMailVisible({ userRole, plan: workspace?.plan });
  const [loaded, setLoaded] = useState(null);
  const [instructions, setInstructions] = useState('');
  const [signature, setSignature] = useState('');
  const [status, setStatus] = useState(null); // null | 'saving' | 'saved' | { error }
  const endpoint = workspace?.id ? `/api/workspaces/${workspace.id}/mail-settings` : null;

  useEffect(() => {
    if (!visible || !endpoint) return undefined;
    let live = true;
    fetch(endpoint)
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(KNOWN_ERRORS.has(body.error) ? body.error : 'load');
        return body;
      })
      .then((body) => {
        if (!live) return;
        setLoaded(body);
        setInstructions(body.instructions ?? '');
        setSignature(body.signature ?? '');
      })
      .catch((err) => { if (live) setStatus({ error: KNOWN_ERRORS.has(err.message) ? err.message : 'load' }); });
    return () => { live = false; };
  }, [visible, endpoint]);

  if (!visible) return null;

  const max = loaded?.max_chars ?? 2000;
  const tooLong = instructions.trim().length > max;
  const unchanged = loaded !== null
    && instructions.trim() === (loaded.instructions ?? '')
    && signature.trim() === (loaded.signature ?? '');

  async function save() {
    setStatus('saving');
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions, signature }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus({ error: KNOWN_ERRORS.has(body.error) ? body.error : 'save' });
        return;
      }
      setLoaded((current) => ({ ...current, instructions: body.instructions, signature: body.signature }));
      setInstructions(body.instructions ?? '');
      setSignature(body.signature ?? '');
      setStatus('saved');
    } catch {
      setStatus({ error: 'save' });
    }
  }

  const label = { font: '600 13px var(--font-sans)', color: 'var(--fg-1)' };
  const help = { font: '12.5px/1.55 var(--font-sans)', color: 'var(--fg-2)' };
  const busy = loaded === null || status === 'saving';

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }} data-company-mail>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.companyMail.title')}</div>
          <div className="sub">{t('settings.companyMail.sub')}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label htmlFor="company-mail-instructions" style={label}>{t('settings.companyMail.instructionsLabel')}</label>
        <div style={help}>{t('settings.companyMail.instructionsHelp')}</div>
        <textarea
          id="company-mail-instructions"
          className="input company-mail-text"
          rows={textareaRows(instructions, { min: 4, max: 12 })}
          value={instructions}
          placeholder={loaded === null ? t('settings.companyMail.loading') : t('settings.companyMail.instructionsPlaceholder')}
          disabled={busy}
          aria-invalid={tooLong || undefined}
          onChange={(e) => { setInstructions(e.target.value); setStatus(null); }}
        />
        <span style={{ ...help, color: tooLong ? 'var(--red-500)' : 'var(--fg-3)' }}>
          {t('settings.companyMail.count', { count: instructions.trim().length, max })}
        </span>

        <label htmlFor="company-mail-signature" style={{ ...label, marginTop: 8 }}>{t('settings.companyMail.signatureLabel')}</label>
        <div style={help}>{t('settings.companyMail.signatureHelp', PLACEHOLDERS)}</div>
        <textarea
          id="company-mail-signature"
          className="input company-mail-text"
          rows={textareaRows(signature, { min: 6, max: 14 })}
          value={signature}
          placeholder={loaded === null ? t('settings.companyMail.loading') : t('settings.companyMail.signaturePlaceholder', PLACEHOLDERS)}
          disabled={busy}
          spellCheck={false}
          onChange={(e) => { setSignature(e.target.value); setStatus(null); }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
          <Btn variant="primary" size="sm" onClick={save} disabled={busy || tooLong || unchanged}>
            {status === 'saving' ? t('settings.companyMail.saving') : t('settings.companyMail.save')}
          </Btn>
          {status === 'saved' && <span role="status" style={help}>{t('settings.companyMail.saved')}</span>}
          {status && status.error && (
            <span role="alert" style={{ ...help, color: 'var(--red-700)' }}>
              {t(`settings.companyMail.errors.${status.error}`, { max })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
