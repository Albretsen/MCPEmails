'use client';
import { useEffect, useRef, useState, useMemo } from 'react';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { Icon } from '../../../components/Primitives';
import { loadBooks, changeContact } from './directory-actions';
import { cards, filterRows, directoryRows } from './directory.mjs';
import { directoryCopy } from './directory-copy.mjs';
import {RefreshButton} from '../AccessFeedback';
import Access, {AccessUpdates,BookName,Mark} from './Access.jsx';
import {connectionCopy} from '../calendars/connection-copy.mjs';
import {guideCopy} from '../calendars/access-guide.mjs';
import {providers} from './policy.mjs';
import { copy } from './copy.mjs';
import Panel from './Panel';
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
    const opener = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      // React may have detached the dialog before native focus restoration.
      if (opener?.isConnected && document.activeElement === document.body) {
        opener.focus({preventScroll:true});
      }
    };
  },[]);
  useEffect(() => {
    // Switching from edit to delete removes the focused button. Keep the
    // keyboard in the dialog, away from the destructive submit action.
    const el = ref.current;
    if (!el.contains(document.activeElement)) el.querySelector('header button')?.focus();
  },[title]);
  return <dialog className="book-dialog" ref={ref} aria-labelledby="book-title"
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header><h2 id="book-title">{title}</h2><button type="button" aria-label={cancel} disabled={busy} onClick={close}><Icon name="x" size={18}/></button></header>
    {children}
  </dialog>;
}

function initials(row) {
  const parts=(row.name.trim() || row.email).split(/\s+/);
  return [parts[0],parts.length>1?parts.at(-1):''].map(word=>Array.from(word)[0]).join('').toUpperCase();
}

function FilterSelect(props) {
  return <span className="ct-filter-select">
    <select {...props}/>
    <Icon name="chevron" size={16}/>
  </span>;
}

function Portrait({row}) {
  return <span className="book-initial" data-tone={row.email.codePointAt(0)%5} aria-hidden="true">{initials(row)}</span>;
}

