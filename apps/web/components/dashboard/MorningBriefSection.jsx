'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { Link } from '@/i18n/navigation';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import { pricingCompareHref } from '@/lib/billing/upgrade-intent.mjs';
import { useDashboardData } from './data/dashboardData';

/**
 * Settings > Workspace > Morning brief (Pro feature `morning_brief`): a daily
 * summary MCPEmails puts into one of the workspace's inboxes at the chosen
 * local hour. Not an email send.
 *
 * Renders nothing unless the feature is VISIBLE for the workspace
 * (`proFeatures.visible`), so before launch no customer sees it or fetches
 * anything. Visible below Pro: the form shows disabled with an upgrade link,
 * and the route refuses the write anyway. Only owners and admins can save.
 */

const BRIEF_LOCALES = ['en', 'nb', 'fr', 'es', 'de'];
const KNOWN_ERRORS = new Set([
  'unavailable',
  'pro_feature_required',
  'invalid_vip',
  'too_many_vips',
  'inbox_required',
  'invalid_inbox',
  'invalid_timezone',
]);

export function morningBriefAvailable(proFeatures) {
  return proFeatures?.visible === true;
}

/** The browser's IANA zone, or UTC. */
export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function timeZoneOptions(current) {
  let zones = [];
  try {
    zones = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  } catch {
    zones = [];
  }
  const all = new Set(['UTC', ...zones]);
  if (current) all.add(current);
  return [...all].sort();
}

export function MorningBriefSection({ workspace, inboxes = [], proFeatures = null, userRole = null }) {
  if (!morningBriefAvailable(proFeatures) || !workspace?.id) return null;
  return <MorningBriefForm workspace={workspace} inboxes={inboxes} allowed={proFeatures?.allowed === true} userRole={userRole} />;
}

// What the form shows before the first copy arrives: every field in place,
// empty, disabled and shimmering, so nothing moves when the answer lands.
const PENDING_FORM = { enabled: false, hour: '', timezone: '', inbox_id: '', vipText: '' };

function formFromBody(body) {
  const s = body.settings ?? { ...body.defaults, timezone: browserTimeZone() };
  return {
    enabled: s.enabled === true,
    hour: Number.isInteger(s.hour) ? s.hour : 7,
    timezone: s.timezone || browserTimeZone(),
    inbox_id: s.inbox_id ?? '',
    vipText: (s.vip_senders ?? []).join('\n'),
  };
}

