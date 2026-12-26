'use client';

import { acquisitionFromLocation } from '@/lib/acquisition-context.mjs';
import { useSyncExternalStore, useState } from 'react';
import Image from 'next/image';
import { CLIENT_LOGOS } from '../../../components/dashboard/clientLogos';
import type { copy, examples } from './copy';

import { EuFlag } from '../../../components/marketing/EuFlag';
import { Sky } from './Sky';
import { Legal } from '../air-final/Legal';
import type { Motion } from '../air-final/options';
import s from './air.module.css';

type AirProps = { copy: typeof copy; examples: typeof examples };

const clients = [
  ['claude', 'Claude', '#cc5428'],
  ['chatgpt', 'ChatGPT', '#14191d'],
  ['cursor', 'Cursor', '#151b2a'],
  ['vscode', 'VS Code', '#137ec5'],
] as const;

function Arrow() {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 12h16m-7-7 7 7-7 7"/></svg>;
}

function Brand() {
  return <a className={s.brand} href="#top"><Image src="/logo-mark.svg" width={36} height={36} alt=""/>MCPEmails</a>;
}

const clientNames: Record<string, string> = {
  chatgpt: 'ChatGPT', chatgpt_directory: 'ChatGPT',
  claude: 'Claude', claude_directory: 'Claude',
  cursor: 'Cursor', cursor_directory: 'Cursor',
};

// Read only the current visit. No stored attribution or raw URL enters the demo.
const subscribe = () => () => {};
const defaultSource = () => 'direct';
function visitSource() {
  try {
    const referrer = document.referrer ? new URL(document.referrer) : null;
    return acquisitionFromLocation(new URL(window.location.href), referrer).source;
  } catch {
    return defaultSource();
  }
}

function Example({ copy: c, examples, launch }: AirProps & { launch: boolean }) {
  const source = useSyncExternalStore(subscribe, launch ? visitSource : defaultSource, defaultSource);
  const client = clientNames[source];
  const search = source.startsWith('organic_') || source === 'google_ads';
  const [selected, select] = useState(0);
  const example = examples[selected];
  const setup = client?.toLowerCase();
  let prompt = example.prompt;
  if (selected === 0 && search) prompt = 'Search my email for order #4821. What’s the new delivery date?';
  if (selected === 0 && client) prompt = 'Check my latest emails from the courier. Has Thursday’s delivery changed?';
  return <section id="examples" className={s.demo} aria-label={c.demo}>
    {launch && <p className={s.sample}>
      {client ? `Try asking ${client}` : search ? 'Search your inbox with AI' : 'Try an example'} · Sample inbox
    </p>}
    <div className={s.tabs}>
      {examples.map(({label}, i) => <button key={label} aria-pressed={i === selected} onClick={() => select(i)}>{label}</button>)}
    </div>
    <div id="preview" className={s.chat} aria-live="polite">
      <p className={s.prompt}>{prompt}</p>
      <div className={s.response}>
        <Image src="/logo-mark.svg" width={30} height={30} alt=""/>
        <div>
          <p>{example.reply}</p>
          <details key={selected}>
            <summary><span>{example.subject}<small>{example.source}</small></span></summary>
            <p>{example.detail}</p>
          </details>
        </div>
      </div>
      {setup && <a className={s.clientGuide} href={'/docs/' + setup}>Set up {client} →</a>}
    </div>
  </section>;
}

export default function Air({ copy: c, examples, motion = 'still', paused = false, launch = false, demo }: AirProps & {
  motion?: Motion; paused?: boolean; launch?: boolean; demo?: string;
}) {
  const [app, setApp] = useState<number | null>(null);
  const chosen = app === null ? null : clients[app];
  return <div id="top" className={s.air}>
    <div className={s.scene}>
      <Sky motion={motion} paused={paused}/>
      <header className={s.bar}>
        <Brand/>
        <nav>
          <a href={launch ? "#how" : "#setup"}>{c.setup}</a>
          <a href={launch ? "#pricing" : "/pricing"}>{c.pricing}</a>
          <a href="/docs">{c.docs}</a>
        </nav>
        <div><a href="/login">{c.login}</a><a className={s.start} href="/signup">{c.join}</a></div>
      </header>
      <div className={s.hero} data-launch={launch}>
        {launch && <a className={s.eu} href="/trust#region"><EuFlag/>{c.eu}</a>}
        <h1>{launch && <span className={s.category}>Hosted email MCP server</span>}{c.title}<br/><em>{c.emphasis}</em></h1>
        <p>{c.body}</p>
        <div className={s.actions}>
          <a className={s.cta} href="/signup">{c.start}<Arrow/></a>
          {launch && <a className={s.docs} href="/docs">Read the docs</a>}
        </div>
        <small>{c.free}</small>
        {launch && <a className={s.access} href="/docs/read-only-access">Start with read-only access →</a>}
      </div>
      <Example launch={launch} key={demo} copy={c} examples={examples}/>
    </div>
    <main id="setup" className={s.setup} data-launch={launch}>
      <h2>{c.choose}</h2>
      {!launch && <p>{c.intro}</p>}
      <div role="group" aria-label={c.tools} className={s.apps}>
        {clients.map(([id, name, color], i) => <button key={id} onClick={() => setApp(i)} aria-pressed={i === app}>
          <svg width="28" height="28" fill={color} viewBox={CLIENT_LOGOS[id].viewBox} aria-hidden><path d={CLIENT_LOGOS[id].d}/></svg>{name}
        </button>)}
        {demo && <a className={s.other} href="/docs/clients" aria-label="Other AI apps and setup guides"><span aria-hidden>•••</span>Other</a>}
      </div>
      {(!launch || chosen) && <a className={s.cta} href={chosen ? '/signup?client=' + chosen[0] : '/signup'}>{chosen ? c.with + ' ' + chosen[1] : c.join}<Arrow/></a>}
      {demo ? <a className={s.more} href="/connect">Find your email provider</a> : <a className={s.more} href="/docs/clients">{c.more}</a>}
      {!launch && <div className={s.questions}>
        {c.questions.map(([question, answer, label, url]) => <details key={question}>
          <summary>{question}</summary>
          <p>{answer}</p><a href={url}>{label} →</a>
        </details>)}
      </div>}
    </main>
    {!launch && <footer className={s.bar + (demo ? " " + s.compact : "")}>
      <Brand/><div><a href="/pricing">{c.pricing}</a><a href="/security">{c.security}</a><a href="/privacy">{c.privacy}</a></div>
    </footer>}
    {demo && !launch && <Legal compact/>}
  </div>;
}
