'use client';
import { useEffect, useRef, useState } from 'react';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { Icon } from '../../../components/Primitives';
import { loadBook, changeContact } from './directory-actions';
import { cards, filterRows } from './directory.mjs';
import { directoryCopy } from './directory-copy.mjs';
import { providers } from './policy.mjs';
import { copy } from './copy.mjs';
import Panel, { AccessButton } from './Panel';
import { managementCopy } from '../calendars/management-copy.mjs';

function download(rows) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([cards(rows)], {type:'text/vcard;charset=utf-8'}));
  link.download = 'contacts.vcf';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}

function Dialog({title,close,busy,children,cancel}) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  },[]);
  return <dialog className="book-dialog" ref={ref} aria-labelledby="book-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header><h2 id="book-title">{title}</h2><button type="button" aria-label={cancel} disabled={busy} onClick={close}>×</button></header>
    {children}
  </dialog>;
}

export default function Directory(props) {
  const {connections,review,status} = props;
  const locale = useAppLocale()?.locale;
  const t = {...copy(locale),...directoryCopy(locale)};
  const writable = connections.filter(c => c.editable && !c.disabled);
  const [data,setData] = useState(null);
  const [refresh,setRefresh] = useState(0);
  const [book,setBook] = useState('');
  const [access,setAccess] = useState('');
  const [query,setQuery] = useState('');
  const [remote,setRemote] = useState(null);
  const [count,setCount] = useState(50);
  const [selected,setSelected] = useState(new Set());
  const [modal,setModal] = useState(null);
  const [notice,setNotice] = useState('');
  const [progress,setProgress] = useState('');
  const [reverse,setReverse] = useState(false);
  const busy = !!progress;
  const clear = () => { setSelected(new Set()); setCount(50); };
  const reload = () => { clear(); setData(null); setRefresh(n=>n+1); };
  const close = () => setModal(null);

  useEffect(() => {
    let ignore = false;
    async function read() {
      const results = [];
      for (const c of connections) {
        if (ignore) return;
        if (c.disabled) continue;
        const result = await loadBook(c.id,remote && (!remote.book || remote.book === c.id) ? remote.query : '').catch(() => ({error:true,rows:[]}));
        results.push({...result,connection:c});
      }
      if (!ignore) setData(results);
    }
    if (!review) read();
    return () => { ignore = true; };
  },[connections,refresh,remote,review]);

  const rows = (data ?? []).flatMap(({connection:c,rows}) => rows.map((row,i) =>
    ({...row,id:c.id+'-'+i,book:c.id,label:c.label,provider:c.provider})));
  const matches = filterRows(rows,query,book,access).sort((a,b) =>
    (reverse ? -1 : 1) * (a.name || a.email).localeCompare(b.name || b.email,locale));
  const picked = matches.filter(row => selected.has(row.id));
  const partial = data?.filter(r=>r.partial || r.error).map(r=>r.connection.label);
  const all = !!matches.length && picked.length === matches.length;
  const shown = ['editing','readOnly','accessError','unchanged','connected','disconnected','error','approved','rejected'].includes(status) ? status : '';
  const editing = modal?.row;
  const current = connections.find(c=>c.id === (editing?.book || book)) ?? (!book && connections.length === 1 ? connections[0] : null);
  const accessTitle = current?.canEnable ? t.enable : t.disable;
  const deleting = modal?.action === 'delete';

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const targets = deleting ? modal.rows : [editing];
    const after = deleting ? undefined : {name:form.get('name').trim(),email:form.get('email').trim()};
    let saved = 0;
    for (const row of targets) {
      setProgress((saved+1)+' / '+targets.length);
      const before = row && {name:row.name,email:row.email};
      const ok = await changeContact(row?.book ?? form.get('book'),modal.action,before,after).catch(()=>false);
      if (!ok) break;
      saved++;
    }
    setProgress('');
    setNotice(saved === targets.length ? t.done : (saved ? saved+' / '+targets.length+' · ' : '')+t.failed);
    close();
    reload();
  }

  return <main className="page contact-page">
    <div className="page-header">
      <h1 className="page-title">{t.contacts}</h1>
      {!review && <div className="book-actions">
        <button onClick={()=>setModal({action:'books'})}><Icon name="users" size={16}/>{t.title} · {connections.length}</button>
        {(current?.canEnable || current?.canDisable) && <button className={current.canEnable ? 'book-primary' : undefined}
          onClick={()=>setModal({action:'access'})}>{accessTitle}</button>}
        {!!writable.length && <button className="book-primary" onClick={()=>setModal({action:'create'})}>+ {t.create}</button>}
      </div>}
    </div>
    {(notice || shown) && <p role="status">{notice || t[shown]}</p>}
    {!!props.pending?.length && <section className="book-actions">
      <strong>{managementCopy(locale).pending}</strong>
      {props.pending.map(item=><a key={item.id} href={'/dashboard/contacts?review='+item.id}>
        {copy(locale)[item.action]} · <bdi>{item.label}</bdi> · <bdi>{item.key}</bdi>
      </a>)}
    </section>}
    {review ? <Panel {...props}/> : !connections.length ?
      <section className="book-empty"><Icon name="users" size={32}/><h2>{t.empty}</h2>
        <button className="book-primary" onClick={()=>setModal({action:'books'})}>+ {t.connect}</button>
      </section> : <>
      <div className="book-actions book-filters">
        <label><Icon name="search" size={16}/><input type="search" maxLength={100} placeholder={t.search} aria-label={t.search}
          value={query} onChange={e=>{clear();setQuery(e.target.value);if (remote) {setData(null);setRemote(null);}}}/></label>
        <select aria-label={t.book} value={book} onChange={e=>{clear();setBook(e.target.value);if(remote){setData(null);setRemote(null);}}}>
          <option value="">{t.all}</option>
          {connections.map(c=><option key={c.id} value={c.id}>{c.label}{c.disabled ? ' · '+t.inactive : ''}</option>)}
        </select>
        <select aria-label={t.access} value={access} onChange={e=>{clear();setAccess(e.target.value);}}>
          <option value="">{t.access}</option><option value="edit">{t.edit}</option><option value="read">{t.read}</option>
        </select>
        <button disabled={!data} onClick={reload}>{t.refresh}</button>
      </div>
      {query.trim().length >= 2 && !remote && data?.some(r=>r.directory && (!book || book===r.connection.id)) &&
        <button onClick={()=>{clear();setData(null);setRemote({book,query:query.trim()});}}>{t.remote}</button>}
      {!!partial?.length && <p role="alert">{t.partial} · {partial.join(', ')}</p>}
      <section className="book-list">
        <div className="book-actions book-toolbar">
          <input type="checkbox" aria-label={t.select} disabled={!matches.length} checked={all}
            ref={el=>{if(el) el.indeterminate=!!picked.length && !all;}}
            onChange={()=>setSelected(new Set(all ? [] : matches.map(r=>r.id)))}/>
          {picked.length ? <>
            <strong>{picked.length} {t.selected}</strong>
            <button onClick={clear}>{t.clear}</button>
            <button onClick={()=>download(picked)}>{t.export}</button>
            {picked.every(r=>r.editable) && <button className="book-danger" onClick={()=>setModal({action:'delete',rows:picked})}>{t.delete}</button>}
          </> : <>
            <button className="book-sort" onClick={()=>setReverse(!reverse)}>{t.name} {reverse ? '↓':'↑'}</button>
            <span role="status">{data ? matches.length+' / '+rows.length : t.loading}</span>
          </>}
        </div>
        {data && !matches.length && <div className="book-empty">{t.none}
          {(query || book || access) && <button onClick={()=>{clear();setQuery('');setBook('');setAccess('');setRemote(null);}}>{t.clear}</button>}
        </div>}
        {matches.slice(0,count).map(row=><div key={row.id} className="book-row" data-picked={selected.has(row.id)}>
          <input type="checkbox" aria-label={row.email+' · '+row.label} checked={selected.has(row.id)}
            onChange={()=>{const next=new Set(selected);if (!next.delete(row.id)) next.add(row.id);setSelected(next);}}/>
          <button className="book-person" onClick={()=>setModal({action:'update',row})}>
            <span className="book-initial" aria-hidden="true">{Array.from(row.name || row.email)[0]?.toUpperCase()}</span>
            <span><strong><bdi>{row.name || row.email}</bdi></strong><small><bdi>{row.email}</bdi></small></span>
            <span><bdi>{row.label}</bdi><small>{providers[row.provider]}</small></span>
            <span>{row.editable ? <Icon name="chevron" size={16}/> : t.read}</span>
          </button>
        </div>)}
        {count < matches.length && <button className="book-more" onClick={()=>setCount(n=>n+50)}>{t.more}</button>}
      </section>
    </>}
    {modal && <Dialog cancel={t.cancel} title={modal.action === 'access' ? accessTitle : modal.action === 'books' ? t.title : editing && !editing.editable ? t.read : t[modal.action]} busy={busy} close={close}>
      {modal.action === 'books' ? <Panel {...props}/> : modal.action === 'access' ? <>
        <strong><bdi>{current.label}</bdi> · {providers[current.provider]} · <bdi>{props.keys.find(k=>k.id===current.api_key_id)?.label}</bdi></strong>
        <AccessButton book={current} locale={locale}/>
      </> : <>
      <form className="book-editor" onSubmit={submit}>
        {deleting ? <>
          <strong>{t.warning}</strong>
          <ul>{modal.rows.map(r=><li key={r.id}><bdi>{r.name}</bdi> · <bdi>{r.email}</bdi> · <bdi>{r.label}</bdi></li>)}</ul>
        </> : <>
          {editing ? <strong>{editing.label} · {providers[editing.provider]}</strong> :
            <label>{t.book}<select name="book" required defaultValue={writable.some(c=>c.id===book) ? book : writable[0]?.id}>
              {writable.map(c=><option key={c.id} value={c.id}>{c.label} · {providers[c.provider]}</option>)}
            </select></label>}
          <label>{t.name}<input name="name" defaultValue={editing?.name} required maxLength={200} readOnly={editing && !editing.editable}/></label>
          <label>{t.user}<input name="email" type="email" defaultValue={editing?.email} required maxLength={254} readOnly={editing && !editing.editable}/></label>
        </>}
        <div className="book-actions">
          {editing?.editable && <button type="button" className="book-danger" disabled={busy} onClick={()=>setModal({action:'delete',rows:[editing]})}>{t.delete}</button>}
          <button type="button" onClick={close} disabled={busy}>{t.cancel}</button>
          {(!editing || editing.editable) && <button type="submit" disabled={busy} className={deleting?'book-danger':'book-primary'}>
            {progress || (deleting ? t.delete+' · '+modal.rows.length : editing ? t.save : t.create)}
          </button>}
        </div>
      </form>
      {editing && current?.canEnable && <AccessButton book={current} locale={locale}/>}
      </>}
    </Dialog>}
  </main>;
}
