'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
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

export default function Setup({keys, t, providers, hasAccounts}) {
  const router = useRouter();
  const [chosen, setKey] = useState(keys[0]?.id ?? '');
  const key = chosen && !keys.some(k => k.id === chosen) ? '' : chosen || keys[0]?.id || '';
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
    function refresh() {
      if (refreshOnFocus.current) router.refresh();
    }
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [router]);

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
      setMessage(connected);
      router.refresh();
    }
    setBusy(false);
  }

  return <form className="calendar-setup" id="connect" onSubmit={submit} method="post">
    <div className="calendar-actions"><h2>{t.batch}</h2>{hasAccounts && <a href="#accounts">{t.accounts} ↑</a>}</div>
    {!keys.length && <p><a href="/dashboard/keys" target="_blank" rel="noreferrer"
      onClick={() => { refreshOnFocus.current = true; }}>{t.empty} ↗</a></p>}
    <fieldset disabled={busy || !!opening || !keys.length}>
      <div className="calendar-pair">
        <label>{t.key}<select name="key" value={key} onChange={e => {setKey(e.target.value); setAccess('read'); setRows([]); setDelegate(''); setShared(false); setMessage('');}}>
          {!key && <option value="" disabled>{t.keyUnavailable}</option>}
          {keys.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select></label>
        <label>{t.providerAccess}<select name="access" value={access} onChange={e => setAccess(e.target.value)}>
          <option value="read">{t.read}</option>
          {keys.find(k => k.id === key)?.write && <option value="write">{t.write}</option>}
        </select></label>
      </div>
      <p>{t.setup} {t.sameKey}</p>
      {!!oauth.length && <>
        <h3>{t.signIn}</h3>
        {providers.includes('graph') && <label className="calendar-check">
          <input type="checkbox" name="shared" checked={shared} onChange={e => setShared(e.target.checked)}/>{t.sharedHint}
        </label>}
        {shared && <>
          <p>{t.sharingHelp}</p>
          <label>{t.delegate}<input name="delegate" type="text" inputMode="email" autoComplete="off" value={delegate} onChange={e => setDelegate(e.target.value)}/></label>
          <p>{t.delegateHelp}</p>
        </>}
        <div className="calendar-pair">
          {oauth.map(([id, label]) =>
            <button key={id} type="button" disabled={!key} value={id} onClick={() => signIn(id)}>{label} {opening === id ? '…' : '↗'}</button>)}
        </div>
      </>}
      {!!dav.length && <>
        <h3>{t.queue}</h3>
        <p>{t.davHint}</p>
        <div className="calendar-providers">
          {dav.map(([provider,label,host]) => <button key={label} type="button" onClick={() =>
            setRows([...rows, {id:next.current++, provider, label, host}])}>+ {label}</button>)}
        </div>
        {rows.map(row => <Credentials key={row.id} row={row} t={t} remove={() => setRows(rows.filter(r => r.id !== row.id))}/>)}
        {!!rows.length && <button type="submit" disabled={!key} className="btn btn-primary" value="caldav">{busy ? '…' : t.connect + ' (' + rows.length + ')'}</button>}
      </>}
    </fieldset>
    {message && <p role="status">{typeof message === 'number'
      ? <>{t.connected} ({message}) {hasAccounts && <a href="#accounts">{t.choose} ↑</a>}</>
      : message}</p>}
  </form>;
}
