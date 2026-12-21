'use client';

import { useState } from 'react';
import { Btn, Icon } from '../Primitives';
import { LanguageSummary, scanDay, scanPeriod } from './InvoiceScanDefaults';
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

const aliasNames = value => value.split('\n').map(name => name.trim()).filter(Boolean);
function Aliases({ c, value, change }) {
  return <label>{c.aliases}
    <textarea className="input inv-aliases" rows={2} value={value} onChange={e => change(e.target.value)} />
  </label>;
}

const sameTarget = (a, b) => a.type === b.type && a.value === b.value;
function SupplierRules({ c, rules, targets, change }) {
  const patch = (index, values) => change(rules.map((r, i) => index === i ? { ...r, ...values } : r));
  return <section className="inv-stack">
    <strong>{c.rules}</strong>
    <div className="inv-sub">{c.ruleHint}</div>
    {rules.map((rule, i) => <div className="inv-target inv-rule" key={i}>
      <div className="inv-inline">
        <label className="inv-grow">{c.sender}
          <input type="email" className="input" required maxLength={254} value={rule.sender}
            onChange={e => patch(i, { sender: e.target.value })} />
        </label>
        <Btn variant="ghost" icon="x" aria-label={c.removeRule} size="sm"
          onClick={() => change(rules.filter((_, j) => i !== j))} />
      </div>
      <div className="inv-inline">
        {['invoice', 'receipt', 'credit', 'refund'].map(kind => <label className="inv-check" key={kind}>
          <input type="checkbox" value={kind} checked={rule.kinds.includes(kind)}
            onChange={() => patch(i, { kinds: toggle(rule.kinds, kind) })} />{c[kind]}
        </label>)}
      </div>
      <fieldset className="inv-options">
        <legend>{c.destinations}</legend>
        {targets.map((target, j) => <label key={j}>
          <input type="checkbox" checked={rule.destinations.some(d => sameTarget(d, target))}
            disabled={!target.value.trim()} onChange={e => patch(i, {
              destinations: e.target.checked ? [...rule.destinations, target] :
                rule.destinations.filter(d => !sameTarget(d, target)),
            })} />
          <bdi>{destinationName(target)}</bdi>
        </label>)}
        {!targets.length && <span className="inv-sub">{c.needDestination}</span>}
      </fieldset>
    </div>)}
    {rules.length < 100 && <div><Btn variant="secondary" icon="plus" size="sm"
      disabled={!targets.length} onClick={() => change([...rules, { sender: '', kinds: ['invoice'], destinations: [] }])}>
      {c.addRule}
    </Btn></div>}
  </section>;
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
    <LanguageSummary c={c} names={names} selected={selected} />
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
  const [aliases, setAliases] = useState(() => (data.settings.companyAliases ?? []).join('\n'));
  const [now] = useState(() => Date.now());
  const day = offset => scanDay(now, offset);
  const [period] = useState(() => scanPeriod(now));
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);

  return <form onSubmit={event => {
    event.preventDefault();
    run({ action: 'scan', inboxIds: ids, from, to, company, companyAliases: aliasNames(aliases), ocrLanguages });
  }}>
    <div className="modal-body">
      <Sources c={c} data={data} selected={ids} onChange={setIds} />
      <label>{c.company}
        <input className="input" type="text" value={company} maxLength={160} placeholder={c.optional}
          onChange={e => setCompany(e.target.value)} />
      </label>
      <Aliases c={c} value={aliases} change={setAliases} />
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
    companyAliases: (data.settings.companyAliases ?? []).join('\n'),
    supplierRules: data.settings.supplierRules ?? [],
    enabled: data.settings.enabled || !(data.configured ?? data.settings.inboxIds.length),
    inboxIds: initialSelection(data),
    trustedSenders: data.settings.trustedSenders.join(', '),
    excludedSenders: data.settings.excludedSenders.join(', '),
  }));
  const [confirmed, setConfirmed] = useState([]);
  const [warning, setWarning] = useState('');
  const [keys, setKeys] = useState(() => s.destinations.map((_, i) => i));
  const update = patch => {
    setWarning('');
    // Editing a target invalidates its previous selection. Never silently
    // redirect a supplier to a replacement address at the same index.
    set(prev => ({
      ...prev, ...patch,
      ...(patch.destinations && { supplierRules: prev.supplierRules.map(rule => ({
        ...rule, destinations: rule.destinations.filter(d => patch.destinations.some(t => sameTarget(t, d))),
      })) }),
    }));
  };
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
    const supplierRules = s.supplierRules.map(rule => ({
      sender: rule.sender.trim().toLowerCase(), kinds: rule.kinds,
      destinations: targets.filter((_, i) => rule.destinations.some(d => sameTarget(d, s.destinations[i]))),
    }));
    if (supplierRules.some(rule => !rule.kinds.length || !rule.destinations.length || !isAddress(rule.sender)) ||
        new Set(supplierRules.map(rule => rule.sender)).size !== supplierRules.length) return setWarning(c.ruleError);
    run({ action: 'save', settings: { ...s, ocrLanguages, destinations: targets, supplierRules,
      companyAliases: aliasNames(s.companyAliases),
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
      <Aliases c={c} value={s.companyAliases} change={companyAliases => update({ companyAliases })} />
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
      <SupplierRules c={c} rules={s.supplierRules} targets={s.destinations}
        change={supplierRules => update({ supplierRules })} />
      <div className="inv-sub">{c.pairHint}</div>
      <details className="inv-advanced">
        <summary>{c.advanced}</summary>
        <div className="inv-stack">
          {check('receipts', c.receipts)}
          {check('creditNotes', c.credits)}
          {check('refunds', c.refunds)}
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
