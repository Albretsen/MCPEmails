'use client';
import {keySnapshot} from '../contacts/key-selection.mjs';
import {setupCopy} from '../setup-copy.mjs';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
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
      <label><span>{provider === 'nextcloud' ? t.nextcloud : t.serverUrl} <span className="setup-required">*</span></span>
        <input name="server_url" type="url" required placeholder="https://calendar.example.com" autoComplete="off"/>
      </label>
      <p>{t.serverHint}</p>
    </>}
    {provider === 'icloud' && <a href="https://support.apple.com/102654" target="_blank" rel="noreferrer">{t.appleHelp} ↗</a>}
    {provider === 'zoho' && <a href="https://www.zoho.com/calendar/help/setup-caldav-sync.html" target="_blank" rel="noreferrer">{t.zohoHelp} ↗</a>}
    {host === 'caldav.fastmail.com' && <a href="https://app.fastmail.com/settings/security/apppw" target="_blank" rel="noreferrer">{t.fastmailHelp} ↗</a>}
    <div className="calendar-pair">
      <label><span>{custom ? t.username : t.user} <span className="setup-required">*</span></span><input name="user" type={custom ? 'text' : 'email'} required autoComplete="off"/></label>
      <label><span>{host === 'cdav.migadu.com' ? t.mailboxPassword : t.password} <span className="setup-required">*</span></span><input name="password" type="password" required autoComplete="new-password"/></label>
      {custom && <label>{t.calendarEmail}<input name="email" type="email" autoComplete="off"/></label>}
    </div>
    {failed && <p role="alert">{connectionMessage(t, failed)}</p>}
    <button type="button" className="calendar-remove" onClick={remove}>{t.remove}</button>
  </fieldset>;
}

export function CalendarConsent({t, write, provider}) {
  return <div className="calendar-consent">
    <p>{t.guide.calendarConsent}</p>
    {write && <p>{provider==='google' ? t.googleChanges : t.guide.eventChanges}</p>}
    <details>
      <summary>{t.guide.privacy}</summary>
      <p>{t.guide.calendar}</p>
      <p>{t.guide.continued}</p>
    </details>
  </div>;
}

export default function Setup({keys, t, googleOnly=false, providers, googleComingSoon, hasAccounts, refresh}) {
  const [selected, setSelected] = useState('');
  const [chosen, setKey] = useState(keys.length === 1 ? keys[0].id : '');
  const words=setupCopy(useAppLocale()?.locale);
  const choices=keys.length>1 ? [...keys,{
    id:keySnapshot(keys),label:words.all,all:true,write:keys.every(k=>k.write),
  }] : keys;
  const active=choices.find(k=>k.id===chosen);
  const key=active?.id ?? '';
  const [requested,setAccess]=useState('write');
  const canWrite=active?.write && (!googleOnly || selected==='google');
  const access=canWrite ? requested : 'read';
  const [share,setShare]=useState(true);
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
    window.addEventListener('focus', refreshAfterReturn);
    return () => window.removeEventListener('focus', refreshAfterReturn);
  }, [refresh]);

  async function signIn(provider) {
    const options = sharing(provider, shared, delegate);
    if (!options) return setMessage(t.delegateDenied);
    setOpening(provider);
    setMessage('');
    try {
      const url = await startSignIn(provider, key, access, options.shared, options.delegate, share);
      if (!url) throw new Error();
      window.location.assign(url);
    } catch {
      setMessage(t.error);
      setOpening('');
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (oauthChoice || !key || busy || opening) return;
    const fields = Array.from(event.currentTarget.querySelectorAll('[data-account]'));
    setBusy(true);
    setMessage('');
    const connected = await submitAccounts(fields, key, access, form=>{
      if (share && access==='write') form.set('share','on');
      return addDav(form);
    }, (id, success, failure) => {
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
    setAccess('write');setShare(true);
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
        <label><span>{t.key} <span className="setup-required">*</span></span><select name="key" required value={key} onChange={e => {
          setKey(e.target.value);setDelegate('');setShared(false);setMessage('');
          if (rows.length) setRows([{...rows[0], failed:null, id:next.current++}]);
        }}>
          {!key && <option value="" disabled>{chosen ? t.keyUnavailable : t.chooseKey}</option>}
          {choices.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select></label>}
        <label>{t.providerAccess}<select name="access" disabled={!canWrite} value={access} onChange={e => setAccess(e.target.value)}>
          <option value="read">{t.read}</option>
          {canWrite && <option value="write">{t.write}</option>}
        </select></label>
      </div>
      {!key && <p className="setup-hint" role="status">{words.needKey}</p>}
      {keys.length>1 && key && <small className="access-key">{active.all
        ? <>{words.all} ({keys.length}) · {words.scope} {words.existing}</>
        : <bdi>{active.label}</bdi>}</small>}
      {access==='write' && <label className="calendar-check">
        <input type="checkbox" checked={share} onChange={e=>setShare(e.target.checked)}/>
        {oauthChoice ? words.primary : words.sole}
      </label>}
      {(!share || access!=='write') && <p>{t.setup}</p>}
      <CalendarConsent provider={selected} t={t} write={access==='write'}/>
      {oauthChoice ? <>
        {selected === 'graph' && <label className="calendar-check">
          <input type="checkbox" name="shared" checked={shared} onChange={e => setShared(e.target.checked)}/>{t.sharedHint}
        </label>}
        {shared && <>
          <p>{t.sharingHelp}</p>
          <label>{t.delegate}<input name="delegate" type="text" inputMode="email" autoComplete="off" value={delegate} onChange={e => setDelegate(e.target.value)}/></label>
          <p>{t.delegateHelp}</p>
        </>}
        <button className="btn btn-primary" type="button" aria-busy={!!opening} disabled={!key} onClick={() => signIn(selected)}><BusyLabel busy={!!opening}>{words.signIn}</BusyLabel></button>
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
