'use client';

import Wordmark from '../Wordmark';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { MBtn, MIcon } from '../MarketingPrimitives';
import { EuFlag } from './EuFlag';
import { CHINA_CLIENT_BRANDS, CLIENT_LOGOS, MCP_CLIENT_BRANDS } from '../dashboard/clientLogos';
import {
  REVIEWS, REVIEW_SOURCES, featuredReview, initialsOf, reviewSourceUrl, reviewsAreListed, reviewSummary, reviewText,
} from './reviews.mjs';
import { pricingUpgradeHref } from '@/lib/billing/upgrade-intent.mjs';
import { FREE_ACTION_ALLOWANCE, PLANS as CATALOGUE } from '@/lib/stripe/plans';
import { formatUsdCopy } from '@/lib/stripe/annual-offer';
import { eurCentsFor, formatMoneyCents } from '@/lib/stripe/eur-prices';
import { CheckoutReassurance } from '../CheckoutReassurance';
import { withReadingLang } from '@/i18n/reading-lang.mjs';
import { routing } from '@/i18n/routing';
import { withClientIntent } from '@/lib/connect/intent-carry.mjs';
import { AI_CLIENT_NAMES, orderClients, signupClientParam } from '@/lib/clients/preferred.mjs';
import { chipClientLabel } from '@/lib/onboarding/clients.mjs';
import { usePreferredClient } from './PreferredClient';
import { languageSwitcherLinks } from '@/i18n/language-switcher.mjs';
import { languageTag } from '@/i18n/locale-policy.mjs';
import { CHATGPT_DIRECTORY_LISTING_URL, splitOnListingUrl } from '@/lib/connect/chatgpt.mjs';
import { professionFooter, teamFooter } from '@/lib/personas/team-footer.mjs';
import { StoreLinks } from './StoreLinks';
import { PhoneAlertExample } from './PhoneAlertExample';
import { invoiceFooter } from '@/lib/invoices/landing.mjs';
import { footerProviders, footerGuides, footerLeadProviders } from '@/lib/connect/footer-providers.mjs';
import { isKey } from '@/lib/keyboard.mjs';
import { fillNames } from '@/lib/connect/display-name.mjs';
import { diagramApps, leadBrands, localAppName } from '@/lib/connect/locale-leads.mjs';

// Rich-text tag handlers shared across sections (inline code + bold).
const RICH = {
  code: (chunks) => <code className="t-code-inline">{chunks}</code>,
  b: (chunks) => <strong>{chunks}</strong>,
};

/**
 * /signup in the page's language, plus `?client=` when the visitor came from
 * an AI assistant (src/lib/clients/preferred.mjs), so the onboarding chip
 * starts on it. Without one it is exactly withReadingLang('/signup', locale).
 */
export function useSignupHref() {
  const locale = useLocale();
  const preferred = usePreferredClient();
  return withClientIntent(withReadingLang('/signup', locale), signupClientParam(preferred));
}

/**
 * @param {{ onSignIn?: () => void, onGetStarted?: () => void, user?: { email: string } | null, minimal?: boolean, authRedirect?: string }} props
 *   `minimal` renders the logo only: no links, no sign-up or sign-in buttons,
 *   no mobile menu. Used by /cancel, where nothing may pull the customer away
 *   from ending the contract (§312k BGB). The language switcher stays in the
 *   footer.
 */
export function Nav({ onSignIn, onGetStarted, user, minimal = false, authRedirect }) {
  if (minimal) return <MinimalNav />;
  return <FullNav onSignIn={onSignIn} onGetStarted={onGetStarted} user={user} authRedirect={authRedirect} />;
}

function MinimalNav() {
  return (
    <header className="nav">
      <div className="container nav-row">
        <Link className="brand" href="/"><Wordmark /></Link>
      </div>
    </header>
  );
}

