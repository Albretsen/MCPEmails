'use client'

import { useState } from 'react'
import { copy as c } from './copy'
import s from './relay.module.css'

function Arrow() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M2 10h15m-7-7 7 7-7 7" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

function Brand() {
  return <a className={s.brand} href="#top">{c.brand}</a>
}

function MailStack() {
  return (
    <svg aria-hidden="true" className={s.art} viewBox="0 0 640 590" fill="none">
      <defs>
        <pattern id="relay-screen" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r=".85" fill="#101218" />
        </pattern>
        <pattern id="relay-bars" width="24" height="24" patternUnits="userSpaceOnUse">
          <path d="M0 0h3v24H0zM5 0h1v24H5zM9 0h5v24H9zM16 0h2v24h-2zM20 0h1v24h-1z" fill="#101218" />
        </pattern>
      </defs>
      {[2, 1, 0].map(i => (
        <g key={i} transform={`translate(39 ${198 + i * 108}) matrix(.88 -.44 .86 .6 0 0)`}
          fill={['#fffef6', '#52edb2', '#ff9660'][i]} stroke="#101218" strokeWidth="2" strokeLinejoin="round">
          <rect x="-7" y="10" width="398" height="246" rx="10" fill="#101218" />
          <rect width="398" height="246" rx="10" />
          <path d="M1 238 180 86q19-16 38 0l179 152" />
          <path d="M1 8 180 173q20 17 38 0L397 8" fill="url(#relay-screen)" stroke="none" />
          <path d="M1 6 180 158q19 16 38 0L397 6" />
          <g stroke="none" fill="#101218">
            <rect x="274" y="197" width="100" height="24" fill="url(#relay-bars)" />
            <text x="30" y="217" fontFamily="Helvetica Neue,Arial,sans-serif" fontSize="23" fontWeight="700" letterSpacing="1">{c.envelopes[i].toUpperCase()}</text>
          </g>
          {i === 0 && (
            <g transform="translate(199 151)">
              <circle cy="4" r="49" fill="#101218" />
              <circle r="49" fill="#2547e5" />
              <path d="M14 15C4 27-16 20-16 4s21-25 29-12m2-5-4 22c-3 17 23 12 23-10 0-40-67-39-67 4 0 24 24 36 44 29" stroke="#fff" strokeWidth="7" strokeLinecap="round" fill="none" />
            </g>
          )}
        </g>
      ))}
    </svg>
  )
}

function Setup() {
  const [team, setTeam] = useState(false)
  const [count, setCount] = useState(2)
  const [app, setApp] = useState(0)
  const client = c.clients[app]
  const plan = team ? c.plans.team : count > 3 ? c.plans.pro : count > 1 ? c.plans.personal : c.plans.free
  const prompt = plan.prompt
    .replace('{scope}', count === 1 ? c.shared : c.multiple)
    .replace('{count}', String(count))
  return (
    <section id="setup" className={`${s.wrap} ${s.setup}`}>
      <div>
        <h2>{c.picker}</h2>
        <div role="group" aria-label={c.audience} className={s.toggle}>
          {c.modes.map((label, i) => (
            <button key={label} aria-pressed={team === !!i} onClick={() => setTeam(!!i)}>{label}</button>
          ))}
        </div>
        <div className={s.control}>
          <span>{c.count}</span>
          <div className={s.stepper}>
            <button aria-label={c.subtract} disabled={count === 1} onClick={() => setCount(count - 1)}>−</button>
            <output>{count}</output>
            <button aria-label={c.add} disabled={count === 10} onClick={() => setCount(count + 1)}>+</button>
          </div>
        </div>
        <label className={s.control}>
          <span>{c.client}</span>
          <select value={app} onChange={e => setApp(Number(e.target.value))}>
            {c.clients.map(({ name }, i) => <option value={i} key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <div className={s.sheet}>
        <div aria-live="polite">
          <div className={s.row}>
            <span className={s.label}>{c.recommended}</span>
            <a href="/pricing">{c.seePricing} <Arrow /></a>
          </div>
          <h3>{plan.name}</h3>
          <p>{plan.detail}</p>
          <div className={s.label}>{c.example} / {client.name}</div>
          <blockquote>“{prompt}”</blockquote>
        </div>
        <a className={s.action} href={client.key ? `/signup?client=${client.key}` : '/signup'}>{c.start} <Arrow /></a>
      </div>
    </section>
  )
}

export default function Relay() {
  return (
    <div className={s.root} id="top">
      <header className={`${s.wrap} ${s.header}`}>
        <Brand />
        <nav aria-label={c.nav}>
          <a href="#setup">{c.setup}</a>
          <a href="/pricing">{c.pricing}</a>
          <a href="/security">{c.security}</a>
          <a href="/docs">{c.docs}</a>
        </nav>
        <div className={s.account}>
          <a href="/login">{c.login}</a>
          <a className={s.action} href="/signup">{c.signup} <Arrow /></a>
        </div>
      </header>
      <main>
        <section className={s.hero}>
          <div className={`${s.wrap} ${s.grid}`}>
            <div className={s.lead}>
              <h1>{c.title[0]}<br />{c.title[1]}</h1>
              <p>{c.intro}</p>
              <a className={s.action} href="/signup">{c.cta}<Arrow /></a>
              <small>{c.free}</small>
            </div>
            <MailStack />
          </div>
        </section>
        <Setup />
        <section className={`${s.wrap} ${s.steps}`}>
          <div className={s.row}>
            <h2>{c.next}</h2>
            <a href="/docs/clients">{c.guide} <Arrow /></a>
          </div>
          <ol>
            {c.steps.map(([title, text], i) => (
              <li key={title}><span className={s.label}>0{i + 1}</span><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ol>
        </section>
      </main>
      <footer className={s.wrap}>
        <Brand />
        <nav aria-label={c.footer}>
          <a href="/pricing">{c.pricing}</a>
          <a href="/docs">{c.docs}</a>
          <a href="/security">{c.security}</a>
          <a href="/privacy">{c.privacy}</a>
        </nav>
      </footer>
    </div>
  )
}
