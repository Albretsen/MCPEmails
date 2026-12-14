'use client'

import { useState } from 'react'
import { copy as c } from './copy'
import Circuit from './Circuit'
import s from './signal.module.css'

function Arrow({ up=false }: { up?: boolean }) {
  return <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d={up?"M3 13 13 3M4 3h9v9":"M1 8h13M8 2l6 6-6 6"}/></svg>
}

function Brand() {
  return <a href="#top" className={s.brand}><i/>{c.brand}</a>
}

function Connect() {
  return <a className={s.primary} href="/signup">{c.connect}<Arrow/></a>
}

function Demo() {
  const [selected, select] = useState(0)
  const [status, setStatus] = useState<'copy'|'copied'|'failed'>('copy')
  const current = c.examples[selected]
  async function copyPrompt(){
    try {
      await navigator.clipboard.writeText(current.prompt)
      setStatus('copied')
    } catch { setStatus('failed') }
  }
  return <section className={s.split}>
    <div>
      <div className={s.label}>{c.demo}</div>
      <h2>{c.demoTitle}</h2>
      <p>{c.demoLead}</p>
      <div className={s.tasks}>
        {c.examples.map(({label},i)=><button key={label} aria-pressed={selected===i} onClick={()=>{select(i); setStatus('copy')}}><span>0{i+1}</span>{label}<Arrow/></button>)}
      </div>
    </div>
    <div className={s.terminal}>
      <div className={s.bar}><i/><i/><i/><button onClick={copyPrompt}>{c[status]} <svg width="16" height="16" aria-hidden fill="none" stroke="currentColor"><rect x="5" y="5" width="9" height="9" rx="1"/><path d="M10 4V2H2v8h2"/></svg></button></div>
      <div key={selected} className={s.output} aria-live="polite">
        <div>{current.prompt}</div>
        <small>✓ {current.log}</small>
        <p>{current.result}</p>
        {current.items.map(([tag,line])=><div key={tag}><span>{tag}</span>{line}</div>)}
      </div>
    </div>
  </section>
}

function Client({index}:{index:number}){
  return <span><svg aria-hidden width="25" height="25" viewBox="0 0 24 24" fill="currentColor">
    {index===0 && Array.from({length:12},(_,i)=><path key={i} d="M11 12 10 1 12.5 .5 13 12Z" transform={`rotate(${i*30} 12 12)`}/>)}
    {index===1 && <g fill="none" stroke="currentColor" strokeWidth="2"><rect x="1.5" y="2" width="21" height="20" rx="7"/><path d="m6 8 4 4-4 4m6 0h6"/></g>}
    {index===2 && <path fillRule="evenodd" d="M12 0 23 6v12l-11 6-11-6V6Zm0 22V12L3 7Zm0-10L21 7H3Zm1 10 8-5V8Z"/>}
    {index===3 && Array.from({length:6},(_,i)=><path key={i} transform={`rotate(${i*60} 12 12)`} fill="none" stroke="currentColor" strokeWidth="1.7" d="M9 13.73V7l6-3.46A5.5 5.5 0 0 1 23 9" />)}
  </svg>{c.clients[index]}</span>
}

export default function Signal(){
  return <div id="top" className={s.root}>
    <header><div className={s.wrap}>
      <Brand/>
      <nav>{c.nav.map(([name,path])=><a key={path} href={path}>{name}</a>)}</nav>
      <a href="/login">{c.login}</a>
      <a href="/signup" className={s.start}>{c.start}<Arrow up/></a>
    </div></header>
    <main className={s.wrap}>
      <div className={s.hero}>
        <div className={s.art}><Circuit/></div>
        <div className={s.intro}>
          <div className={s.label}><b aria-hidden>&gt;_</b>{c.eyebrow}</div>
          <h1>{c.title[0]}<br/>{c.title[1]}<i/></h1>
          <p>{c.lead}</p>
          <div className={s.actions}><Connect/><a href="/docs">{c.docs}<Arrow up/></a></div>
          <small>{c.note}</small>
        </div>
      </div>
      <div className={s.clients}>{c.clients.map((name,i)=><Client index={i} key={name}/>)}<a href="/docs/clients">{c.all}<Arrow up/></a></div>
      <Demo/>
      <section className={s.split}>
        <div>
          <div className={s.label}>{c.safety}</div><h2>{c.safeTitle}</h2>
          <p>{c.safe}</p><a className={s.more} href="/docs/read-only-access">{c.access}<Arrow up/></a>
        </div>
        <div>
          <div className={s.label}>{c.setup}</div><h2>{c.setupTitle}</h2>
          {c.steps.map(([name,body],i)=><div key={name}><h3>0{i+1} / {name}</h3><p>{body}</p></div>)}
        </div>
      </section>
      <div className={s.end}>
        <p>{c.plans}</p>
        <div className={s.actions}><Connect/><a href="/pricing">{c.pricing}<Arrow/></a></div>
      </div>
    </main>
    <footer className={s.wrap}><Brand/>{c.footer.map(([label,href])=><a key={label} href={href}>{label}</a>)}</footer>
  </div>
}
