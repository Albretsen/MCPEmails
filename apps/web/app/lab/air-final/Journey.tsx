import Image from 'next/image';
import { headers } from 'next/headers';
import { countryFromHeaders } from '@/lib/acquisition-country.mjs';
import { APP_STORE_URL, GOOGLE_PLAY_URL, storesReach } from '@/lib/store-links.mjs';
import { copy } from './copy';
import { ReviewCarousel } from './ReviewCarousel';
import { routing } from '@/i18n/routing';
import { guides, resources, steps } from './guide';
import { Legal } from './Legal';
import sky from '../air/sky.webp';
import s from './journey.module.css';

export function Guide() {
  return <section className={s.guide} id="how">
    <figure className={s.trace}>
      <figcaption>Example · Finding an email</figcaption>
      <ol>
        <li><strong>You ask Claude</strong>“When did Nina need the quote?”</li>
        <li><strong>MCPEmails</strong>Checks read access and searches your Sales inbox for Nina’s message.</li>
        <li><strong>Your mail provider</strong>Returns the matching email to MCPEmails, which passes it to Claude.</li>
        <li><strong>Claude replies</strong>“Nina needs the quote by noon.”</li>
      </ol>
    </figure>
    <div>
      <h2 id="email-mcp-server">What is an <em>email MCP server?</em></h2>
      <p>An email MCP server connects AI apps to your inbox. MCPEmails is hosted, with no install, and links Gmail or Outlook to Claude, ChatGPT or Cursor. It also works with any supported IMAP mailbox, including email on your own domain.</p>
      <div className={s.steps}>
        {steps.map(([title, body, url, label], i) => <details key={title} open={i === 0} name="walkthrough">
          <summary><span>0{i+1}</span>{title}</summary>
          <p>{body}</p><a href={url}>{label} →</a>
        </details>)}
      </div>
    </div>
  </section>;
}

export function Letters() {
  return <ReviewCarousel/>;
}

export function Answers() {
  return <section className={s.answers} id="faq">
    <h2>Before you <em>connect.</em></h2>
    {copy.questions.map(([question,answer,label,url]) => <details key={question}>
      <summary>{question}</summary>
      <p>{answer} <a href={url}>{label} →</a></p>
    </details>)}
    <nav aria-label="Setup guides" className={s.guides}>
      <span>Setup guides</span>
      {guides.map(([url, label]) => <a key={url} href={url}>{label}</a>)}
    </nav>
  </section>;
}

export async function Landing() {
  const stores = storesReach(countryFromHeaders(await headers()));
  const shown = (url: string) => stores || (url !== APP_STORE_URL && url !== GOOGLE_PLAY_URL);
  return <>
    <section className={s.landing} style={{backgroundImage:'url('+sky.src+')'}}>
      <h2>What’s waiting <em>in your inbox?</em></h2>
      <a href="/signup">Connect my inbox <span aria-hidden>→</span></a>
    </section>
    <footer className={s.footer}>
      <div className={s.directory}>
        {Object.entries(resources).map(([title, links]) => <nav key={title} aria-label={title}>
          <h3>{title}</h3>
          {links.filter(([url]) => shown(url)).map(([url, label]) => <a href={url} key={url}>{label}</a>)}
        </nav>)}
      </div>
      <div className={s.locale}>
        <a href="/" className={s.brand}><Image src="/logo-mark.svg" alt="" width={34} height={34}/>MCPEmails</a>
        <nav aria-label="Languages">
          {routing.locales.map(code => <a key={code} lang={code} href={code === 'en' ? '/' : '/'+code}>
            {new Intl.DisplayNames([code], {type:'language'}).of(code)}
          </a>)}
        </nav>
      </div>
      <Legal compact/>
    </footer>
  </>;
}
