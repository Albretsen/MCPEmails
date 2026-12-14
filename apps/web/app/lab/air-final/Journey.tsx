import Image from 'next/image';
import { publishedReviews } from '../../../components/marketing/reviews.mjs';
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
      <h2>What is an <em>email MCP server?</em></h2>
      <p>It connects your AI assistant to your mailbox through the Model Context Protocol. With MCPEmails, you can search, draft and send from your own address in Claude, ChatGPT, Cursor or another MCP client.</p>
      <div id="features" className={s.steps}>
        {steps.map(([title, body, url, label], i) => <details key={title} open={i === 0} name="walkthrough">
          <summary><span>0{i+1}</span>{title}</summary>
          <p>{body}</p><a href={url}>{label} →</a>
        </details>)}
      </div>
    </div>
  </section>;
}

export function Letters() {
  return publishedReviews().map(review => <figure key={review.id} className={s.quote}>
    <p aria-label={review.rating+' out of 5 stars'}>{'★'.repeat(review.rating)}</p>
    <blockquote>“{review.body}”</blockquote>
    <figcaption><a href={review.url}>{review.author}</a> · {review.company}
      {review.sourceUrl && <> · <a href={review.sourceUrl}>Read review ↗</a></>}
    </figcaption>
  </figure>);
}

export function Answers({ faq }: { faq: {q:string; a:string}[] }) {
  return <section className={s.answers} id="faq">
    <div>
      <h2>Before you <em>connect.</em></h2>
      <p>Start with a guide for your app.</p>
      {guides.map(([url, label]) => <a key={url} href={url}>{label} →</a>)}
    </div>
    <div>
      {faq.map(({q,a}) => <details key={q}>
        <summary>{q}</summary>
        <p>{a.split(/(https:\/\/[^\s]+\w)/g).map((text, i) =>
          text.startsWith('https://') ? <a key={i} href={text}>{text}</a> : text)}</p>
      </details>)}
    </div>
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
