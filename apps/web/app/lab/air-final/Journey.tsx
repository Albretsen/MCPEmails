import Image from 'next/image';
import { copy } from './copy';
import { ReviewCarousel } from './ReviewCarousel';
import { routing } from '@/i18n/routing';
import { guides, resources, steps } from './guide';
import { Legal } from './Legal';
import letter from './letter.webp';
import sky from '../air/sky.webp';
import s from './journey.module.css';

export function Guide() {
  return <section className={s.guide} id="how">
    <Image src={letter} alt="" unoptimized />
    <div>
      <h2 id="email-mcp-server">What is an <em>email MCP server?</em></h2>
      <p>It connects your AI assistant to your mailbox through the Model Context Protocol. With MCPEmails, you can search, draft and send from your own address in Claude, ChatGPT, Cursor or another MCP client.</p>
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

export function Landing() {
  return <>
    <section className={s.landing} style={{backgroundImage:'url('+sky.src+')'}}>
      <h2>What’s waiting <em>in your inbox?</em></h2>
      <a href="/signup">Connect my inbox <span aria-hidden>→</span></a>
    </section>
    <footer className={s.footer}>
      <div className={s.directory}>
        {Object.entries(resources).map(([title, links]) => <nav key={title} aria-label={title}>
          <h3>{title}</h3>
          {links.map(([url, label]) => <a href={url} key={url}>{label}</a>)}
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