function FullNav({ onSignIn, onGetStarted, user, authRedirect }) {
  const t = useTranslations('home');
  const tc = useTranslations('compare');
  // /signup and /login are not localized by URL: say which language this page
  // was in, so the form and the dashboard after it open in that language.
  const locale = useLocale();
  const defaultSignupHref = useSignupHref();
  const authSuffix = authRedirect ? `?redirect=${encodeURIComponent(authRedirect)}` : '';
  const signupHref = authRedirect ? withReadingLang(`/signup${authSuffix}`, locale) : defaultSignupHref;
  const loginHref = withReadingLang(`/login${authSuffix}`, locale);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuId = 'mobile-nav-menu';

  // Close on Escape key
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e) => {
      if (isKey(e, 'Escape')) setMobileOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen]);

  const closeMenu = useCallback(() => setMobileOpen(false), []);

  return (
    <header className="nav">
      <div className="container nav-row">
        <Link className="brand" href="/" onClick={closeMenu}><Wordmark /></Link>
        {/* Compare and Self-host live in the mobile menu and the footer: with
            them the row needs about 1240 px in French, wider than the container. */}
        <nav className="nav-links" aria-label={t('nav.primaryNav')}>
          <Link href="/#features">{t('nav.features')}</Link>
          <Link href="/#how">{t('nav.how')}</Link>
          <Link href="/pricing">{t('nav.pricing')}</Link>
          <Link href="/docs">{t('nav.docs')}</Link>
          <Link href="/blog">{t('nav.blog')}</Link>
        </nav>
        <div className="nav-grow" />
        <div className="nav-cta">
          {user ? (
            <>
              <span className="nav-signed-in" title={user.email}>{user.email}</span>
              <a className="btn btn-primary" href="/dashboard">{t('nav.dashboard')}</a>
            </>
          ) : (
            <>
              <a className="btn btn-ghost" onClick={onSignIn} href={loginHref}>{t('nav.signIn')}</a>
              <a className="btn btn-primary" onClick={onGetStarted} href={signupHref}>{t('nav.getStarted')}</a>
            </>
          )}
        </div>

        {/* Hamburger button — visible only on mobile (≤767px via CSS) */}
        <button
          className="nav-hamburger"
          aria-label={mobileOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          aria-expanded={mobileOpen}
          aria-controls={menuId}
          onClick={() => setMobileOpen(o => !o)}
        >
          {/* Three-line / X icon drawn with CSS */}
          <span className={'nav-hamburger-icon' + (mobileOpen ? ' open' : '')} aria-hidden="true">
            <span /><span /><span />
          </span>
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="nav-mobile-menu" id={menuId} role="dialog" aria-label={t('nav.menuDialog')}>
          <nav aria-label={t('nav.mobileNav')}>
            <Link href="/#features" onClick={closeMenu}>{t('nav.features')}</Link>
            <Link href="/#how" onClick={closeMenu}>{t('nav.how')}</Link>
            <Link href="/pricing" onClick={closeMenu}>{t('nav.pricing')}</Link>
            <Link href="/native-connectors-vs-mcp" onClick={closeMenu}>{tc('links.compare')}</Link>
            <Link href="/docs" onClick={closeMenu}>{t('nav.docs')}</Link>
            <Link href="/self-hosting" onClick={closeMenu}>{t('nav.selfHost')}</Link>
            <Link href="/blog" onClick={closeMenu}>{t('nav.blog')}</Link>
          </nav>
          <div className="nav-mobile-cta">
            {user ? (
              <a className="btn btn-primary" href="/dashboard" onClick={closeMenu}>{t('nav.dashboard')}</a>
            ) : (
              <>
                <a className="btn btn-ghost" href={loginHref} onClick={() => { onSignIn?.(); closeMenu(); }}>{t('nav.signIn')}</a>
                <a className="btn btn-primary" href={signupHref} onClick={() => { onGetStarted?.(); closeMenu(); }}>{t('nav.getStarted')}</a>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

/* ============== HERO ============== */

export function HeroTextBlock({ onGetStarted }) {
  const t = useTranslations('home');
  const signupHref = useSignupHref();
  return (
    <div>
      {/* The card behind the link says what this covers and what it does not. */}
      <Link className="eu-badge" href="/trust#region"><EuFlag/>{t('hero.euBadge')}</Link>
      {/* Include the product category in the accessible heading. */}
      <h1 className="h1" style={{ marginTop: 0 }}>
        <span className="h1-kicker">{t('hero.eyebrow')}</span>{' '}
        {t.rich('hero.title', { accent: (chunks) => <span className="accent">{chunks}</span> })}
      </h1>
      <p className="lead">{t('hero.lead')}</p>
      <div className="hero-cta">
        <MBtn variant="primary" size="lg" icon="arrow" href={signupHref} onClick={onGetStarted}>{t('hero.ctaPrimary')}</MBtn>
        <Link className="btn btn-secondary btn-lg" href="/docs">{t('hero.ctaSecondary')}</Link>
      </div>
      <div className="hero-meta">
        <span className="item"><MIcon name="check" size={14} color="var(--mint-600)"/> {t('hero.metaFreeInbox')}</span>
        <span className="item"><MIcon name="check" size={14} color="var(--mint-600)"/> {t('hero.metaActions', { count: FREE_ACTION_ALLOWANCE })}</span>
        <span className="item"><MIcon name="check" size={14} color="var(--mint-600)"/> {t('hero.metaNoCard')}</span>
      </div>
      <p className="hero-business-line">
        {t.rich('hero.businessLine', {
          business: (chunks) => <Link href="/for/business">{chunks}</Link>,
        })}
      </p>
    </div>
  );
}

/* Variant A: Endpoint + client-tabbed code snippet (developer mockup, untranslated) */
const EndpointSyntax = React.lazy(() => import('../Syntax'));
export function HeroEndpointCard() {
  const [client, setClient] = useState("oauth");
  const [copied, setCopied] = useState(false);
  const url = "https://mcpemails.com/api/mcp";
  const copyUrl = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) navigator.clipboard.writeText(url);
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  const snippets = {
    oauth: `# OAuth-capable clients (claude.ai, Claude Desktop, Cursor…)
# Paste the URL, click Connect, authorize. No API key needed.

https://mcpemails.com/api/mcp`,
    claude: `{
  "mcpServers": {
    "mcpemails": {
      "url": "https://mcpemails.com/api/mcp",
      "auth": { "type": "bearer", "token": "mcpe_••••" }
    }
  }
}`,
    cursor: `{
  "mcp": {
    "servers": {
      "mcpemails": {
        "url": "https://mcpemails.com/api/mcp",
        "bearer": "mcpe_••••"
      }
    }
  }
}`,
    n8n: `# n8n MCP node
URL:    https://mcpemails.com/api/mcp
Auth:   Bearer
Token:  mcpe_••••`,
  };
  const paths = {
    oauth:  "claude.ai · Claude Desktop · Cursor · OAuth",
    claude: "~/.claude/mcp.json (API key fallback)",
    cursor: "~/.cursor/config.json",
    n8n:    "n8n · MCP credentials",
  };

  return (
    <div className="hero-card endpoint-card">
      <div className="endpoint-label">
        <span>Your MCP endpoint</span>
        <span className="endpoint-pill"><span className="d"/>3 inboxes connected</span>
      </div>
      <div className="endpoint-url">
        <span className="scheme">https://</span><span className="host">mcpemails.com</span><span className="path-seg">/api/mcp</span>
        <button className="copy-btn" onClick={copyUrl} aria-label="Copy URL">
          {copied
            ? <><MIcon name="check" size={13} color="var(--mint-700)"/> Copied</>
            : <><MIcon name="mail" size={13} color="var(--fg-2)"/> Copy</>}
        </button>
      </div>
      <div className="endpoint-divider"><span>Paste it into any MCP client</span></div>
      <div className="client-tabs">
        {[
          { k: "oauth",  l: "OAuth" },
          { k: "claude", l: "API key (Desktop)" },
          { k: "cursor", l: "Cursor" },
          { k: "n8n",    l: "n8n" },
        ].map(c => (
          <button key={c.k}
                  className={"client-tab" + (client === c.k ? " active" : "")}
                  onClick={() => setClient(c.k)}>{c.l}</button>
        ))}
      </div>
      <div className="code-bar">
        <div className="dots"><span/><span/><span/></div>
        <span className="path">{paths[client]}</span>
        <span className="pill"><span className="d"/>Live</span>
      </div>
      <pre className="code">
        {client === 'claude' || client === 'cursor' ? (
          <React.Suspense fallback={snippets[client]}>
            <EndpointSyntax code={snippets[client]} language="json" />
          </React.Suspense>
        ) : snippets[client]}
      </pre>
    </div>
  );
}

/* Variant B: Agent -> MCPEmails -> Provider pipe diagram (canonical, default hero) */
/**
 * "Claude · Cursor · VS Code · ChatGPT · any MCP client", with the visitor's
 * own assistant moved (or added) to the front. The names are product names and
 * the same in every locale, except where the language leads with its own apps
 * (locale-leads.mjs); the translated tail is the last segment of the message,
 * so elsewhere the default order renders the message exactly as written.
 */
export function agentSubLine(message, preferred, locale) {
  const parts = message.split(' · ');
  if (parts.length < 2) return message;
  const tail = parts.pop();
  const apps = diagramApps(parts, locale);
  const name = preferred ? localAppName(AI_CLIENT_NAMES[preferred], locale) : null;
  let names = apps;
  if (name) names = apps.includes(name) ? orderClients(apps, name) : [name, ...apps];
  return [...names, tail].join(' · ');
}

export function HeroPipeDiagram() {
  const t = useTranslations('home');
  const locale = useLocale();
  const preferred = usePreferredClient();
  return (
    <div className="pipe-diagram">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
          <span style={{ width: 7, height: 7, borderRadius: 999, background: "var(--mint-500)", boxShadow: "0 0 0 2px rgba(31,203,139,0.2)" }}/>
          <span style={{ fontFamily: "var(--font-sans)", fontSize: 11, fontWeight: 500, color: "var(--fg-3)", letterSpacing: "0.04em", textTransform: "uppercase", whiteSpace: "nowrap" }}>{t('hero.pipe.flow')}</span>
        </div>
        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, color: "var(--fg-4)" }}>t+0ms → t+312ms</span>
      </div>

      <div className="pipe-row" style={{ marginTop: 6 }}>
        <div className="pipe-node">
          <MIcon name="cpu" size={22} color="var(--fg-2)"/>
          <div className="h">{t('hero.pipe.agent')}</div>
          <div className="s">{agentSubLine(t('hero.pipe.agentSub'), preferred, locale)}</div>
        </div>
        <div className="pipe-arrow-wrap">
          <span className="pipe-tag">MCP</span>
          <div className="pipe-arrow"/>
        </div>
        <div className="pipe-node brand">
          <MIcon name="server" size={22} color="#fff"/>
          <div className="h">MCPEmails</div>
          <div className="s">{t('hero.pipe.serverSub')}</div>
        </div>
        <div className="pipe-arrow-wrap">
          {/*
            Was "JMAP". Fastmail runs through the shared IMAP/SMTP path
            (mcp-server/index.ts:7127-7129) and JMAP survives only in doc
            comments, so the tag named a transport we do not speak.
          */}
          <span className="pipe-tag">IMAP</span>
          <div className="pipe-arrow"/>
        </div>
        <div className="pipe-node">
          <MIcon name="mail" size={22} color="var(--fg-2)"/>
          <div className="h">{t('hero.pipe.provider')}</div>
          <div className="s">{t('hero.pipe.providerSub')}</div>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <div className="code-bar" style={{ paddingTop: 0, paddingBottom: 8, marginBottom: 10, borderBottom: "1px solid var(--border-1)" }}>
          <div className="dots"><span/><span/><span/></div>
          <span className="path">live · t+12ms</span>
          <span className="pill"><span className="d"/>inbox_list()</span>
        </div>
        <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, lineHeight: 1.7, color: "var(--fg-2)" }}>
          <div><span style={{ color: "var(--cobalt-700)" }}>→</span> {t('hero.pipe.logCalls')} <span style={{ color: "var(--mint-700)" }}>inbox_list</span>()</div>
          <div><span style={{ color: "var(--fg-3)" }}>·</span> {t('hero.pipe.logReturns')}</div>
          <div><span style={{ color: "var(--cobalt-700)" }}>→</span> {t('hero.pipe.logCalls')} <span style={{ color: "var(--mint-700)" }}>email_read</span>(action=<span style={{ color: "var(--amber-700)" }}>&quot;list&quot;</span> · inbox_id=<span style={{ color: "var(--amber-700)" }}>&quot;3f7a…&quot;</span>)</div>
          <div><span style={{ color: "var(--fg-3)" }}>·</span> {t('hero.pipe.logFetches')}</div>
          <div><span style={{ color: "var(--mint-700)" }}>←</span> {t('hero.pipe.logResult')} · <span style={{ color: "var(--fg-3)" }}>{t('hero.pipe.logNothing')}</span></div>
        </div>
      </div>

      <div className="pipe-legend">
        <span className="li"><span className="swatch"/> {t('hero.pipe.legendPipe')}</span>
        <span className="li"><span className="swatch mint"/> {t('hero.pipe.legendLive')}</span>
        <span className="li"><span className="swatch gray"/> {t('hero.pipe.legendData')}</span>
      </div>
    </div>
  );
}

