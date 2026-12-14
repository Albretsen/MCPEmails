'use client'

import { useState } from 'react'
import { copy as c } from './copy'
import Swallow from './Swallow'
import s from './post.module.css'

function Arrow() {
  return <svg aria-hidden="true" width="21" height="18" viewBox="0 0 21 18"><path d="M1 9h18m-7 -7 7 7 -7 7" fill="none" stroke="currentColor" strokeWidth="1.8"/></svg>
}

function Brand() {
  return <a className={s.brand} href="#top">{c.brand}</a>
}

export default function Post() {
  const [current, pick] = useState(0)
  const step = c.steps[current]
  return (
    <div id="top" className={s.post}>
      <header className={s.frame}>
        <Brand/>
        <nav>
          <a href="#example">{c.demo}</a>
          <a href="/docs/clients">{c.docs}</a>
          <a href="/pricing">{c.pricing}</a>
        </nav>
        <div className={s.actions}>
          <a href="/login">{c.login}</a>
          <a className={s.small} href="/signup">{c.signup}<Arrow/></a>
        </div>
      </header>
      <main>
        <section className={s.frame + ' ' + s.hero}>
          <div>
            <div className={s.label}>
              <svg width="33" height="22" viewBox="0 0 33 22" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="M0 16h33M5 20h23M2 10l5 2M7 4l3 5M16 0v6M25 4l-3 5M31 10l-5 2"/>
                <path d="M9 16a7.5 7.5 0 0 1 15 0" fill="currentColor"/>
              </svg>
              {c.label}
            </div>
            <h1>{c.headline[0]}<br/><i>{c.headline[1]}</i></h1>
            <p>{c.description}</p>
            <a className={s.cta} href="/signup">{c.connect}<Arrow/></a>
            <small>{c.free}</small>
          </div>
          <div className={s.art}><Swallow/></div>
        </section>
        <section className={s.example} id="example">
          <div className={s.frame + ' ' + s.spread}>
            <div>
              <div className={s.label}>{c.sample}</div>
              <h2>{c.demoTitle}</h2>
              <div className={s.options}>
                {c.steps.map(({label}, i) => (
                  <button key={label} aria-pressed={i === current} onClick={() => pick(i)}>
                    <span>0{i + 1}</span>{label}<Arrow/>
                  </button>
                ))}
              </div>
            </div>
            <article aria-live="polite" aria-atomic="true">
              <div className={s.ask}>“{step.prompt}”</div>
              <h3>{step.title}</h3>
              <p>{step.content}</p>
              <small>{step.source}</small>
            </article>
          </div>
        </section>
        <section className={s.frame + ' ' + s.details}>
          <div>
            <h2>{c.setup}</h2>
            <p>{c.setupCopy}</p>
            <a href="/docs/clients">{c.docs} <Arrow/></a>
          </div>
          <div>
            <h2>{c.paid}</h2>
            <p>{c.paidCopy}</p>
            <a href="/pricing">{c.pricing} <Arrow/></a>
          </div>
        </section>
      </main>
      <footer className={s.frame}>
        <Brand/>
        <a href="/pricing">{c.pricing}</a>
        <a href="/security">{c.security}</a>
        <a href="/privacy">{c.privacy}</a>
        <a href="/login">{c.login}</a>
      </footer>
    </div>
  )
}
