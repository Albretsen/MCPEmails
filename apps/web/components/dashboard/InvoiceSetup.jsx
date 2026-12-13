'use client';

import { useState } from 'react';
import { Btn, Icon } from '../Primitives';
import { APP_LOCALES } from '@/i18n/reading-lang.mjs';
import { invoiceCountries, invoiceCountry, invoiceProviders } from '@/lib/invoices/regions';
import { destinationLimit } from '@/lib/invoices/limits';
import { destinations, email } from '@/lib/invoices/policy';
import { CLOUD_PROVIDER_NAMES } from './cloud-storage-copy.mjs';

const addressList = value => value.split(',').map(s => s.trim()).filter(Boolean);
const toggle = (values, id) => values.includes(id) ? values.filter(x => x !== id) : [...values, id];
const initialSelection = data => {
  if (!data.settings.inboxIds.length && data.inboxes.length === 1) return [data.inboxes[0].id];
  return data.inboxes.filter(i => data.settings.inboxIds.includes(i.id)).map(i => i.id);
};
const isAddress = value => {
  try { return !!email(value); } catch { return false; }
};

export function destinationName(d) {
  return d.type === 'email' ? d.value : CLOUD_PROVIDER_NAMES[d.type] + ' / ' + d.value;
}

function Sources({ c, data, selected, onChange }) {
  return <fieldset className="inv-options">
    <legend>{c.inboxes}</legend>
    {data.inboxes.map(box =>
      <label key={box.id}>
        <input type="checkbox" checked={selected.includes(box.id)}
          disabled={selected.length >= 10 && !selected.includes(box.id)}
          onChange={() => onChange(toggle(selected, box.id))} />
        <bdi>{box.email}</bdi>
      </label>
    )}
  </fieldset>;
}

// English is bundled with every recognition pass. Keep the saved selection
// distinct from that fallback and follow dashboard language changes until
// the user makes a choice (locale catalogs can finish loading after mount).
function useOcrLanguages(locale, saved) {
  const [chosen, setChosen] = useState(null);
  const codes = chosen ?? (saved?.length ? saved : [locale]);
  const extras = APP_LOCALES.filter(code => code !== 'en' && codes.includes(code));
  return [extras.length ? extras : ['en'], setChosen];
}

function OcrLanguages({ c, locale, value, onChange }) {
  const names = new Intl.DisplayNames([locale], { type: 'language' });
  const selected = value.includes('en') ? value : [...value, 'en'];
  return <details className="inv-languages">
    <summary>
      {c.ocrLanguages}
      <span className="inv-sub"> · {selected.slice(0, 2).map(code => names.of(code)).join(', ')}
        {selected.length > 2 && ' +' + (selected.length - 2)}
      </span>
    </summary>
    <div className="inv-sub">{c.ocrEnglish}</div>
    <div className="inv-language-grid" role="group" aria-label={c.ocrLanguages}>
      {APP_LOCALES.map(code => <label key={code} className="inv-check">
        <input type="checkbox" value={code} checked={selected.includes(code)}
          disabled={code === 'en'} onChange={() => onChange(toggle(value, code))} />
        {names.of(code)}
      </label>)}
    </div>
  </details>;
}

export function ScanForm({ c, locale, data, run, pending, close, error }) {
  const [ocrLanguages, setOcrLanguages] = useOcrLanguages(locale, data.settings.ocrLanguages);
  const [ids, setIds] = useState(() => initialSelection(data));
  const [company, setCompany] = useState(data.settings.company);
  const [now] = useState(() => Date.now());
  const day = offset => new Date(now - 86400000 * offset).toISOString().slice(0, 10);
  const [from, setFrom] = useState(() => day(29));
  const [to, setTo] = useState(() => day(0));

  return <form onSubmit={event => {
    event.preventDefault();
    run({ action: 'scan', inboxIds: ids, from, to, company, ocrLanguages });
  }}>
    <div className="modal-body">
      <Sources c={c} data={data} selected={ids} onChange={setIds} />
      <label>{c.company}
        <input className="input" type="text" value={company} maxLength={160} placeholder={c.optional}
          onChange={e => setCompany(e.target.value)} />
      </label>
      <div>
        <strong>{c.period}</strong>
        <div className="inv-pair">
          <label>{c.from}<input className="input" type="date" required min={day(data.historyDays - 1)}
            max={to || day(0)} value={from} onChange={e => setFrom(e.target.value)} /></label>
          <label>{c.to}<input className="input" type="date" required min={from || day(data.historyDays - 1)}
            max={day(0)} value={to} onChange={e => setTo(e.target.value)} /></label>
        </div>
      </div>
      <OcrLanguages c={c} locale={locale} value={ocrLanguages} onChange={setOcrLanguages} />
      <div className="inv-inline inv-sub"><Icon name="shield" /> {c.safe}</div>
    </div>
    <div className="modal-foot">
      {error && <div role="alert">{error}</div>}
      {close && <Btn variant="ghost" disabled={!!pending} onClick={close}>{c.cancel}</Btn>}
      <Btn icon="search" type="submit" busy={pending === 'scan'} disabled={!ids.length || data.busy}>{c.scan}</Btn>
    </div>
  </form>;
}