/* Variant C: Live MCP terminal showing tool calls firing (developer mockup, untranslated) */
export function HeroMcpTerminal() {
  const fullLog = React.useMemo(() => [
    { ts: "14:02:16", arrow: "→", tool: "inbox_list",    args: "",                                ok: "2 inboxes", ms: "84ms"  },
    { ts: "14:02:18", arrow: "→", tool: "email_read",    args: "action=list · inbox_id=3f7a",     ok: "20 msgs",   ms: "182ms" },
    { ts: "14:02:21", arrow: "→", tool: "email_read",    args: "action=read · uid=4821",          ok: "1.2kb",     ms: "97ms"  },
    { ts: "14:02:23", arrow: "→", tool: "email_read",    args: "action=search · from:stripe",     ok: "3 hits",    ms: "238ms" },
    { ts: "14:02:25", arrow: "→", tool: "email_compose", args: "action=reply · uid=4821",         ok: "queued",    ms: "311ms" },
    { ts: "14:02:28", arrow: "→", tool: "email_compose", args: "action=send · to=eng@team.io",    ok: "sent",      ms: "428ms" },
  ], []);
  const [shown, setShown] = useState(2);
  React.useEffect(() => {
    if (shown >= fullLog.length) {
      const t = setTimeout(() => setShown(2), 2200);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setShown(s => s + 1), 1100);
    return () => clearTimeout(t);
  }, [shown, fullLog.length]);

  return (
    <div className="mcp-terminal">
      <div className="term-bar">
        <div className="dots"><span/><span/><span/></div>
        <span className="title">MCPEmails · live tool log</span>
        <span className="pill"><span className="d"/>connected</span>
      </div>
      <div className="term-body">
        {fullLog.slice(0, shown).map((l, i) => (
          <div className="term-line" key={i} style={{ opacity: i === shown - 1 ? 0 : 1, animation: i === shown - 1 ? "fadein 360ms forwards" : "none" }}>
            <span className="ts">{l.ts}</span>
            <span className="arrow">{l.arrow}</span>
            <span className="tool">{l.tool}</span>
            <span className="meta">({l.args})</span>
            <span className="ok">✓ {l.ok} · {l.ms}</span>
          </div>
        ))}
        <div className="term-line">
          <span className="ts">{"14:02:" + String(33 + shown).padStart(2,"0")}</span>
          <span className="arrow">$</span>
          <span style={{ color: "rgba(255,255,255,0.6)" }}>awaiting next agent call</span>
          <span className="term-cursor"/>
        </div>
      </div>
      <style>{`@keyframes fadein { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }`}</style>
    </div>
  );
}

export function Hero({ variant, onGetStarted }) {
  const right =
    variant === "endpoint" ? <HeroEndpointCard/> :
    variant === "terminal" ? <HeroMcpTerminal/> :
    <HeroPipeDiagram/>;
  return (
    <section className="hero">
      <div className="container hero-grid">
        <HeroTextBlock onGetStarted={onGetStarted}/>
        {right}
      </div>
    </section>
  );
}

/* ============== TRUSTED ============== */
/** The id of a logo's shape. Two keys can share one logo, and then share the id. */
const logoId = (logo) => `marquee-${Object.keys(CLIENT_LOGOS).find((key) => CLIENT_LOGOS[key] === CLIENT_LOGOS[logo])}`;

/**
 * The shape of every logo in the strip, once. The strip repeats its apps to
 * fill a wide screen and to loop, and a logo is one to two kilobytes: drawn in
 * full each time they were 75 KB of the page. Each copy is now a reference.
 */
function MarqueeLogos({ brands }) {
  const shapes = new Map(brands.filter((b) => CLIENT_LOGOS[b.logo]).map((b) => [logoId(b.logo), CLIENT_LOGOS[b.logo]]));
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        {[...shapes].map(([id, g]) => <path key={id} id={id} d={g.d} fillRule={g.fillRule} />)}
      </defs>
    </svg>
  );
}

function MarqueeItem({ name, logo, color }) {
  const g = CLIENT_LOGOS[logo];
  return (
    <span className="marquee-item">
      <span className="marquee-logo" style={{ background: color }}>
        {g && (
          <svg viewBox={g.viewBox} width="17" height="17" fill="#fff" aria-hidden="true">
            <use href={`#${logoId(logo)}`} />
          </svg>
        )}
        {!g && <span aria-hidden="true" style={{ color: '#fff', fontSize: 15, fontWeight: 600, lineHeight: 1 }}>{name[0]}</span>}
      </span>
      {name}
    </span>
  );
}

/**
 * The strip's apps: ChatGPT and Claude, then the other assistants and the
 * coding tools. On the Chinese site the Chinese assistants come third. The
 * visitor's own assistant (a /docs slug) moves to the front, and joins the
 * strip when it is a Chinese one on another language's site.
 */
export function marqueeBrands(preferred, locale = 'en') {
  const china = CHINA_CLIENT_BRANDS.map((b) => ({ ...b, name: chipClientLabel(b.id, locale) }));
  const brands = locale === 'zh'
    ? [...MCP_CLIENT_BRANDS.slice(0, 2), ...china, ...MCP_CLIENT_BRANDS.slice(2)]
    : [...china.filter((b) => b.id === preferred), ...MCP_CLIENT_BRANDS];
  return orderClients(brands, preferred, (b) => b.id);
}

/** Items that make one segment of the strip wider than an ultra-wide screen. */
const SEGMENT_ITEMS = 39;