function MorningBriefForm({ workspace, inboxes, allowed, userRole }) {
  const t = useTranslations('dashboard');
  const { locale } = useAppLocale();
  const endpoint = `/api/workspaces/${encodeURIComponent(workspace.id)}/morning-brief`;
  // Through the dashboard cache ('settled': only owners and admins here change
  // it), so a return visit shows the saved settings at once.
  const brief = useDashboardData(endpoint, { tier: 'settled' });
  const loaded = brief.data ?? null;
  const loadError = brief.error
    ? (KNOWN_ERRORS.has(brief.error?.body?.error) ? brief.error.body.error : 'load')
    : null;
  // What the user changed. null until the first edit: the form then follows
  // the saved settings, so a background refresh never overwrites an edit.
  const [edited, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);

  const targets = inboxes.filter(i => i.status !== 'pending');

  const form = edited ?? (loaded ? formFromBody(loaded) : null);
  // Before the first copy: the same fields, empty and disabled.
  const pending = form === null;
  const shown = form ?? PENDING_FORM;
  // The read-only note: from the answer once it is here; before that from the
  // role (the route's can_manage is owner or admin), so it never pops in
  // above the form. Without a role prop it waits for the answer.
  const roleCanManage = userRole ? (userRole === 'owner' || userRole === 'admin') : null;
  const showRoleNote = allowed && (loaded ? loaded.can_manage === false : roleCanManage === false);
  const sk = (width) => (pending ? <span className="sk input-sk" aria-hidden="true" style={{ width }} /> : null);

  const canEdit = allowed && loaded?.allowed === true && loaded?.can_manage === true;
  const update = patch => { setForm(f => ({ ...(f ?? form), ...patch })); setStatus(null); };

  const save = async () => {
    if (saving || !canEdit || !form) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: form.enabled,
          hour: form.hour,
          timezone: form.timezone,
          locale: BRIEF_LOCALES.includes(locale) ? locale : 'en',
          inbox_id: form.inbox_id || null,
          vip_senders: form.vipText.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus({ kind: 'error', key: KNOWN_ERRORS.has(body.error) ? body.error : 'save', detail: body.detail ?? '', max: body.max_vips ?? 50 });
        return;
      }
      // Write through with the server's answer; the form then follows it.
      await brief.mutate(l => ({
        ...l,
        settings: body.settings ? { ...body.settings } : l?.settings,
        status: l?.status ? { ...l.status, paused: false } : l?.status,
      }), { revalidate: false });
      setForm(null);
      setStatus({ kind: 'ok' });
    } catch {
      setStatus({ kind: 'error', key: 'save' });
    } finally {
      setSaving(false);
    }
  };

  const line = { margin: 0, fontFamily: 'var(--font-sans)', fontSize: 12.5, lineHeight: 1.55, color: 'var(--fg-2)' };
  const label = { display: 'flex', flexDirection: 'column', gap: 4, fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-1)' };
  const lastSent = loaded?.status?.last_sent_at
    ? new Date(loaded.status.last_sent_at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
    : null;

  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }} data-morning-brief>
      <div className="card-h">
        <div>
          <div className="title">{t('settings.morningBrief.title')}</div>
          <div className="sub">{t('settings.morningBrief.sub')}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} aria-busy={(pending && !loadError) || undefined}>
        {!allowed && (
          <p style={line} data-pro-upsell>
            {t('settings.morningBrief.proOnly')}{' '}
            <Link href={pricingCompareHref('solo', false)}>{t('settings.morningBrief.upgrade')}</Link>
          </p>
        )}
        {showRoleNote && (
          <p style={line} role="note">{t('settings.morningBrief.roleNote')}</p>
        )}

        {loadError ? (
          <div role="alert" style={{ ...line, color: 'var(--red-500)' }}>{t(`settings.morningBrief.errors.${loadError}`)}</div>
        ) : (
          <>
            <label htmlFor={pending ? undefined : 'morning-brief-enabled'} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 13, color: canEdit ? 'var(--fg-1)' : 'var(--fg-3)' }}>
              {pending ? (
                <span className="sk" aria-hidden="true" style={{ width: 13, height: 13, margin: '3px 3px 3px 4px' }} />
              ) : (
                <input
                  id="morning-brief-enabled"
                  type="checkbox"
                  checked={form.enabled}
                  disabled={!canEdit || saving}
                  onChange={e => update({ enabled: e.target.checked })}
                  style={{ accentColor: 'var(--brand)' }}
                />
              )}
              {t('settings.morningBrief.enable')}
            </label>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label style={label}>
                {t('settings.morningBrief.hour')}
                <span className="input-sk-wrap">
                  <select className="input" value={shown.hour} disabled={pending || !canEdit || saving} onChange={e => update({ hour: Number(e.target.value) })} data-field={pending ? undefined : 'hour'}>
                    {/* Pending: a blank choice first, over the same options so the box keeps its width. */}
                    {pending ? <option value="" /> : null}
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                    ))}
                  </select>
                  {sk(40)}
                </span>
              </label>
              <label style={label}>
                {t('settings.morningBrief.timezone')}
                <span className="input-sk-wrap">
                  <select className="input" value={shown.timezone} disabled={pending || !canEdit || saving} onChange={e => update({ timezone: e.target.value })} data-field={pending ? undefined : 'timezone'}>
                    {pending ? <option value="" /> : null}
                    {timeZoneOptions(form?.timezone).map(z => <option key={z} value={z}>{z}</option>)}
                  </select>
                  {sk(96)}
                </span>
              </label>
            </div>

            <label style={label}>
              {t('settings.morningBrief.inbox')}
              <span className="input-sk-wrap">
                <select className="input" value={shown.inbox_id} disabled={pending || !canEdit || saving} onChange={e => update({ inbox_id: e.target.value })} data-field={pending ? undefined : 'inbox'}>
                  <option value="">{pending ? '' : t('settings.morningBrief.inboxPlaceholder')}</option>
                  {targets.map(i => <option key={i.id} value={i.id}>{i.address || i.label}</option>)}
                </select>
                {sk('40%')}
              </span>
            </label>

            <label style={label}>
              {t('settings.morningBrief.vip')}
              <textarea
                className="input"
                rows={3}
                value={shown.vipText}
                placeholder={pending ? '' : t('settings.morningBrief.vipPlaceholder')}
                disabled={pending || !canEdit || saving}
                onChange={e => update({ vipText: e.target.value })}
                data-field={pending ? undefined : 'vip'}
              />
            </label>
            <p style={line}>{t('settings.morningBrief.help')}</p>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Btn variant="secondary" size="sm" disabled={pending || !canEdit} busy={saving} onClick={save}>
                {t('settings.morningBrief.save')}
              </Btn>
              {loaded?.status?.paused ? (
                <span style={{ ...line, color: 'var(--red-500)' }} data-brief-state>{t('settings.morningBrief.paused')}</span>
              ) : lastSent ? (
                <span style={line} data-brief-state>{t('settings.morningBrief.lastSent', { when: lastSent })}</span>
              ) : null}
            </div>

            {status && (
              <div role={status.kind === 'error' ? 'alert' : 'status'} style={{ ...line, color: status.kind === 'error' ? 'var(--red-500)' : 'var(--fg-2)' }}>
                {status.kind === 'error'
                  ? t(`settings.morningBrief.errors.${status.key}`, { detail: status.detail ?? '', max: status.max ?? 50 })
                  : t('settings.morningBrief.saved')}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
