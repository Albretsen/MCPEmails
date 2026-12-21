'use client';
import EarlyAccess from '../EarlyAccess';
import {BusyLabel,GooglePreview} from '../AccessFeedback';
import { useEffect, useRef, useState } from 'react';
import Brand from './Brand';
import { addDav, startSignIn } from './actions';
import { connectionMessage } from './health-copy.mjs';
import { sharing } from './health.mjs';
import { davHosts, zohoHosts, submitAccounts } from './providers.mjs';

function Credentials({row, remove, t}) {
  const {provider, label, host, failed} = row;
  const custom = provider === 'nextcloud' || provider === 'custom';
  return <fieldset className="calendar-credentials" data-account={row.id}>
    <legend>{label}</legend>
    <input type="hidden" name="dav_provider" value={provider}/>
    {host && <input type="hidden" name="host" value={host}/>}
    {provider === 'zoho' && <label>{t.server}<select name="host">
      {zohoHosts.map(h => <option key={h}>{h}</option>)}
    </select></label>}
    {custom && <>
      <label>{provider === 'nextcloud' ? t.nextcloud : t.serverUrl}
        <input name="server_url" type="url" required placeholder="https://calendar.example.com" autoComplete="off"/>
      </label>
      <p>{t.serverHint}</p>
    </>}
    {provider === 'icloud' && <a href="https://support.apple.com/102654" target="_blank" rel="noreferrer">{t.appleHelp} ↗</a>}
    {provider === 'zoho' && <a href="https://www.zoho.com/calendar/help/setup-caldav-sync.html" target="_blank" rel="noreferrer">{t.zohoHelp} ↗</a>}
    {host === 'caldav.fastmail.com' && <a href="https://app.fastmail.com/settings/security/apppw" target="_blank" rel="noreferrer">{t.fastmailHelp} ↗</a>}
    <div className="calendar-pair">
      <label>{custom ? t.username : t.user}<input name="user" type={custom ? 'text' : 'email'} required autoComplete="off"/></label>
      <label>{host === 'cdav.migadu.com' ? t.mailboxPassword : t.password}<input name="password" type="password" required autoComplete="new-password"/></label>
      {custom && <label>{t.calendarEmail}<input name="email" type="email" autoComplete="off"/></label>}
    </div>
    {failed && <p role="alert">{connectionMessage(t, failed)}</p>}
    <button type="button" className="calendar-remove" onClick={remove}>{t.remove}</button>
  </fieldset>;
}

export function CalendarConsent({t, write}) {
  return <div className="calendar-consent">
    <p>{t.guide.calendarConsent}</p>
    {write && <p>{t.guide.eventChanges}</p>}
    <details>
      <summary>{t.guide.privacy}</summary>
      <p>{t.guide.calendar}</p>
      <p>{t.guide.continued}</p>
    </details>
  </div>;
}

