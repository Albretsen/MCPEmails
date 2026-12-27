'use client';
import { useId, useState } from 'react';
import { Btn } from '../../../components/Primitives';
import { disconnect, saveAccount, setAccess, setNewApps } from './actions';
import { appAllowed, lookChange, statusMessage } from './access.mjs';
import { fill } from './copy.mjs';
import Dialog from './Dialog';
import Mark from './Mark';

const zones = (current) => {
  const all = Intl.supportedValuesOf('timeZone');
  return all.includes(current) ? all : [current, ...all];
};

function Switch({ label, checked, disabled, onChange }) {
  return (
    <label className="nl-switch-row">
      <span>{label}</span>
      <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** The top and bottom of a newsletter, roughly as they will look. */
function Preview({ t, look }) {
  const name = look.businessName || t.businessLabel;
  const color = /^#[0-9a-f]{6}$/i.test(look.color) ? look.color : undefined;
  return (
    <figure className="nl-preview" aria-label={t.previewLabel}>
      <div className="nl-preview-head" style={color ? { borderTopColor: color } : undefined}>
        {/* Pictures from elsewhere are not loaded in the dashboard, so a logo is named, not drawn. */}
        {look.logoUrl && <span className="nl-preview-logo">{t.logoShown}</span>}
        <strong style={color ? { color } : undefined}>{name}</strong>
      </div>
      <div className="nl-preview-body">{t.previewBody}</div>
      <figcaption>
        <span>{look.reason || fill(t.reasonDefault, { business: name })}</span>
        <span>{name}{look.postalAddress && `, ${look.postalAddress}`}</span>
        <u>{t.previewUnsubscribe}</u>
      </figcaption>
    </figure>
  );
}

export default function SettingsDialog({ t, workspaceId, account, apps, scheduling, planAllows, focus, onClose, onSaved, onDisconnected, onReconnect, refresh }) {
  const titleId = useId();
  // What was there when the dialog opened: only what the person changes is saved.
  const [before] = useState(() => ({
    canSchedule: account.canSchedule, timeZone: account.timeZone,
    look: { ...account.look, logoUrl: account.look.logoUrl ?? '', color: account.look.color ?? '' },
  }));
  const [canSchedule, setCanSchedule] = useState(before.canSchedule);
  const [timeZone, setTimeZone] = useState(before.timeZone);
  const [look, setLook] = useState(before.look);
  const [open, setOpen] = useState({ look: focus === 'details' && !before.look.businessName, footer: focus === 'details' });
  const [newApps, setNewAppsShown] = useState(account.newApps);
  const [access, setAccessShown] = useState(() => Object.fromEntries(apps.map((a) => [a.id, appAllowed(account, a.id)])));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const platform = account.platform.name;
  const say = (template, more) => fill(template, { platform, account: account.accountName, ...more });
  const locked = planAllows === false;
  const available = scheduling && account.schedulingBlockedBy !== 'platform_plan';
  const field = (key) => (event) => setLook((current) => ({ ...current, [key]: event.target.value }));

  async function run(name, work, onError) {
    if (busy) return null;
    setBusy(name);
    setError('');
    let answer;
    try {
      answer = await work();
    } catch {
      answer = { status: 'errFailed' };
    }
    setBusy('');
    if (answer.status === 'saved' || answer.status === 'msgDisconnected') return answer;
    onError?.();
    setError(answer.field === 'logoUrl' ? t.badLogo : answer.field === 'color' ? t.badColor : statusMessage(t, answer.status, answer.detail) || t.errFailed);
    return null;
  }

  // A switch is saved at once, and springs back if that did not work.
  async function toggleApp(id, on) {
    setAccessShown((current) => ({ ...current, [id]: on }));
    if (await run(id, () => setAccess(workspaceId, account.id, id, on), () => setAccessShown((current) => ({ ...current, [id]: !on })))) refresh();
  }
  async function toggleNewApps(on) {
    setNewAppsShown(on);
    if (await run('newApps', () => setNewApps(workspaceId, account.id, on), () => setNewAppsShown(!on))) refresh();
  }

  async function done() {
    const change = {};
    if (canSchedule !== before.canSchedule) change.canSchedule = canSchedule;
    if (timeZone !== before.timeZone) change.timeZone = timeZone;
    const edited = Object.fromEntries(Object.entries(look).filter(([key, value]) => value !== before.look[key]));
    if (Object.keys(edited).length) {
      const checked = lookChange(edited, before.look);
      if (checked.field) {
        setOpen((current) => ({ ...current, look: true }));
        setError(checked.field === 'color' ? t.badColor : t.badLogo);
        return;
      }
      change.look = edited;
    }
    if (!Object.keys(change).length) return onClose();
    if (await run('save', () => saveAccount(workspaceId, account.id, change))) await onSaved();
  }

  if (confirming) {
    const count = account.scheduledCount;
    return (
      <Dialog key="confirm" labelledBy={titleId} busy={!!busy} onClose={() => setConfirming(false)}>
        <div className="modal-h"><h2 id={titleId}>{say(t.disconnectTitle)}</h2></div>
        <div className="modal-body">
          <p>{say(t.disconnectBody)}</p>
          {count > 0 && <p><strong>{say(count === 1 ? t.disconnectScheduledOne : t.disconnectScheduled, { count })}</strong></p>}
          {error && <p className="nl-error" role="alert">{error}</p>}
        </div>
        <div className="modal-foot">
          <Btn variant="ghost" onClick={() => setConfirming(false)} disabled={!!busy}>{t.keepConnected}</Btn>
          <Btn variant="destructive" busy={busy === 'disconnect'} onClick={async () => {
            if (await run('disconnect', () => disconnect(workspaceId, account.id))) await onDisconnected();
          }}>{t.disconnect}</Btn>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog key="settings" labelledBy={titleId} busy={!!busy} onClose={onClose}>
      <div className="modal-h">
        <div className="nl-dialog-title"><Mark platform={account.platform.key} small /><h2 id={titleId}>{say(t.settingsTitle)}</h2></div>
        <div className="sub"><bdi>{account.accountName}</bdi></div>
      </div>
      <div className="modal-body">
        <div className="field">
          <label htmlFor={titleId + 'mode'}>{t.aiCanLabel}</label>
          <select id={titleId + 'mode'} className="input" value={available && canSchedule ? 'schedule' : 'drafts'} disabled={!available || locked || !!busy}
            onChange={(e) => setCanSchedule(e.target.value === 'schedule')}>
            {available && <option value="schedule">{t.aiCanSchedule}</option>}
            <option value="drafts">{t.aiCanDrafts}</option>
          </select>
          {account.schedulingBlockedBy && <p className="nl-hint">{say(account.schedulingBlockedBy === 'platform_plan' ? t.blockedPlan : t.blockedOff)}</p>}
        </div>
        <div className="field">
          <label htmlFor={titleId + 'zone'}>{t.timeZoneLabel}</label>
          <select id={titleId + 'zone'} className="input" value={timeZone} disabled={locked || !!busy} onChange={(e) => setTimeZone(e.target.value)}>
            {zones(before.timeZone).map((zone) => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
          </select>
          <p className="nl-hint">{t.timeZoneHint}</p>
        </div>

        <fieldset className="nl-apps">
          <legend>{t.appsLabel}</legend>
          <p className="nl-hint">{t.separateAccess}</p>
          {apps.length === 0 && <p className="nl-hint">{t.appsNone}</p>}
          <div>
            {apps.map((app) => <Switch key={app.id} label={<bdi>{app.label}</bdi>} checked={access[app.id] ?? newApps}
              disabled={!!busy || (locked && !access[app.id])} onChange={(on) => toggleApp(app.id, on)} />)}
            <Switch label={t.appsLater} checked={newApps} disabled={!!busy || (locked && !newApps)} onChange={toggleNewApps} />
          </div>
        </fieldset>

        <section className="nl-section">
          <div>
            <h3>{t.lookLabel}</h3>
            <p className="nl-hint">{t.lookBody}</p>
          </div>
          {!open.look && <>
            <span className="nl-swatch" style={{ background: before.look.color || 'transparent' }} aria-hidden="true" />
            <Btn variant="secondary" size="sm" disabled={locked} aria-label={`${t.change}: ${t.lookLabel}`} onClick={() => setOpen((c) => ({ ...c, look: true }))}>{t.change}</Btn>
          </>}
        </section>
        {open.look && <>
          <div className="field">
            <label htmlFor={titleId + 'logo'}>{t.logoLabel}</label>
            <input id={titleId + 'logo'} className="input" type="url" inputMode="url" placeholder="https://" value={look.logoUrl} onChange={field('logoUrl')} maxLength={1000} />
            <p className="nl-hint">{t.logoHint}</p>
          </div>
          <div className="field">
            <label htmlFor={titleId + 'color'}>{t.colorLabel}</label>
            <div className="nl-color">
              <input type="color" aria-label={t.colorLabel} value={/^#[0-9a-f]{6}$/i.test(look.color) ? look.color.toLowerCase() : '#000000'} onChange={field('color')} />
              <input id={titleId + 'color'} className="input" value={look.color} onChange={field('color')} maxLength={7} spellCheck={false} />
            </div>
            <p className="nl-hint">{t.colorHint}</p>
          </div>
        </>}

        <section className="nl-section">
          <div>
            <h3>{t.footerLabel}</h3>
            {!open.footer && <p>{before.look.businessName || t.missing}<br />{before.look.postalAddress || t.missing}</p>}
            <p className="nl-hint">{t.footerBody}</p>
          </div>
          {!open.footer && <Btn variant="secondary" size="sm" disabled={locked} aria-label={`${t.change}: ${t.footerLabel}`} onClick={() => setOpen((c) => ({ ...c, footer: true }))}>{t.change}</Btn>}
        </section>
        {open.footer && <>
          <div className="field">
            <label htmlFor={titleId + 'business'}>{t.businessLabel}</label>
            <input id={titleId + 'business'} className="input" value={look.businessName} onChange={field('businessName')} maxLength={120} autoComplete="organization" autoFocus={focus === 'details'} />
          </div>
          <div className="field">
            <label htmlFor={titleId + 'address'}>{t.addressLabel}</label>
            <input id={titleId + 'address'} className="input" value={look.postalAddress} onChange={field('postalAddress')} maxLength={300} autoComplete="street-address" />
          </div>
          <div className="field">
            <label htmlFor={titleId + 'reason'}>{t.reasonLabel}</label>
            <input id={titleId + 'reason'} className="input" value={look.reason} onChange={field('reason')} maxLength={300} />
            <p className="nl-hint">{t.reasonHint}</p>
          </div>
        </>}
        {(open.look || open.footer) && <Preview t={t} look={look} />}
        {error && <p className="nl-error" role="alert">{error}</p>}
      </div>
      <div className="modal-foot nl-foot-split">
        <Btn variant="ghost" className="nl-danger" disabled={!!busy} onClick={() => { setError(''); setConfirming(true); }}>{t.disconnect}</Btn>
        <Btn variant="ghost" disabled={!!busy || locked} onClick={() => onReconnect(account)}>{t.reconnect}</Btn>
        <Btn busy={busy === 'save'} disabled={!!busy} onClick={done}>{t.done}</Btn>
      </div>
    </Dialog>
  );
}