function EmailDestination({ c, locale, data, value, change, run, pending, automatic, confirmed, confirm }) {
  const countries = invoiceCountries(locale);
  const [country, setCountry] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('region');
    return countries.some(x => x.code === code) ? code : invoiceCountry(locale);
  });
  const providers = invoiceProviders(locale, country);
  const [provider, setProvider] = useState(() => providers.find(p => p.domains.includes(value.split('@')[1]))?.id ?? '');
  const current = providers.find(p => p.id === provider);
  const [sentTo, setSentTo] = useState(null);
  const [code, setCode] = useState('');
  const address = value.trim().toLowerCase();
  const domain = address.split('@')[1];
  const recognized = data.recognizedDomains.includes(domain);
  const verified = data.verifiedEmails.includes(address);
  const valid = isAddress(address);
  const guideMismatch = valid && current && current.domains.length > 0 && !current.domains.includes(domain);
  return <>
    <div className="inv-pair">
      <label>{c.country}
        <select className="input" value={country} onChange={e => { setCountry(e.target.value); setProvider(''); }}>
          {countries.map(x => <option key={x.code} value={x.code}>{x.name}</option>)}
        </select>
      </label>
      <label>{c.system}
        <select className="input" value={provider} onChange={e => setProvider(e.target.value)}>
          <option value="">{c.other}</option>
          {providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
    </div>
    {current && <div className="inv-sub">{current.hint} <a href={current.guide} target="_blank" rel="noopener noreferrer">{c.guide} ↗</a></div>}
    <label>{c.email}
      <input type="email" className="input" autoComplete="off"
        ref={el => { if (el) el.setCustomValidity(guideMismatch ? c.domainMismatch : ''); }} maxLength={254} required value={value}
        onChange={e => { change(e.target.value); setCode(''); }} />
    </label>
    {guideMismatch && <div role="alert">{c.domainMismatch}</div>}
    {valid && verified && <div className="inv-inline inv-ok"><Icon name="check" />{c.verified}</div>}
    {valid && !verified && recognized && <label className="inv-check">
      <input type="checkbox" checked={confirmed} onChange={e => confirm(e.target.checked)} required={automatic} />
      {c.confirmAddress}
    </label>}
    {valid && !verified && !recognized && <>
      {automatic && <div className="inv-sub">{c.needsCode}</div>}
      <div className="inv-inline">
        <Btn variant="secondary" size="sm" disabled={!!pending} onClick={async () => {
          if (await run({ action: 'requestCode', email: address })) { setSentTo(address); setCode(''); }
        }}>{c.sendCode}</Btn>
        {sentTo === address && <>
          <input className="input inv-code" type="text" autoComplete="one-time-code" value={code}
            aria-label={c.otp} inputMode="numeric" maxLength={6} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          <Btn size="sm" disabled={!!pending || code.length !== 6} onClick={() => run({ action: 'verify', email: address, code })}>{c.verify}</Btn>
        </>}
      </div>
      {sentTo === address && <div role="status" className="inv-sub">{c.otp}</div>}
    </>}
  </>;
}