export function Trusted() {
  const t = useTranslations('home');
  const brands = marqueeBrands(usePreferredClient(), useLocale());
  // Repeat the list so a single segment always overflows even ultra-wide screens,
  // then duplicate that segment so the track loops seamlessly under translateX(-50%).
  const row = leadBrands(brands, useLocale(), usePreferredClient());
  const segment = Array(Math.ceil(SEGMENT_ITEMS / row.length)).fill(row).flat();
  const loop = [...segment, ...segment];
  return (
    <section className="trusted">
      <div className="container">
        <span className="trusted-label">{t('trusted.label')}</span>
      </div>
      <div className="marquee">
        <MarqueeLogos brands={row} />
        <div className="marquee-track">
          {loop.map((c, i) => (
            <MarqueeItem key={i} name={c.name} logo={c.logo} color={c.color} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============== WHAT IS AN EMAIL MCP SERVER ============== */
/** The link text of an app's setup guide, for a language that leads with its own apps. */
const APP_GUIDE_LINK = { zh: '{app} 连接邮箱' };

/**
 * The direct answer to the query the page is found for. Two short paragraphs
 * and three crawlable links, in server-rendered text: until this block the
 * phrase "email MCP server" appeared in the body only as a footer link label.
 *
 * It sits after the client marquee and so below the hero and the proof bar.
 */
export function WhatIs({ appGuides = [] }) {
  const t = useTranslations('home');
  const locale = useLocale();
  // /best-email-mcp-servers is English only and 404s elsewhere, same as the
  // footer link to it.
  const isEnglish = locale === 'en';
  // A ChatGPT visitor gets the ChatGPT guide first; everyone else the default.
  const guides = orderClients([
    { client: 'claude', href: '/blog/connect-claude-to-email', key: 'guideClaude' },
    { client: 'chatgpt', href: '/blog/connect-chatgpt-to-email', key: 'guideChatgpt' },
    { client: 'imap', href: '/blog/claude-imap-connector', key: 'guideImap' },
  ], usePreferredClient(), (g) => g.client);
  return (
    <section className="whatis" id="email-mcp-server">
      <div className="container">
        <h2>{t('whatIs.title')}</h2>
        <p>{t('whatIs.p1')}</p>
        <p>{t('whatIs.p2')}</p>
        <p className="whatis-links">
          {/* The mailboxes the language leads with (locale-leads.mjs), if any. */}
          {footerLeadProviders(locale).map((p) => <Link key={p.slug} href={`/connect/${p.slug}`}>{p.label}</Link>)}
          <Link href="/connect/imap">{t('whatIs.linkImap')}</Link>
          <Link href="/for/business">{t('whatIs.linkBusiness')}</Link>
          <Link href="/connect">{t('whatIs.linkProviders')}</Link>
          {isEnglish && (
            <Link href="/best-email-mcp-servers">Best email MCP servers compared</Link>
          )}
        </p>
        {/*
          The setup guides search sends people to, which the home page did not
          link at all until 2026-10-20. /blog/connect-claude-to-email turns
          more of its signups into payers than any provider page. All three
          posts are translated into every locale, so the Link stays in-locale.
        */}
        <p className="whatis-links">
          {footerGuides(locale).filter((g) => g.label).map((g) => <Link key={g.slug} href={g.href}>{g.label}</Link>)}
          {guides.map((g) => <Link key={g.href} href={g.href}>{t(`whatIs.${g.key}`)}</Link>)}
        </p>
        {/* The AI apps the language leads with, as far as their guides exist
            (the route picks them, the registry is too big for this bundle). */}
        {appGuides.length > 0 && (
          <p className="whatis-links">
            {appGuides.map((g) => <Link key={g.slug} href={g.href}>{fillNames(APP_GUIDE_LINK[locale], { app: g.name })}</Link>)}
          </p>
        )}
      </div>
    </section>
  );
}

/* ============== FEATURES ============== */
export function Features() {
  const locale = useLocale();
  const t = useTranslations('home');
  const tags = ['Scope', 'Storage', 'Sending', 'Providers', 'Access', 'Security'];
  return (
    <section className="section principles" id="features">
      <div className="container">
        <div className="section-head principles-head">
          <div className="eye-label">{t('features.eyebrow')}</div>
          <h2>{t('features.titleLine1')}<br/>{t('features.titleLine2')}</h2>
          <p className="sub">{t('features.sub')}</p>
        </div>
        <ol className="principle-list">
          {tags.map((tag, i) => (
            <li className="principle" key={i}>
              <div className="p-num">
                <span className="n">{String(i + 1).padStart(2, '0')}</span>
                <span className="t">{t(`features.items.${i}.tag`)}</span>
              </div>
              <div className="p-body">
                <h3>{t(`features.items.${i}.h`)}</h3>
                <p>{t.rich(`features.items.${i}.p`, RICH)}</p>
                {tag === 'Sending' && <PhoneAlertExample locale={locale} />}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ============== DASHBOARD PREVIEW ============== */
/** The mailbox names in the mockup. A language with its own lead mailboxes shows those. */
const MOCK_INBOXES = {
  en: ['work-gmail', 'ops-fastmail', 'support-imap'],
  zh: ['work-exmail', 'ops-qq', 'support-163'],
};

/**
 * A self-consistent, on-brand mockup of the dashboard so prospects can see the
 * product before signing up. Rendered in HTML/CSS (not a screenshot) so it
 * never drifts from the real naming (note the "Business" plan and the real tool names)
 * (email_read, email_compose, email_organize).
 */
export function DashboardPreview() {
  const t = useTranslations('home');
  const locale = useLocale();

  const navItems = [
    { label: t('preview.mock.nav.overview'), icon: 'cpu', active: true },
    { label: t('preview.mock.nav.inboxes'), icon: 'inbox', count: 4 },
    { label: t('preview.mock.nav.apiKeys'), icon: 'lock', count: 3 },
    { label: t('preview.mock.nav.usage'), icon: 'zap' },
  ];
  const stats = [
    { label: t('preview.mock.stats.inboxes'), value: '4' },
    { label: t('preview.mock.stats.calls'), value: new Intl.NumberFormat(locale).format(12484) },
    { label: t('preview.mock.stats.avgResponse'), value: '214ms' },
    { label: t('preview.mock.stats.plan'), value: 'Business' },
  ];
  const [work, ops, support] = MOCK_INBOXES[locale] ?? MOCK_INBOXES.en;
  const activity = [
    { tool: 'email_read', inbox: work, time: t('preview.mock.justNow') },
    { tool: 'email_compose', inbox: work, time: t('preview.mock.secondsAgo', { count: 12 }) },
    { tool: 'email_organize', inbox: ops, time: t('preview.mock.minutesAgo', { count: 1 }) },
    { tool: 'email_read', inbox: support, time: t('preview.mock.minutesAgo', { count: 3 }) },
  ];

  return (
    <section className="section" id="preview" style={{ paddingTop: 72, paddingBottom: 72 }}>
      <div className="container">
        <div className="section-head">
          <div className="eye-label">{t('preview.eyebrow')}</div>
          <h2>{t('preview.title')}</h2>
          <p className="sub">{t('preview.sub')}</p>
        </div>

        {/* Browser-chrome framed mockup */}
        <div style={{
          marginTop: 36,
          borderRadius: 14,
          border: '1px solid var(--border-1)',
          background: 'var(--bg-surface, #fff)',
          boxShadow: '0 24px 60px -24px rgba(15,23,42,0.28)',
          overflow: 'hidden',
        }}>
          {/* Top bar */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: '1px solid var(--border-1)', background: 'var(--bg-page)' }}>
            <div style={{ display: 'flex', gap: 6 }}>
              {['#ff5f57', '#febc2e', '#28c840'].map(c => (
                <span key={c} style={{ width: 11, height: 11, borderRadius: 999, background: c, opacity: 0.9 }} />
              ))}
            </div>
            <div style={{
              flex: 1, maxWidth: 360, margin: '0 auto', textAlign: 'center',
              fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--fg-3)',
              background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-1)',
              borderRadius: 7, padding: '3px 10px',
            }}>
              app.mcpemails.com/dashboard
            </div>
            <div style={{ width: 60 }} />
          </div>

          {/* Body: sidebar + main */}
          <div style={{ display: 'flex', minHeight: 360 }}>
            {/* Sidebar */}
            <div className="dash-preview-aside" style={{ width: 210, flexShrink: 0, borderRight: '1px solid var(--border-1)', padding: '16px 12px', display: 'flex', flexDirection: 'column', gap: 4, background: 'var(--bg-page)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px 14px' }}>
                <MIcon name="mail" size={18} color="var(--cobalt-600)" />
                <span style={{ fontFamily: 'var(--font-sans)', fontWeight: 700, fontSize: 15, color: 'var(--fg-1)' }}>MCPEmails</span>
              </div>
              {navItems.map(it => (
                <div key={it.label} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 8,
                  fontFamily: 'var(--font-sans)', fontSize: 13.5,
                  color: it.active ? 'var(--cobalt-700)' : 'var(--fg-2)',
                  background: it.active ? 'var(--brand-soft, rgba(37,99,235,0.08))' : 'transparent',
                  fontWeight: it.active ? 600 : 500,
                }}>
                  <MIcon name={it.icon} size={15} color={it.active ? 'var(--cobalt-600)' : 'var(--fg-3)'} />
                  <span style={{ flex: 1 }}>{it.label}</span>
                  {it.count != null && (
                    <span style={{ fontSize: 11, color: 'var(--fg-3)', background: 'var(--bg-sunken)', borderRadius: 999, padding: '1px 7px' }}>{it.count}</span>
                  )}
                </div>
              ))}
              <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 9, padding: '10px 8px 2px' }}>
                <span style={{ width: 28, height: 28, borderRadius: 999, background: 'var(--cobalt-600)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--font-sans)', fontSize: 12, fontWeight: 600 }}>J</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: 12.5, fontWeight: 600, color: 'var(--fg-1)' }}>jordan</div>
                  <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11, color: 'var(--fg-3)', textTransform: 'capitalize' }}>{t('preview.mock.userPlan')}</div>
                </div>
              </div>
            </div>

            {/* Main */}
            <div style={{ flex: 1, padding: '22px 24px', minWidth: 0 }}>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 20, fontWeight: 700, color: 'var(--fg-1)' }}>{t('preview.mock.title')}</div>
              <div style={{ fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-3)', marginTop: 2, marginBottom: 18 }}>
                {t('preview.mock.subtitle')}
              </div>

              {/* Stat cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12, marginBottom: 18 }}>
                {stats.map(s => (
                  <div key={s.label} style={{ border: '1px solid var(--border-1)', borderRadius: 10, padding: '12px 14px', background: 'var(--bg-surface, #fff)' }}>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 11.5, color: 'var(--fg-3)', marginBottom: 6 }}>{s.label}</div>
                    <div style={{ fontFamily: 'var(--font-sans)', fontSize: 22, fontWeight: 700, color: 'var(--fg-1)' }}>{s.value}</div>
                  </div>
                ))}
              </div>

              {/* Recent activity */}
              <div style={{ border: '1px solid var(--border-1)', borderRadius: 10, overflow: 'hidden', background: 'var(--bg-surface, #fff)' }}>
                <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border-1)', fontFamily: 'var(--font-sans)', fontSize: 13, fontWeight: 600, color: 'var(--fg-1)' }}>
                  {t('preview.mock.recentActivity')}
                </div>
                {activity.map((a, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderTop: i === 0 ? 'none' : '1px solid var(--border-1)' }}>
                    <span style={{ width: 7, height: 7, borderRadius: 999, background: 'var(--mint-500)', flexShrink: 0 }} />
                    <code style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, color: 'var(--cobalt-700)' }}>{a.tool}()</code>
                    <span style={{ fontFamily: 'var(--font-sans)', fontSize: 12, color: 'var(--fg-3)' }}>· {a.inbox}</span>
                    <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-sans)', fontSize: 11.5, color: 'var(--fg-3)' }}>{a.time}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============== HOW IT WORKS ============== */