export default function Directory(initial) {
  const [changes,setChanges]=useState(null);
  const props=changes?.base===initial.connections ? changes.data : initial;
  function accessChanged(data,id) {
    const connections=data.connections.map(c=>c.id===id?{...c,saved:true}:c);
    setChanges({base:initial.connections,data:{...data,connections}});
    clear();
    close();
    reload();
  }
  const [requested,setRequested]=useState(null);
  const {review,status} = props;
  const locale = useAppLocale()?.locale;
  const t = {...copy(locale),...directoryCopy(locale)};
  if(props.contactWrites===false)t.needKey=t.readOnlyAccess;
  // Separate grants can point at the same named book. Distinguish their
  // targets in the directory, especially in create and delete dialogs.
  const connections=useMemo(()=>{
    const counts=new Map();
    for (const c of props.connections) counts.set(c.label,(counts.get(c.label) ?? 0)+1);
    return props.connections.map(c=>counts.get(c.label)>1
      ? {...c,label:c.label+' · '+(props.keys.find(k=>k.id===c.api_key_id)?.label ?? t.inactive)}
      : c);
  },[props.connections,props.keys,t.inactive]);
  const writable = connections.filter(c => c.editable && !c.disabled);
  const [view,setView]=useState('directory');
  const [data,setData] = useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const page=useRef(null);
  const position=useRef(0);
  const nextId=useRef(0);
  const focusAfter=useRef(null);
  const guide=guideCopy(locale);
  const sourceIds=JSON.stringify(connections.filter(c=>!c.disabled).map(c=>c.id));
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
  const reload = () => { setLoading(true); setRefresh(n=>n+1); };
  const close = () => {setError('');setModal(null);};
  function navigate(next,id) {
    if(view==='directory')position.current=page.current.scrollTop;
    if(id) {
      if(remote)setLoading(true);
      clear();setBook(id);setAccess('');setQuery('');setRemote(null);position.current=0;
    }
    setNotice('');
    setView(next);
    requestAnimationFrame(()=>{
      if(!page.current)return;
      page.current.scrollTop=next==='directory'?position.current:0;
      page.current.querySelector('h1')?.focus({preventScroll:true});
    });
  }

  useEffect(() => {
    let ignore=false;
    async function read() {
      const ids=JSON.parse(sourceIds);
      const results=[];
      setSelected(new Set());
      setData(null);
      for(let start=0;start<ids.length && !ignore;start+=3) {
        const group=ids.slice(start,start+3);
        const batch=await loadBooks(group,remote).catch(()=>[]);
        await Promise.all(group.map(async (id,index)=>{
          const result=await Promise.resolve(batch[index]).catch(()=>null) ?? {error:true,rows:[]};
          if(ignore)return;
          results[start+index]={...result,id,rows:result.rows.map((row,i)=>({...row,book:id,id:id+'-'+i}))};
          setData(results.filter(Boolean));
        }));
      }
      if(!ignore) {
        if(!ids.length)setData([]);
        setLoading(false);
      }
    }
    if(!review)read();
    return ()=>{ignore=true;};
  },[sourceIds,refresh,remote,review]);

  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>setNotice(''),3500);
    return ()=>clearTimeout(timer);
  },[notice]);

  useEffect(()=>{
    if(modal || !focusAfter.current)return;
    const el=focusAfter.current;
    focusAfter.current=null;
    (el.isConnected?el:page.current.querySelector('.book-toolbar input'))?.focus({preventScroll:true});
  },[modal]);

  const rows=useMemo(()=>directoryRows(data ?? [],book,access),[data,book,access]);
  const matches=useMemo(()=>filterRows(rows,query,book,access).sort((a,b)=>
    (reverse?-1:1)*(a.name || a.email).localeCompare(b.name || b.email,locale)),[rows,query,book,access,reverse,locale]);
  const picked=matches.filter(row=>selected.has(row.id));
  const byId=new Map(connections.map(c=>[c.id,c]));
  const partial=data?.filter(r=>r.partial || r.error).map(r=>byId.get(r.id)?.label);
  const all=!!matches.length && picked.length===matches.length;
  const shown=['reauthorized','editing','readOnly','accessError','unchanged','connected','disconnected','invalidVcf','reviewUnavailable','error','approved','rejected'].includes(status)?status:'';
  const editing=modal?.row;
  const current=byId.get(book) ?? (connections.length===1?connections[0]:null);
  const deleting=modal?.action==='delete';
  const detail=editing && byId.get(editing.book);
  const title=deleting?(modal.rows.length>1?t.deleteMany:t.deleteOne):editing?(editing.editable?t.editPerson:t.details):t.create;

  // Commit only provider-confirmed rows. Never reset pagination or replace
  // unrelated rows, including when a bulk operation stops part way through.
  async function submit(e) {
    e.preventDefault();
    if(busy)return;
    const form=new FormData(e.currentTarget);
    const targets=deleting?modal.rows:[editing];
    const after=deleting?undefined:{name:form.get('name').trim(),email:form.get('email').trim()};
    if(editing && editing.name===after.name && editing.email===after.email){close();return;}
    setError('');
    setNotice('');
    let saved=0;
    for(const row of targets) {
      setProgress((saved+1)+' / '+targets.length);
      const before=row && {name:row.name,email:row.email};
      const id=row?.book ?? form.get('book');
      const ok=await changeContact(id,modal.action,before,after).catch(()=>false);
      if(!ok)break;
      const created=!row && {...after,book:id,editable:true,id:id+'-local-'+nextId.current++};
      setData(prev=>prev.map(source=>source.id!==id?source:{...source,rows:
        created?[...source.rows,created]:deleting?source.rows.filter(r=>r.id!==row.id):
        source.rows.map(r=>r.id===row.id?{...r,...after}:r)}));
      if(row)setSelected(prev=>{const next=new Set(prev);next.delete(row.id);return next;});
      saved++;
    }
    setProgress('');
    if(saved!==targets.length) {
      if(deleting)setModal({...modal,rows:targets.slice(saved)});
      setError((saved?saved+' / '+targets.length+' · ':'')+t.failed);
      return;
    }
    if(deleting) {
      const list=[...page.current.querySelectorAll('.book-person')];
      const i=matches.findIndex(r=>r.id===targets[0].id);
      focusAfter.current=list[i+1] || list[i-1];
    }
    // Other grants on the same provider account may still show the old record.
    if (data?.some(source=>source.group && data.some(other=>other!==source && other.group===source.group))) reload();
    setNotice(t.done);
    close();
  }

  const needsKey=!props.keys.length && !connections.length;
  const directory=view==='directory';
  const showDirectory=directory || (needsKey && view==='books');
  const heading=review || directory?t.contacts:view==='setup'?t.addBook:view==='guide'?guide.summary:t.title;
  const keyLabel=c=>props.keys.find(k=>k.id===c.api_key_id)?.label ?? t.inactive;
  return <AccessUpdates.Provider value={accessChanged}><main className="page contact-page" ref={page}>
    <div className="ct-wrap" data-view={view}>
    {!directory && <button type="button" className="ct-link ct-back" onClick={()=>navigate(view==='books'?'directory':'books')}>
      ← {view==='books'?t.contacts:t.title}
    </button>}
    <div className="page-header">
      <h1 className="page-title" tabIndex={-1}>{heading}{directory && !review && data && <span className="ct-total">{rows.length}</span>}</h1>
      {!review && <div className="book-actions">
        {directory && <button onClick={()=>navigate('books')}><Icon name="users"/>{t.title}<span className="ct-count">{connections.length}</span></button>}
        {directory && !!writable.length && (!book || writable.some(c=>c.id===book)) && <button className="book-primary" disabled={loading} onClick={()=>setModal({action:'create'})}><Icon name="plus"/>{t.create}</button>}
        {view==='books' && <>
          <button className="ct-link" onClick={()=>navigate('guide')}>{guide.summary}</button>
          {!needsKey && <button className="book-primary" onClick={()=>navigate('setup')}><Icon name="plus"/>{t.addBook}</button>}
        </>}
      </div>}
    </div>
    {notice && <div className="ct-toast" role="status"><Icon name="check"/>{notice}</div>}
    {shown && !(view==='setup' && shown==='disconnected') && <p role={['error','accessError','invalidVcf','reviewUnavailable'].includes(shown)?'alert':'status'}>{t[shown]}</p>}
    {review || !showDirectory ? <Panel {...props} view={view}
      googleComingSoon={requested===initial.connections && props.googleComingSoon ? 'pending' : props.googleComingSoon}
      onRequested={()=>setRequested(initial.connections)} open={id=>navigate('directory',id)}/> : <>
    {!!props.pending?.length && <section className="book-actions">
      <strong>{managementCopy(locale).pending}</strong>
      {props.pending.map(item=><a key={item.id} href={'/dashboard/contacts?review='+item.id}>
        {copy(locale)[item.action]} · <bdi>{item.label}</bdi> · <bdi>{item.key}</bdi>
      </a>)}
    </section>}
    {!connections.length ?
      <section className="book-empty ct-card"><Icon name="users" size={32}/><h2>{needsKey?t.noKeys:t.empty}</h2>
        {needsKey ? <a href="/dashboard/keys">{connectionCopy(locale).refreshKey} →</a> :
          <button className="book-primary" onClick={()=>navigate('setup')}><Icon name="plus"/>{t.addBook}</button>}
      </section> : <>
      {current && <div className="ct-current"><Access key={current.revision || current.id} book={current} t={t} keyLabel={keyLabel(current)}/></div>}
      <div className="book-actions book-filters">
        <label><Icon name="search"/><input type="search" maxLength={100} placeholder={t.search} aria-label={t.search}
          value={query} onChange={e=>{clear();setQuery(e.target.value);if(remote){setLoading(true);setRemote(null);}}}/></label>
        {connections.length>1 && <FilterSelect aria-label={t.book} value={book} onChange={e=>{clear();setBook(e.target.value);if(remote){setLoading(true);setRemote(null);}}}>
          <option value="">{t.all}</option>
          {connections.map(c=><option key={c.id} value={c.id}>{c.label}{c.disabled?' · '+t.inactive:''}</option>)}
        </FilterSelect>}
        {(writable.length>0 || access) && <FilterSelect aria-label={t.access} value={access} onChange={e=>{clear();setAccess(e.target.value);}}>
          <option value="">{t.access}</option><option value="edit">{t.edit}</option><option value="read">{t.read}</option>
        </FilterSelect>}
        <RefreshButton busy={loading} onClick={reload} label={t.refresh} compact/>
      </div>
      {query.trim().length>=2 && !remote && data?.some(r=>r.directory && (!book || book===r.id)) &&
        <button onClick={()=>{clear();setLoading(true);setRemote({book,query:query.trim()});}}>{t.remote}</button>}
      {!!partial?.length && <p role="alert">{t.partial} · {partial.join(', ')}</p>}
      <section className="book-list ct-card" data-single={!!current} aria-busy={loading}>
        <div className="book-toolbar">
          <input type="checkbox" aria-label={t.select} disabled={loading || !matches.length} checked={all}
            ref={el=>{if(el)el.indeterminate=!!picked.length && !all;}}
            onChange={()=>setSelected(new Set(all?[]:matches.map(r=>r.id)))}/>
          {picked.length ? <div className="book-actions ct-bulk">
            <strong>{picked.length} {t.selected}</strong>
            <button className="ct-link" onClick={clear}>{t.clear}</button>
            <button onClick={()=>download(picked)}><Icon name="download"/>{t.export}</button>
            {picked.every(r=>r.editable) && <button className="book-danger" disabled={loading} onClick={()=>setModal({action:'delete',rows:picked})}><Icon name="trash"/>{t.delete}</button>}
          </div> : <div className="ct-columns">
            <button className="ct-link book-sort" onClick={()=>setReverse(!reverse)}>{t.name} {reverse?'↓':'↑'}</button>
            <span>{t.user}</span><span>{current?'':t.book}</span>
            <span role="status">{loading||matches.length===rows.length?null:matches.length}</span>
          </div>}
        </div>
        {loading && !data && <div className="ct-wait" role="status">{t.loading}</div>}
        {!loading && data && !matches.length && <div className="book-empty">{t.none}
          {(query || book || access) && <button onClick={()=>{clear();if(remote)setLoading(true);setQuery('');setBook('');setAccess('');setRemote(null);}}>{t.clear}</button>}
        </div>}
        {matches.slice(0,count).map(row=><div key={row.id} className="book-row" data-picked={selected.has(row.id)}>
          <input type="checkbox" aria-label={row.email+' · '+byId.get(row.book).label} checked={selected.has(row.id)} disabled={loading}
            onChange={()=>{const next=new Set(selected);if(!next.delete(row.id))next.add(row.id);setSelected(next);}}/>
          <button className="book-person" title={row.editable?t.editPerson:t.details} disabled={loading} onClick={()=>setModal({action:'update',row})}>
            <span className="ct-person"><Portrait row={row}/><strong><bdi>{row.name || row.email}</bdi></strong></span>
            <bdi className="ct-email" title={row.email}>{row.email}</bdi>
            <span className="ct-meta">{current?(row.editable?<span className="ct-edit">{t.editPerson}</span>:current.editable?t.read:null):<><Mark provider={byId.get(row.book).provider}/><bdi>{byId.get(row.book).label}</bdi>{!row.editable && <Icon name="eye" size={14}/>}</>}</span>
          </button>
          {row.editable ? <button type="button" className="ct-remove" title={t.deleteOne} aria-label={t.delete+' '+row.email} disabled={loading}
            onClick={()=>setModal({action:'delete',rows:[row]})}><Icon name="trash"/></button> : <span className="ct-spacer"/>}
        </div>)}
        {count<matches.length && <button className="book-more" onClick={()=>setCount(n=>n+50)}>{t.more}</button>}
      </section>
    </>}
    </>}
    </div>
    {modal && <Dialog cancel={t.cancel} title={title} busy={busy} close={close}>
      {editing && !editing.editable ? <div className="ct-read">
        <Portrait row={editing}/><strong>{editing.name}</strong><bdi>{editing.email}</bdi>
        {detail.canEnable ? <Access book={detail} keyLabel={keyLabel(detail)} t={t}/> :
          <><BookName book={detail}/><p>{detail.provider==='vcf'?t.snapshot:detail.editable?t.singleOnly:t.needKey}</p></>}
      </div> : <form className="book-editor" onSubmit={submit}>
        {deleting ? <>
          <ul>{modal.rows.map(r=><li key={r.id}><Portrait row={r}/><div><strong><bdi>{r.name || r.email}</bdi></strong><small><bdi>{r.email}</bdi> · <bdi>{byId.get(r.book).label}</bdi></small></div></li>)}</ul>
          <p>{t.warning}</p>
        </> : <>
          {editing ? <BookName book={detail}/> :
            <label>{t.book}<select name="book" required defaultValue={writable.some(c=>c.id===book)?book:writable[0]?.id}>
              {writable.map(c=><option key={c.id} value={c.id}>{c.label} · {providers[c.provider]}</option>)}
            </select></label>}
          <label>{t.name}<input name="name" defaultValue={editing?.name} required maxLength={200} disabled={busy}/></label>
          <label>{t.user}<input name="email" type="email" defaultValue={editing?.email} required maxLength={254} disabled={busy}/></label>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="book-actions">
          {editing && <button type="button" className="book-danger ct-link" disabled={busy} onClick={()=>{setError('');setModal({action:'delete',rows:[editing]});}}><Icon name="trash"/>{t.delete}</button>}
          <button type="button" onClick={close} disabled={busy}>{t.cancel}</button>
          <button type="submit" disabled={busy} className={deleting?'ct-destructive':'book-primary'}>
            {progress || (deleting?t.delete+(modal.rows.length>1?' · '+modal.rows.length:''):editing?t.save:t.create)}
          </button>
        </div>
      </form>}
    </Dialog>}
  </main></AccessUpdates.Provider>;
}