export default function Setup({keys, t, providers, googleComingSoon, hasAccounts, refresh}) {
  const [selected, setSelected] = useState('');
  const [chosen, setKey] = useState(keys.length === 1 ? keys[0].id : '');
  const key = keys.find(k => k.id === chosen)?.id ?? '';
  const [access, setAccess] = useState('read');
  const [shared, setShared] = useState(false);
  const [delegate, setDelegate] = useState('');
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState('');
  const [message, setMessage] = useState('');
  const next = useRef(0);
  const refreshOnFocus = useRef(false);
  const oauth = Object.entries({graph:'Microsoft Outlook', google:'Google Calendar'}).filter(([id]) => providers.includes(id));
  const dav = [
    ['icloud', 'Apple iCloud'], ['nextcloud', 'Nextcloud', undefined, 'custom'], ['zoho', 'Zoho Calendar'],
    ['caldav', 'Migadu', davHosts[0], 'migadu'], ['caldav', 'Fastmail', davHosts[1], 'fastmail'],
    ['caldav', 'mailbox.org', davHosts[2], 'mailbox'], ['custom', t.custom],
  ].filter(([provider,,,gate = provider]) => providers.includes(gate));

  useEffect(() => {
    function refreshAfterReturn() {
      if (refreshOnFocus.current) { refreshOnFocus.current = false; refresh(); }
    }
    // The provider tab has no opener. A successful callback may arrive
    // after the user has already refocused this tab.
    const channel = window.BroadcastChannel && new window.BroadcastChannel('mcpemails-calendar-connected');
    if (channel) channel.onmessage = () => {
      refreshOnFocus.current = false;
      refresh();
    };
    window.addEventListener('focus', refreshAfterReturn);
    return () => { channel?.close(); window.removeEventListener('focus', refreshAfterReturn); };
  }, [refresh]);

  async function signIn(provider) {
    const options = sharing(provider, shared, delegate);
    if (!options) return setMessage(t.delegateDenied);
    const tab = window.open('about:blank', '_blank');
    if (!tab) return setMessage(t.popup);
    tab.opener = null;
    tab.document.title = t.title;
    tab.document.body.textContent = t.connect + '…';
    setOpening(provider);
    setMessage('');
    try {
      const url = await startSignIn(provider, key, access, options.shared, options.delegate);
      if (!url || tab.closed) throw new Error();
      refreshOnFocus.current = true;
      tab.location.replace(url);
    } catch {
      tab.close();
      setMessage(t.error);
    } finally {
      setOpening('');
    }
  }

  async function submit(event) {
    event.preventDefault();
    const fields = Array.from(event.currentTarget.querySelectorAll('[data-account]'));
    setBusy(true);
    setMessage('');
    const connected = await submitAccounts(fields, key, access, addDav, (id, success, failure) => {
      setRows(current => success ? current.filter(r => r.id !== id)
        : current.map(r => r.id === id ? {...r, failed:failure || {status:'error'}} : r));
    });
    if (connected) {
      if (connected === fields.length) setSelected('');
      setMessage(connected);
      refresh();
    }
    setBusy(false);
  }

  const oauthChoice = oauth.find(([id]) => id === selected);
  function choose(id, row) {
    setSelected(id);
    setShared(false);
    setDelegate('');
    setAccess('read');
    setMessage('');
    setRows(row ? [{...row, id:next.current++}] : []);
  }
  return <form className="calendar-setup" id="connect" onSubmit={submit} method="post">
    <div className="calendar-actions">
      <h2>{t.connectAccount}</h2>
      {selected && <button className="btn btn-ghost" type="button" disabled={busy || !!opening} onClick={() => choose('')}>← {t.pick}</button>}
    </div>
    {!keys.length ? <p>{t.noKeys} <a href="/dashboard/keys" target="_blank" rel="noreferrer"
      onClick={() => { refreshOnFocus.current = true; }}>{t.refreshKey} ↗</a></p>
      : !selected ? <div className="calendar-providers">
        {oauth.map(([id, label]) => <button type="button" value={id} key={id} onClick={() => choose(id)}>
          <Brand kind={id}/>{label}
        </button>)}
        {googleComingSoon && <EarlyAccess product="calendar" status={googleComingSoon}>
          <button className="google-preview" type="button" disabled>
            <Brand kind="google"/><GooglePreview>Google Calendar</GooglePreview>
          </button>
        </EarlyAccess>}
        {dav.map(([provider,label,host,gate]) => {
          const id = provider === 'caldav' ? gate : provider;
          return <button key={id} type="button" value={id} onClick={() => choose(id,{provider,label,host})}>
            <Brand kind={id}/>{label}
          </button>;
        })}
      </div> : <fieldset disabled={busy || !!opening}>
      <div className="calendar-actions"><Brand kind={selected}/><strong>{oauthChoice?.[1] ?? rows[0]?.label}</strong></div>
      <div className="calendar-pair">
        {keys.length===1 && key ? <small className="access-key"><bdi>{keys[0].label}</bdi></small> :
        <label>{t.key}<select name="key" required value={key} onChange={e => {
          setKey(e.target.value);setAccess('read');setDelegate('');setShared(false);setMessage('');
          if (rows.length) setRows([{...rows[0], failed:null, id:next.current++}]);
        }}>
          {!key && <option value="" disabled>{chosen ? t.keyUnavailable : t.chooseKey}</option>}
          {keys.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select></label>}
        <label>{t.providerAccess}<select name="access" value={access} onChange={e => setAccess(e.target.value)}>
          <option value="read">{t.read}</option>
          {keys.find(k => k.id === key)?.write && <option value="write">{t.write}</option>}
        </select></label>
      </div>
      {keys.length>1 && key && <small className="access-key"><bdi>{keys.find(k=>k.id===key).label}</bdi></small>}
      <p>{t.setup}</p>
      <CalendarConsent t={t} write={access==='write'}/>
      {oauthChoice ? <>
        {selected === 'graph' && <label className="calendar-check">
          <input type="checkbox" name="shared" checked={shared} onChange={e => setShared(e.target.checked)}/>{t.sharedHint}
        </label>}
        {shared && <>
          <p>{t.sharingHelp}</p>
          <label>{t.delegate}<input name="delegate" type="text" inputMode="email" autoComplete="off" value={delegate} onChange={e => setDelegate(e.target.value)}/></label>
          <p>{t.delegateHelp}</p>
        </>}
        <button className="btn btn-primary" type="button" disabled={!key} onClick={() => signIn(selected)}><BusyLabel busy={!!opening}>{t.signIn} ↗</BusyLabel></button>
      </> : <>
        {rows.map(row => <Credentials key={row.id} row={row} t={t} remove={() => {
          if (rows.length === 1) choose('');
          else setRows(rows.filter(r => r.id !== row.id));
        }}/>)}
        {!!rows.length && <div className="calendar-actions">
          <button type="submit" disabled={!key} className="btn btn-primary" value="caldav"><BusyLabel busy={busy}>{t.connect}</BusyLabel></button>
          <button type="button" onClick={() => setRows([...rows, {...rows[0], failed:null, id:next.current++}])}>+ {rows[0].label}</button>
        </div>}
      </>}
    </fieldset>}
    {message && <p role="status">{typeof message === 'number'
      ? <>{t.connected} ({message}) {hasAccounts && <a href="#accounts">{t.accounts} ↓</a>}</>
      : message}</p>}
  </form>;
}