export function HowItWorks() {
  const t = useTranslations('home');
  const toolNames = ['inbox_list', 'email_read', 'email_organize', 'email_compose', 'folder', 'draft', 'schedule', 'contact_search'];
  return (
    <section className="section how" id="how">
      <div className="container">
        <div className="section-head">
          <div className="eye-label">{t('howItWorks.eyebrow')}</div>
          <h2>{t('howItWorks.title')}</h2>
          <p className="sub">{t('howItWorks.sub')}</p>
        </div>

        <div className="how-steps">
          {[0, 1, 2].map((i) => (
            <div className="step" key={i}>
              <span className="num">{String(i + 1).padStart(2, '0')}</span>
              <h3>{t(`howItWorks.steps.${i}.h`)}</h3>
              <p>{t.rich(`howItWorks.steps.${i}.p`, RICH)}</p>
            </div>
          ))}
        </div>

        <div className="tools">
          {toolNames.map((name, i) => (
            <div className="tool" key={name}>
              <div className="name">{name}()</div>
              <div className="desc">{t(`howItWorks.tools.${i}`)}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============== EXAMPLES ============== */
/**
 * Concrete, mass-appeal prompts a person could hand their AI assistant once
 * connected: everyday inbox chores, not developer jargon. Prompts and outcomes
 * are translated (home.examples.items, same index as EXAMPLE_TOOLS); the tool
 * chips are real tool names and stay as they are in every locale.
 *
 * The first and third cards are departmental on purpose (role addresses on a
 * company domain). The grid used to be six personal-life prompts, and the
 * buyer who actually pays runs sales@ and invoices@, read it, and concluded
 * this was a personal-email toy. Keep at least two company-mailbox cards, and
 * only show things the tools really do: reading several inboxes is one
 * email_read call per inbox, and a forward carries the original attachments.
 */
const EXAMPLE_TOOLS = [
  ["inbox_list", "email_read"],
  ["email_read", "email_organize"],
  ["email_read", "email_compose"],
  ["email_organize"],
  ["schedule"],
  ["email_read"],
];

export function Examples() {
  const t = useTranslations('home');
  return (
    <section className="section examples" id="examples">
      <div className="container">
        <div className="section-head">
          <div className="eye-label">{t('examples.eyebrow')}</div>
          <h2>{t('examples.titleLine1')}<br/>{t('examples.titleLine2')}</h2>
          <p className="sub">{t('examples.sub')}</p>
        </div>
        <div className="example-grid">
          {EXAMPLE_TOOLS.map((tools, i) => (
            <div className="example-card" key={i}>
              <div className="example-user">
                <span className="example-user-mark">{'>_'}</span>
                <p>{t(`examples.items.${i}.prompt`)}</p>
              </div>
              <div className="example-reply">
                <div className="example-tools">
                  {tools.map((tool) => (
                    <span className="example-tool-chip" key={tool}>{tool}()</span>
                  ))}
                </div>
                <p className="example-outcome">
                  <MIcon name="check" size={13} color="var(--mint-600)" />
                  <span>{t(`examples.items.${i}.outcome`)}</span>
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============== REVIEWS ============== */
/**
 * Star row. Rendered as a single labelled image rather than five separate
 * glyphs so a screen reader announces "Rated 5 out of 5" once instead of
 * reading five decorative stars.
 */
function Stars({ rating, size = 15 }) {
  const t = useTranslations('home');
  return (
    <span
      className="review-stars"
      role="img"
      aria-label={t('reviews.ratingLabel', { rating })}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <svg
          key={i}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={i <= rating ? 'is-on' : 'is-off'}
        >
          <path d="M12 2.6l2.86 5.8 6.4.93-4.63 4.51 1.09 6.37L12 17.2l-5.72 3.01 1.09-6.37L2.74 9.33l6.4-.93L12 2.6z" />
        </svg>
      ))}
    </span>
  );
}

/**
 * Where the review was published. A permalink when the platform gives us one,
 * plain text when it does not, so the badge never implies a public source that
 * a visitor cannot go and check.
 */
function SourceBadge({ source, href }) {
  const t = useTranslations('home');
  const label = t('reviews.via', { source: source.label });
  const inner = (
    <>
      {source.icon ? (
        <MIcon name={source.icon} size={14} />
      ) : (
        <span aria-hidden="true">{source.short}</span>
      )}
      <span className="sr-only">{label}</span>
    </>
  );
  return href ? (
    <a className="review-source" href={href} target="_blank" rel="noopener noreferrer" title={label}>
      {inner}
    </a>
  ) : (
    <span className="review-source" title={label}>
      {inner}
    </span>
  );
}

/** The reviewer's own words under a translation of them (reviews.mjs, rule 2). */
function ReviewOriginal({ original }) {
  if (!original) return null;
  return (
    <p className="review-original">
      {original.label}<q lang={original.lang}>{original.text}</q>
    </p>
  );
}

/**
 * One review, as a `figure`/`blockquote`/`figcaption` so the quote and its
 * attribution stay associated outside of CSS.
 */
function ReviewCard({ review }) {
  const locale = useLocale();
  const src = REVIEW_SOURCES[review.source];
  const { text, original } = reviewText(review, locale);
  const dated = review.date
    ? new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(
        new Date(`${review.date}T00:00:00Z`),
      )
    : null;

  return (
    <figure className="review-card">
      <div className="review-top">
        <Stars rating={review.rating} />
        {src && <SourceBadge source={src} href={reviewSourceUrl(review, locale)} />}
      </div>

      <blockquote className="review-quote">
        <p>{text}</p>
        <ReviewOriginal original={original} />
      </blockquote>

      <figcaption className="review-who">
        <span className="review-avatar" aria-hidden="true">{initialsOf(review.author)}</span>
        <span className="review-id">
          <cite className="review-name">{review.author}</cite>
          <span className="review-meta">
            {review.role}
            {review.role && review.company ? ', ' : ''}
            {review.company &&
              (review.url ? (
                <a href={review.url} target="_blank" rel="noopener noreferrer">
                  {review.company}
                </a>
              ) : (
                review.company
              ))}
          </span>
        </span>
        {dated && (
          <time className="review-date" dateTime={review.date}>
            {dated}
          </time>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * Customer reviews, in a horizontal scroller.
 *
 * The scroller is the point: reviews arrive one at a time and the section has
 * to look deliberate at one card and at twenty without anyone touching the
 * layout again. Cards therefore have a fixed track width and the arrows
 * measure real overflow, so with a single review there is nothing to scroll,
 * no arrows, and no empty rail.
 *
 * Accessibility notes, since a scroller is easy to get wrong:
 *  - The track carries `tabindex=0` and a label. Chrome does not make an
 *    overflow container focusable on its own, so without this a keyboard-only
 *    visitor cannot reach the reviews past the first (WCAG 2.1.1).
 *  - The arrows are real buttons with labels and a disabled state at each end,
 *    not decorative chevrons.
 *  - Smooth scrolling is dropped under `prefers-reduced-motion` (in CSS).
 */
export function Reviews() {
  const t = useTranslations('home');
  const trackRef = useRef(null);
  const [overflow, setOverflow] = useState({ start: false, end: false });
  const { count, average } = reviewSummary(REVIEWS);
  const listed = reviewsAreListed();

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    // 2px of slack: sub-pixel track widths otherwise leave the "next" arrow
    // enabled forever at the right-hand end.
    const max = el.scrollWidth - el.clientWidth;
    setOverflow({ start: el.scrollLeft > 2, end: el.scrollLeft < max - 2 });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return undefined;
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', measure);
      ro.disconnect();
    };
  }, [measure]);

  const page = (dir) => {
    const el = trackRef.current;
    if (!el) return;
    const card = el.querySelector('.review-card');
    // Fall back to a viewport-width page if the card is gone for any reason.
    const step = card ? card.getBoundingClientRect().width + 16 : el.clientWidth;
    // `scroll-behavior` in CSS does not apply to scrollBy's default, so the
    // reduced-motion preference has to be honoured here too.
    const reduce =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * step, behavior: reduce ? 'auto' : 'smooth' });
  };

  const scrollable = overflow.start || overflow.end;

  // Below MIN_LISTED_REVIEWS there is no section at all. Returning after the
  // hooks rather than before them keeps the hook order stable, which is what
  // lets this flip on purely from the length of REVIEWS.
  if (!listed) return null;

  return (
    <section className="section reviews" id="reviews" aria-labelledby="reviews-title">
      <div className="container">
        <div className="section-head reviews-head">
          <div>
            <div className="eye-label">{t('reviews.eyebrow')}</div>
            <h2 id="reviews-title">
              {t('reviews.titleLine1')}
              <br />
              {t('reviews.titleLine2')}
            </h2>
            <p className="sub">{t('reviews.sub')}</p>
          </div>
          <div className="reviews-aside">
            <div className="reviews-score">
              <Stars rating={Math.round(average)} size={17} />
              <strong>{average.toFixed(1)}</strong>
            </div>
            <p className="reviews-count">{t('reviews.count', { count })}</p>
          </div>
        </div>
      </div>

      {/* Full-bleed on purpose: the track's own gutter lines the first card up
          with the container, and the last card is then free to run past the
          right edge, which is what tells a visitor there is more to scroll. */}
      <div
        className="reviews-rail"
        data-start={overflow.start ? '' : undefined}
        data-end={overflow.end ? '' : undefined}
      >
        <ul
          className="review-track"
          ref={trackRef}
          tabIndex={0}
          role="group"
          aria-label={t('reviews.trackLabel')}
        >
          {REVIEWS.map((r) => (
            <li key={r.id}>
              <ReviewCard review={r} />
            </li>
          ))}
        </ul>
      </div>

      {scrollable && (
        <div className="container">
          <div className="reviews-nav">
            <button
              type="button"
              className="reviews-arrow"
              onClick={() => page(-1)}
              disabled={!overflow.start}
              aria-label={t('reviews.prev')}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <button
              type="button"
              className="reviews-arrow"
              onClick={() => page(1)}
              disabled={!overflow.end}
              aria-label={t('reviews.next')}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ============== FEATURED REVIEW (proof bar) ============== */
/**
 * One strong sentence from a real customer, placed high on the page.
 *
 * Why a second review surface exists at all: the full scroller sits above
 * Pricing, which is the right home for it (proof next to the decision) but is
 * six screens down, and everything above it is our own voice. The Trusted
 * marquee looks like proof and is not: it lists MCP clients we are compatible
 * with, and none of them vouched for anything. This bar is the first outside
 * voice on the page.
 *
 * It sits immediately after the Hero, which on every common desktop size and
 * on a 375x812 phone puts it ABOVE THE FOLD. A review does need a referent,
 * but the hero supplies one: by the end of it the reader has been told this
 * connects their inbox to an MCP client, so "10x more efficient" has something
 * to attach to. (An earlier draft parked this after Features on the theory
 * that the referent arrived later. That was wrong, and it cost the bar five
 * screens of reach.)
 *
 * Deliberately not a card and not the display serif. The founder Quote already
 * owns the big italic pull-quote treatment, and a second one would read as the
 * same block twice. This is a slim band: stars, sentence, attribution, source.
 *
 * The excerpt comes from `pullQuote`, which reviews.test.mjs pins to a verbatim
 * slice of the full review rendered further down the page.
 */
export function FeaturedReview() {
  const t = useTranslations('home');
  const locale = useLocale();
  const review = featuredReview();
  if (!review) return null;
  const src = REVIEW_SOURCES[review.source];
  const { text, original } = reviewText(review, locale, 'pullQuote');

  return (
    <section className="proof-bar" aria-label={t('reviews.featuredLabel')}>
      <div className="container">
        <figure className="proof-fig">
          <Stars rating={review.rating} size={14} />

          <blockquote className="proof-quote">
            <p>&ldquo;{text}&rdquo;</p>
            <ReviewOriginal original={original} />
          </blockquote>

          <figcaption className="proof-who">
            <span className="review-avatar" aria-hidden="true">{initialsOf(review.author)}</span>
            <span className="proof-id">
              <cite className="proof-name">{review.author}</cite>
              <span className="proof-meta">
                {review.role}
                {review.role && review.company ? ', ' : ''}
                {review.company &&
                  (review.url ? (
                    <a href={review.url} target="_blank" rel="noopener noreferrer">
                      {review.company}
                    </a>
                  ) : (
                    review.company
                  ))}
              </span>
            </span>
          </figcaption>

          {src && <SourceBadge source={src} href={reviewSourceUrl(review, locale)} />}

          {/* Only while the scroller is actually rendered: below
              MIN_LISTED_REVIEWS there is no `#reviews` on the page, and a link
              to a missing anchor is a link that silently does nothing. */}
          {reviewsAreListed() && (
            <a className="proof-link" href="#reviews">{t('reviews.readFull')}</a>
          )}
        </figure>
      </div>
    </section>
  );
}

/* ============== QUOTE ============== */
export function Quote() {
  const t = useTranslations('home');
  return (
    <section className="quote">
      <div className="container">
        <div className="text">&ldquo;{t('quote.text')}&rdquo;</div>
        <div className="who">
          {/* The name is the site's only claim that a real person is behind this;
              linking it to /about is what makes that claim checkable. */}
          <Link
            href="/about"
            style={{
              color: 'inherit',
              textDecoration: 'underline',
              textDecorationColor: 'var(--border-2)',
              textUnderlineOffset: '3px',
            }}
          >
            <strong>Asgeir Albretsen</strong>
          </Link>
          {' · '}
          {t('quote.role')}
        </div>
      </div>
    </section>
  );
}

// The `useGrandfatheredUnlimited` hook and the `PlanCtaStatus` component that
// used to live here are deleted (2026-09-07). Together they read
// `user_usage_entitlements.unlimited_inboxes` client-side and replaced the
// Personal buy link with a non-interactive "you already have unlimited
// inboxes" line for the pre-repricing cohort, mirroring a 409 in
// checkout-core.ts. That premise was wrong: the grant lifts `maxInboxes` and
// nothing else, it survives onto a paid plan, and Personal raises the action
// ceiling, the burst rate, the billing portal and the support tier, so it is
// an upgrade for that cohort rather than a downgrade. Do not reintroduce
// either one. See the offeredPlans note in components/dashboard/Pages.jsx.


/* ============== PRICING ============== */
/**
 * @param {{
 *   onGetStarted?: () => void,
 *   stripePrices?: import('@/lib/stripe/getPrices').StripePricesMap,
 *   currency?: import('@/lib/stripe/plan-currency').PlanCurrency,
 *   money?: (text: string) => string,
 *   businessSeat?: import('@/lib/billing/business-seat-copy').BusinessSeatPageCopy | null,
 * }} props
 *
 * `currency` and `money` come from useDisplayMoney in HomeClient. 'eur' only for an EU
 * visitor while STRIPE_EUR_PRICES is on, and then every amount here is the
 * same digits in EUR with "incl. VAT". 'usd' renders exactly as before.
 *
 * `businessSeat` is the per-person Business copy, set by the page server only
 * while `business_seat_pricing` is on (src/lib/billing/business-seat-copy.ts):
 * the Business card then reads per person, with the minimum under the price.
 * Null keeps the card exactly as it was.
 */
export function Pricing({ onGetStarted, stripePrices, currency = 'usd', money = (text) => text, businessSeat = null }) {
  const t = useTranslations('home');
  const locale = useLocale();
  const signupHref = useSignupHref();
  const eur = currency === 'eur';
  // Static, non-translated attributes per tier. `msgKey` indexes the message
  // bundle; `priceKey` indexes the live Stripe prices map (Business is `pro` there).
  // Paid links intentionally go through /signup even for signed-in visitors.
  // Auth middleware immediately forwards an existing session to the preserved
  // checkout intent, while new visitors keep that intent through Google,
  // GitHub, magic-link, or password authentication.
  //
  // That intent is now GET /api/stripe/checkout/start, which redirects to
  // Stripe on the first request. It used to be /dashboard/settings?upgrade=,
  // which rendered and hydrated the whole dashboard before a client effect
  // could even begin checkout. These must stay plain <a> hrefs: a next/link
  // <Link> would prefetch the checkout route.
  //
  // Pro carries the accent: up to 10 inboxes for one person is the upgrade
  // almost everyone actually wants, and Business pays off past 10 mailboxes or
  // once other people are involved. Personal sits between Free and Pro for the large group who
  // need two or three mailboxes and nothing else.
  //
  // Watch the ids: `solo` is sold as "Pro" and `pro` is sold as "Business".
  // `personal` is the only id that matches its own display name.
  const allTiers = [
    { msgKey: 'free',     priceKey: 'free',     per: t('pricing.perForever'), accent: false, ctaHref: signupHref },
    { msgKey: 'personal', priceKey: 'personal', per: t('pricing.perMonth'),   accent: false, ctaHref: withReadingLang(pricingUpgradeHref('personal', false, false, locale), locale) },
    { msgKey: 'solo',     priceKey: 'solo',     per: t('pricing.perMonth'),   accent: true,  ctaHref: withReadingLang(pricingUpgradeHref('solo', false, false, locale), locale) },
    { msgKey: 'business', priceKey: 'pro',      per: t('pricing.perMonth'),   accent: false, ctaHref: withReadingLang(pricingUpgradeHref('pro', false, false, locale), locale) },
  ];

  const tiers = allTiers;
  return (
    <section className="section" id="pricing">
      <div className="container">
        <div className="section-head">
          <div className="eye-label">{t('pricing.eyebrow')}</div>
          <h2>{t('pricing.title')}</h2>
          <p className="sub">{money(businessSeat ? businessSeat.home.sub : t('pricing.sub'))}</p>
        </div>
        <div className="price-grid">
          {tiers.map((tier) => {
            const liveMonthlyCents = stripePrices?.[tier.priceKey]?.monthlyCents;
            // Stripe's live price, else the catalogue in stripe/plans.ts. No
            // price is written in this file (it once still said Pro was $29).
            const monthlyCents =
              liveMonthlyCents != null && liveMonthlyCents > 0
                ? liveMonthlyCents
                : CATALOGUE[tier.priceKey].monthlyPriceCents;
            // EUR: Stripe's EUR currency option, else the same digits.
            const livePrice = eur
              ? formatMoneyCents(
                  eurCentsFor(stripePrices?.[tier.priceKey]?.eurMonthlyCents, monthlyCents) ?? monthlyCents,
                  'eur',
                  locale,
                )
              : money(formatUsdCopy(monthlyCents, locale));
            // Business per person: its own description, unit, minimum and features.
            const seat = tier.msgKey === 'business' ? businessSeat?.card ?? null : null;
            const features = (seat ? seat.features : t.raw(`pricing.tiers.${tier.msgKey}.features`)).map(money);

            return (
              <div className={"price" + (tier.accent ? " featured" : "")} data-badge={tier.accent ? t('pricing.mostPopular') : undefined} key={tier.msgKey}>
                <div>
                  <h3>{t(`pricing.tiers.${tier.msgKey}.name`)}</h3>
                  <div className="num">
                    {livePrice}
                    {tier.per && <small> {seat ? seat.per : tier.per}</small>}
                  </div>
                  {eur && monthlyCents > 0 && (
                    <p className="price-annual-note">{t('pricing.inclVat')}</p>
                  )}
                  {seat && (
                    <p className="price-annual-note" data-business-seat-minimum="">{seat.minimum}</p>
                  )}
                  {t.has(`pricing.tiers.${tier.msgKey}.tagline`) && (
                    <p className="price-tagline">{t(`pricing.tiers.${tier.msgKey}.tagline`)}</p>
                  )}
                  <p className="price-desc">{seat ? seat.desc : t(`pricing.tiers.${tier.msgKey}.desc`)}</p>
                </div>
                <ul>
                  {features.map((f) => (
                    <li key={f}><MIcon name="check" size={14} color="var(--mint-600)"/>{f}</li>
                  ))}
                </ul>
                {/* Every tier gets an ordinary buy link, for every visitor.
                    The Personal CTA used to become a non-interactive status
                    line for anyone holding `unlimited_inboxes`. See the
                    offeredPlans note in dashboard/Pages.jsx: Personal is a
                    strict upgrade for that cohort, not a downgrade, so the
                    status line was withholding the only buy link they had. */}
                {tier.priceKey === 'free' ? (
                  <a
                    className={"btn " + (tier.accent ? "btn-primary" : "btn-secondary")}
                    href={tier.ctaHref}
                    onClick={onGetStarted}
                  >
                    {t(`pricing.tiers.${tier.msgKey}.cta`)}
                  </a>
                ) : (
                  <>
                    <a
                      className={"btn " + (tier.accent ? "btn-primary" : "btn-secondary")}
                      href={tier.ctaHref}
                    >
                      {t(`pricing.tiers.${tier.msgKey}.cta`)}
                    </a>
                    {/* A sibling of the button inside .price (18px gap),
                        pulled up to sit 8px under it. */}
                    <CheckoutReassurance locale={locale} align="center" style={{ margin: '-10px 0 0' }} />
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="pricing-footnote">
          {t.rich('pricing.footnote', {
            contact: (chunks) => <a href="mailto:hello@mcpemails.com">{chunks}</a>,
            comparison: (chunks) => <Link href="/pricing">{chunks}</Link>,
          })}
        </p>
        {/* The homepage's second pointer to the company-mailbox persona page,
            after the hero's. */}
        <p className="pricing-footnote" style={{ marginTop: 8 }}>
          {t.rich('pricing.businessLink', {
            business: (chunks) => <Link href="/for/business">{chunks}</Link>,
          })}
        </p>
      </div>
    </section>
  );
}

/* ============== FAQ ============== */
function FaqItem({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={'faq-item' + (open ? ' open' : '')}>
      <button className="faq-q" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span>{q}</span>
        <span className="faq-chevron">
          <MIcon name="arrow" size={14} color="var(--fg-3)" />
        </span>
      </button>
      {/* Always in the DOM, hidden until opened: the answers are emitted as
          FAQPage JSON-LD, and markup may only describe text the page actually
          serves. Rendering on click left them out of the HTML entirely. */}
      <div className="faq-a" hidden={!open}><FaqAnswer text={a} /></div>
    </div>
  );
}

/**
 * An answer, with any {listingUrl} token turned into a link to the Any Mailbox
 * listing in the ChatGPT plugin directory (CHATGPT_DIRECTORY_LISTING_URL). The
 * JSON-LD in app/[locale]/page.tsx writes the same URL out as text, so the
 * markup and the page say the same thing.
 */
function FaqAnswer({ text }) {
  const parts = splitOnListingUrl(text);
  if (parts.length === 1 || !CHATGPT_DIRECTORY_LISTING_URL) return parts.join('');
  return parts.flatMap((part, i) => (i === 0
    ? [part]
    : [
        <a key={i} href={CHATGPT_DIRECTORY_LISTING_URL} target="_blank" rel="noopener noreferrer">
          {CHATGPT_DIRECTORY_LISTING_URL}
        </a>,
        part,
      ]));
}

/**
 * Home FAQ. Acquisition-intent questions (which AI clients / providers, is it
 * stored, is it free, how to connect) answered for first-time visitors. The
 * same copy is emitted as FAQPage JSON-LD in app/[locale]/page.tsx, so it must
 * stay in sync with `home.faq.items`.
 */
export function Faq({ money = (text) => text }) {
  const t = useTranslations('home');
  // The visible answers follow the price cards' currency (see Pricing). The
  // FAQPage JSON-LD stays USD, next to the USD offers it sits beside.
  const raw = t.raw('faq.items');
  const items =
    Array.isArray(raw)
      ? raw.map((item) => ({ ...item, a: money(item.a) }))
      : raw;
  if (!Array.isArray(items) || items.length === 0) return null;
  return (
    <section className="section" id="faq" style={{ background: 'var(--bg-page)' }}>
      <div className="container">
        <div className="section-head">
          <div className="eye-label">{t('faq.eyebrow')}</div>
          <h2>{t('faq.title')}</h2>
          <p className="sub">{t('faq.sub')}</p>
        </div>
        <div className="faq-list">
          {items.map((item) => (
            <FaqItem key={item.q} q={item.q} a={item.a} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============== LANGUAGE SWITCHER ============== */
/**
 * Locale switcher, in the footer of every marketing page.
 *
 * It used to hardcode each option to that locale's HOME page, which was true
 * when only the home page was localized. Every route under app/[locale] is
 * localized now, so it was both a UX bug (switching language from /pricing
 * dumped you on the Spanish home page) and the site's largest SEO problem:
 * five links on ~110 pages meant 317 of 560 internal links landed on just
 * four translated home pages, starving every other page of internal signal.
 *
 * Each option points at the CURRENT page in that locale, which is also
 * exactly the URL the page already declares as its hreflang alternate.
 * `usePathname` here is next-intl's, so it returns the path with the locale
 * prefix already stripped ("/pricing" on both / and /es/pricing).
 *
 * Not every page exists in every locale (src/i18n/locale-policy.mjs): pass the
 * page's real list as `locales`. An option for a locale the page is missing in
 * goes to that locale's home page instead of a 404 or an English fallback URL
 * (see src/i18n/language-switcher.mjs). Pages translated five ways can leave
 * `locales` out.
 *
 * Hrefs are built by hand rather than with next-intl's `locale` prop, which
 * always emits the prefix: under localePrefix 'as-needed' that produced
 * /en/pricing, a 307 to /pricing.
 */
function LanguageSwitcher({ locales = routing.locales }) {
  const t = useTranslations('home');
  const locale = useLocale();
  // Falls back to the home path if the router has not resolved a pathname,
  // so the statically rendered HTML never ships an empty href.
  const pathname = usePathname() || '/';
  const links = languageSwitcherLinks(pathname, locales, routing.locales);
  // A <details> disclosure rather than a row of links: nine autonyms in a row
  // wrapped badly (CJK names stacked one glyph per line). The links stay in
  // the server HTML inside the closed <details>, so crawlers still see every
  // alternate. Outside click and Escape close it; nothing else needs JS.
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onDown = (e) => { if (el.open && !el.contains(e.target)) el.open = false; };
    const onKey = (e) => {
      if (isKey(e, 'Escape') && el.open) {
        el.open = false;
        el.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  return (
    <details className="lang-menu" ref={ref}>
      <summary aria-label={`${t('languageSwitcher.label')}: ${t(`languageSwitcher.${locale}`)}`}>
        <MIcon name="globe" size={14} color="currentColor" />
        <span lang={languageTag(locale)}>{t(`languageSwitcher.${locale}`)}</span>
        <span className="lang-menu-caret" aria-hidden="true"><MIcon name="chevron-down" size={14} color="currentColor" /></span>
      </summary>
      <ul className="lang-menu-list" aria-label={t('languageSwitcher.label')}>
        {links.map(({ code, href, samePage }) => (
          <li key={code}>
            <a
              href={href}
              className={"lang-menu-opt" + (locale === code ? " active" : "")}
              aria-current={locale === code && samePage ? 'true' : undefined}
              hrefLang={languageTag(code)}
              lang={languageTag(code)}
            >
              <span>{t(`languageSwitcher.${code}`)}</span>
              {locale === code && <MIcon name="check" size={14} color="currentColor" />}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/* ============== FOOTER ============== */

// Public MCP endpoint shown across the site (canonical apex host).
const FOOTER_MCP_URL = "https://mcpemails.com/api/mcp";
const FOOTER_CONTACT_EMAIL = "support@mcpemails.com";

/* A single copyable contact row in the footer (email or MCP endpoint).
   Renders the value, an optional link (mailto), and a copy-to-clipboard button. */
function FooterCopy({ icon, label, value, href }) {
  const t = useTranslations('home');
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="footer-copy">
      <span className="footer-copy-label">{label}</span>
      <div className="footer-copy-field">
        <MIcon name={icon} size={13} color="var(--ink-400)" />
        {href
          ? <a className="footer-copy-value" href={href}>{value}</a>
          : <span className="footer-copy-value">{value}</span>}
        <button
          type="button"
          className="footer-copy-btn"
          onClick={copy}
          aria-label={copied ? t('footer.copied') : t('footer.copyAria', { label })}
        >
          <MIcon name={copied ? 'check' : 'copy'} size={13} color={copied ? 'var(--mint-500)' : 'currentColor'} />
          <span>{copied ? t('footer.copied') : t('footer.copy')}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * @param {{ locales?: readonly string[] }} props  the locales the current page
 *   exists in, for the language switcher; omit on pages present in all five.
 */
export function Footer({ locales } = {}) {
  const t = useTranslations('home');
  const tc = useTranslations('compare');
  // The footer renders on every locale, but the comparison against other MCP
  // servers is an English-only route that deliberately 404s elsewhere. Linking
  // it unconditionally would put a guaranteed 404 in the footer of every /nb,
  // /es, /fr and /zh page, which is worse than the link being absent there.
  // The per-client setup pages exist in every locale, so that link always shows.
  const locale = useLocale();
  const invoice = invoiceFooter(locale);
  const isEnglish = locale === 'en';
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="brand-cell">
            <Wordmark footer />
            <p>{t('footer.tagline')}</p>
            <div className="footer-contact">
              <FooterCopy icon="mail" label={t('footer.contactLabel')} value={FOOTER_CONTACT_EMAIL} href={`mailto:${FOOTER_CONTACT_EMAIL}`} />
              <FooterCopy icon="server" label={t('footer.mcpLabel')} value={FOOTER_MCP_URL} />
            </div>
            <LanguageSwitcher locales={locales} />
          </div>
          <div>
            <p className="footer-heading">{t('footer.productHeading')}</p>
            <Link href="/#features">{t('footer.linkFeatures')}</Link>
            <Link href="/#how">{t('footer.linkHow')}</Link>
            <Link href="/pricing">{t('footer.linkPricing')}</Link>
            <Link href="/docs">{t('footer.linkDocs')}</Link>
            <Link href="/self-hosting">{t('footer.linkSelfHost')}</Link>
            <Link href="/for/founders">{t('footer.linkFounders')}</Link>
            <Link href="/for/business">{t('footer.linkBusiness')}</Link>
            {teamFooter[locale] && <Link href="/for/teams">{teamFooter[locale]}</Link>}
            {professionFooter[locale] && <Link href={professionFooter[locale].path}>{professionFooter[locale].label}</Link>}
            {invoice && <Link href={invoice.path}>{t('footer.linkInvoices')}{invoice.name && ` · ${invoice.name}`}</Link>}
            <Link href="/developers">{t('footer.linkDevelopers')}</Link>
            <StoreLinks locale={locale} />
          </div>
          <div>
            <p className="footer-heading">{t('footer.resourcesHeading')}</p>
            <Link href="/docs#tools">{t('footer.linkToolReference')}</Link>
            <Link href="/docs#quickstart">{t('footer.linkQuickstart')}</Link>
            <Link href="/docs#oauth">{t('footer.linkOauth')}</Link>
            <Link href="/docs/providers">{t('footer.linkProviders')}</Link>
            <Link href="/docs/read-only-access">{t('footer.linkReadOnly')}</Link>
            <Link href="/docs/api">{t('footer.linkApiGuide')}</Link>
            <Link href="/docs/clients">{t('footer.linkClients')}</Link>
            <Link href="/tools/email-settings-lookup">{t('footer.linkSettingsLookup')}</Link>
            {footerGuides(locale).map((g) => (g.localized
              ? <Link key={g.slug} href={g.href}>{g.label ?? t(g.key)}</Link>
              : <a key={g.slug} href={g.href}>{t(g.key)}</a>))}
            <Link href="/blog">{t('nav.blog')}</Link>
            <Link href="/changelog">{t('footer.linkChangelog')}</Link>
          </div>
          <div>
            <p className="footer-heading">{tc('links.connectHeading')}</p>
            {/*
              The hub leads. It is the only link on the site that reaches all
              106 provider pages, so it is what makes them crawlable from every
              page rather than from the sitemap alone. Generic IMAP follows: it
              is the largest and best-retaining cohort of connected inboxes,
              and the one page a visitor cannot guess the URL of from a brand
              name.
            */}
            <Link href="/connect">{tc('links.connectAll')}</Link>
            {footerLeadProviders(locale).map((p) => (
              <Link key={p.slug} href={`/connect/${p.slug}`}>{p.label}</Link>
            ))}
            {/* Only providers whose page exists in this locale (Yandex has no
                pt or ja page). See src/lib/connect/footer-providers.mjs. */}
            {footerProviders(locale).map((p) => (
              <Link key={p.slug} href={`/connect/${p.slug}`}>{tc(p.key)}</Link>
            ))}
            <Link href="/native-connectors-vs-mcp">{tc('links.vsNative')}</Link>
            {isEnglish && (
              <Link href="/best-email-mcp-servers">Best email MCP servers</Link>
            )}
          </div>
          <div>
            <p className="footer-heading">{t('footer.companyHeading')}</p>
            <Link href="/about">{t('footer.linkAbout')}</Link>
            <Link href="/security">{t('footer.linkSecurity')}</Link>
            <Link href="/trust">{t('footer.linkTrust')}</Link>
            <Link href="/status">{t('footer.linkStatus')}</Link>
            <Link href="/help">{t('footer.linkHelp')}</Link>
            <Link href="/privacy">{t('footer.linkPrivacy')}</Link>
            <Link href="/terms">{t('footer.linkTerms')}</Link>
            <Link href="/dpa">{t('footer.linkDpa')}</Link>
            {/* The withdrawal function (Art. 11a CRD, Directive (EU)
                2023/2673): the label names the action and the link opens the
                form with withdrawal preselected. The /withdrawal explainer is
                linked from the /cancel lead. */}
            <Link href="/cancel?type=withdraw">{t('footer.linkWithdrawal')}</Link>
            {/* The §312k BGB entry point: reachable from every page, no login. */}
            <Link href="/cancel">{t('footer.linkCancel')}</Link>
            {/* German readers get the /impressum page § 5 DDG expects. In every
                other locale the same facts sit in section 1 of the terms. */}
            <Link href={locale === 'de' ? '/impressum' : '/terms#agreement'}>{t('footer.linkImpressum')}</Link>
          </div>
        </div>
        <div className="legal">
          <span>{t('footer.copyright')}</span>
          <span>{t('footer.legal')}</span>
        </div>
        {/*
          Service-provider identification, required on every page by the
          Norwegian ehandelsloven § 8. The authoritative version (register,
          VAT status, contact) lives on /privacy and /terms; this line is the
          "easily and permanently accessible" pointer to it. Keep it in sync
          with the COMPANY_* constants in those two pages.
        */}
        <p className="legal-entity">{t('footer.legalEntity')}</p>
      </div>
    </footer>
  );
}