export function CollectionForm({ c, locale, data, pending, run, close, error }) {
  const [ocrLanguages, setOcrLanguages] = useOcrLanguages(locale, data.settings.ocrLanguages);
  const [s, set] = useState(() => ({
    ...data.settings,
    enabled: data.settings.enabled || !(data.configured ?? data.settings.inboxIds.length),
    inboxIds: initialSelection(data),
    trustedSenders: data.settings.trustedSenders.join(', '),
    excludedSenders: data.settings.excludedSenders.join(', '),
  }));
  const [confirmed, setConfirmed] = useState([]);
  const [warning, setWarning] = useState('');
  const [keys, setKeys] = useState(() => s.destinations.map((_, i) => i));
  const update = patch => { setWarning(''); set(prev => ({ ...prev, ...patch })); };
  const check = (name, label) => <label className="inv-check">
    <input type="checkbox" checked={!!s[name]} onChange={e => update({ [name]: e.target.checked })} />{label}
  </label>;
  const automatic = s.mode === 'automatic' && s.enabled;
  const maxTargets = data.plan === 'personal' ? 1 : destinationLimit;
  const submit = event => {
    event.preventDefault();
    if (automatic && !s.destinations.length) return setWarning(c.needDestination);
    const targets = s.destinations.map(d => ({ ...d, value: d.value.trim() }));
    if (targets.some(d => d.type === 'email' && data.inboxes.some(i => s.inboxIds.includes(i.id) && i.email.toLowerCase() === d.value.toLowerCase()))) {
      return setWarning(c.senderError);
    }
    const confirmedEmails = targets.filter(d => d.type === 'email' && confirmed.includes(d.value.toLowerCase())).map(d => d.value.toLowerCase());
    if (automatic && targets.some(d => d.type === 'email' && ![...data.verifiedEmails, ...confirmedEmails].includes(d.value.toLowerCase()))) {
      return setWarning(c.verifyRequired);
    }
    for (const d of targets) {
      if (d.type === 'email') continue;
      try { destinations([d]); } catch { return setWarning(c.folderInvalid); }
    }
    try {
      destinations(targets);
    } catch { return setWarning(c.saveError); }
    run({ action: 'save', settings: { ...s, ocrLanguages, destinations: targets,
      trustedSenders: addressList(s.trustedSenders), excludedSenders: addressList(s.excludedSenders),
    }, confirmedEmails });
  };
  return <form onSubmit={submit}>
    <div className="modal-body">
      <Sources c={c} data={data} selected={s.inboxIds} onChange={inboxIds => update({ inboxIds })} />
      <label>{c.company}
        <input className="input" type="text" required={automatic} minLength={automatic ? 3 : undefined}
          maxLength={160} value={s.company} onChange={e => update({ company: e.target.value })} />
      </label>
      <div className="inv-pair">
        <label>{c.behavior}
          <select className="input" value={s.mode} onChange={e => update({ mode: e.target.value })}>
            <option value="review">{c.manual}</option>
            <option value="automatic">{c.automatic}</option>
            <option value="collect">{c.collect}</option>
          </select>
        </label>
        {s.mode === 'automatic' && <label>{c.scheduled}
          <select className="input" value={s.frequency} onChange={e => update({ frequency: e.target.value })}>
            <option value="immediate">{c.immediate}</option>
            <option value="weekly">{c.weekly}</option>
          </select>
        </label>}
      </div>
      <div className="inv-sub">{s.mode === 'automatic' ? c.autoHint : s.mode === 'collect' ? c.collectHint : c.reviewHint}</div>
      <div>
        <strong>{c.destinations}</strong>
        {maxTargets === 1 && <span className="inv-sub"> · {c.personal}</span>}
      </div>
      {s.destinations.map((d, i) => {
        const address = d.value.toLowerCase().trim();
        const change = value => update({ destinations: s.destinations.map((item, j) => i === j ? { ...d, value } : item) });
        return <div key={keys[i]} className="inv-target">
          <div className="inv-inline">
            <strong className="inv-grow">{d.type === 'email' ? c.email : CLOUD_PROVIDER_NAMES[d.type]}</strong>
            <Btn variant="ghost" icon="x" aria-label={c.remove} size="sm" onClick={() => {
              update({ destinations: s.destinations.filter((_, j) => i !== j) });
              setKeys(keys.filter((_, j) => i !== j));
            }} />
          </div>
          {data.cloudEmails?.[d.type] && <div className="inv-sub">{data.cloudEmails[d.type]}</div>}
          {d.type === 'email' ? <EmailDestination {...{ c, locale, data, pending, run, change, automatic }}
            value={d.value} confirmed={confirmed.includes(address)}
            confirm={checked => setConfirmed(checked ? [...confirmed, address] : confirmed.filter(a => a !== address))} />
          : <label>{c.folder}<input type="text" className="input" required maxLength={80}
            value={d.value} onChange={e => change(e.target.value)} /></label>}
        </div>;
      })}
      {s.destinations.length < maxTargets && <div className="inv-inline">
        {['email', 'google_drive', 'onedrive'].map(type => {
          const name = type === 'email' ? c.email : CLOUD_PROVIDER_NAMES[type];
          if (type !== 'email' && !data.cloud.includes(type)) return <a className="btn btn-secondary btn-sm"
            key={type} target="_blank" rel="noopener noreferrer" href="/dashboard/settings#cloud-storage" title={c.cloudConnect}>
            {name} <Icon name="external" size={13} /></a>;
          return <Btn key={type} variant="secondary" icon="plus" size="sm" onClick={() => {
            setKeys([...keys, Math.max(...keys, -1) + 1]);
            update({ destinations: [...s.destinations, { type, value: type === 'email' ? '' : c.title }] });
          }}>{name}</Btn>;
        })}
      </div>}
      <OcrLanguages c={c} locale={locale} value={ocrLanguages} onChange={setOcrLanguages} />
      <details className="inv-advanced">
        <summary>{c.advanced}</summary>
        <div className="inv-stack">
          {check('receipts', c.receipts)}
          {check('creditNotes', c.credits)}
          {check('monthlySummary', c.monthly)}
          <label>{c.exclude}<input className="input" type="email" multiple value={s.excludedSenders}
            onChange={e => update({ excludedSenders: e.target.value })} /></label>
          <label>{c.trust}<input className="input" type="email" multiple value={s.trustedSenders}
            onChange={e => update({ trustedSenders: e.target.value })} /></label>
          <div className="inv-sub">{c.list}</div>
        </div>
      </details>
      {check('enabled', c.active)}
      {!s.enabled && <div className="inv-sub">{c.pausedHint}</div>}
    </div>
    <div className="modal-foot">
      {(warning || error) && <div role="alert">{warning || error}</div>}
      <Btn variant="ghost" onClick={close} disabled={!!pending}>{c.cancel}</Btn>
      <Btn type="submit" busy={pending === 'save'} disabled={!!pending || !s.inboxIds.length || s.destinations.length > maxTargets}>
        {s.enabled && !data.settings.enabled ? c.enable : c.save}
      </Btn>
    </div>
  </form>;
}
