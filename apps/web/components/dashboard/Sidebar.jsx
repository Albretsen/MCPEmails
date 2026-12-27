'use client';

import { calendarEnabled } from '../../../../supabase/functions/mcp-server/calendar-rollout.ts';
import { useState, useEffect, useRef } from 'react';
import { directoryCopy } from '../../app/dashboard/contacts/directory-copy.mjs';
import { navLabels } from '../../app/dashboard/newsletters/copy.mjs';
import { useLocale, useTranslations } from 'next-intl';
import { useAirDashboard } from '@/components/DashboardDesign';
import { Icon, Avatar } from '../Primitives';
import { createClient } from '@/lib/supabase/client';
import { openFresh } from '@/lib/auth/signed-out-tab.mjs';
import { CreateWorkspaceModal } from './CreateWorkspaceModal';
import { sectionToPath } from './routes';
import { planDisplayName } from '@/lib/stripe/plans';
import { Link } from '@/i18n/navigation';
import { isKey } from '@/lib/keyboard.mjs';

/* Sidebar.jsx: left nav with mobile-collapsible drawer support. */


// One symbol per destination, drawn on the same grid as the utility icons.
const airNavIcons = {
  overview: <g><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></g>,
  inboxes: <path d="M3 13 6 5h12l3 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 13h5l2 3h4l2-3h5"/>,
  keys: <g><path d="M10 12a6 6 0 1 1 3 3l-2 2H8v3H3v-1z"/><circle cx="16.5" cy="7.5" r="1"/></g>,
  members: <g><circle cx="9" cy="8" r="4"/><path d="M2 20a7 6 0 0 1 14 0M16 4.5a4 4 0 0 1 0 7.5m2 3q4 1 4 5"/></g>,
  usage: <path d="M4 20h16M5 16v-5m7 5V4m7 12V8"/>,
  workflows: <g><rect x="2" y="9" width="6" height="6" rx="1.5"/><rect x="16" y="3" width="6" height="6" rx="1.5"/><rect x="16" y="15" width="6" height="6" rx="1.5"/><path d="M8 12h4m4-6h-2q-2 0-2 2v8q0 2 2 2h2"/></g>,
  approvals: <g><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></g>,
  contacts: <g><rect x="5" y="3" width="16" height="18" rx="2"/><path d="M3 7h4m-4 5h4m-4 5h4m2 0a4 4 0 0 1 8 0"/><circle cx="13" cy="9" r="2.5"/></g>,
  calendars: <g><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 15h3"/></g>,
  invoices: <path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 8h6m-6 4h4"/>,
  automations: <path d="M14 2 4 14h7l-1 8 10-12h-7z"/>,
  newsletters: <path d="M4 4h13v16H6a2 2 0 0 1-2-2zm13 5h3v9a2 2 0 0 1-2 2h-1M7 8h7v3H7zm0 7h7"/>,
  settings: <g><path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/></g>,
  security: <path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5zM12 10v4"/>,
  help: <g><circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.8 2.6 0 1 1 4 2.4Q12 12 12 13.5M12 17h.01"/></g>,
};

// Fetch just the invoice UI on navigation intent, never mailbox data.
function prepareInvoices() {
  void import('./InvoicesPanel').catch(() => {});
}

function prepareContacts() {
  void import('../../app/dashboard/contacts/Workspace').catch(() => {});
}

function prepareCalendars() {
  void import('../../app/dashboard/calendars/Workspace').catch(() => {});
}

function NavIcon({ id, fallback }) {
  const air = useAirDashboard();
  if (!air && !["contacts", "calendars", "newsletters"].includes(id)) return <Icon name={fallback} size={16} />;
  return (
    <svg className="icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
         fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {airNavIcons[id]}
    </svg>
  );
}

/**
 * Sidebar: vertical navigation column.
 *
 * On desktop it is always visible as part of the two-column `.shell` grid.
 * On mobile (≤767px) it becomes a fixed off-canvas drawer:
 *   - `isOpen` controls whether the drawer is slid in.
 *   - `onClose` is called when the user taps the overlay backdrop.
 *   - Clicking a nav item also calls `onClose` so the drawer closes.
 */
export function Sidebar({ route, setRoute, counts, user, workspace, workspaces = [], activeWorkspaceId, canCreateWorkspace = false, referralVisible = false, isOpen, onClose }) {
  const air = useAirDashboard();
  const tr = useTranslations('dashboardChrome');
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [showCreateWorkspace, setShowCreateWorkspace] = useState(false);
  const [switching, setSwitching] = useState(false);
  const wsRef = useRef(null);

  // Close the workspace menu on outside click / Escape.
  useEffect(() => {
    if (!wsMenuOpen) return;
    function onDown(e) {
      if (wsRef.current && !wsRef.current.contains(e.target)) setWsMenuOpen(false);
    }
    function onKey(e) { if (isKey(e, 'Escape')) setWsMenuOpen(false); }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [wsMenuOpen]);

  // Every `plan` reaching this component is the EFFECTIVE plan, or null when it
  // could not be resolved. It is never the stored `workspaces.plan` column: a
  // comped workspace stores 'free' while its owner is entitled to Team, and
  // rendering the stored column here is what once put "Free plan" in the
  // switcher and "Team plan" in the account footer on the same screen.
  //
  // null means "not resolved", and must stay distinguishable from 'free' all
  // the way to the DOM, because `planDisplayName(null)` returns "Free": passing
  // an unresolved plan through it prints a confident, wrong label rather than
  // nothing. Every call site below guards on the null first.
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId) ?? {
    id: workspace?.id,
    displayName: workspace?.slug,
    slug: workspace?.slug,
    plan: workspace?.plan ?? null,
  };

  // The plan a newly created workspace would inherit. Derived from the plan
  // catalogue so it cannot drift when a tier is renamed.
  const inheritPlanLabel = planDisplayName('pro');

  async function switchWorkspace(id) {
    setWsMenuOpen(false);
    if (!id || id === activeWorkspaceId || switching) return;
    setSwitching(true);
    try {
      await fetch('/api/workspaces/active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId: id }),
      });
      // Full reload on purpose: the active-workspace cookie changed, and server components only see it on a new document request.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/dashboard');
    } catch {
      setSwitching(false);
    }
  }

  async function handleSignOut() {
    const supabase = createClient();
    // Use scope:'local' to clear only the local session tokens without waiting
    // for Supabase's server-side refresh-token revocation (which can return 503).
    // The client-side session is always cleared regardless of network/server errors,
    // so the user is always logged out on this device even if the server call fails.
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Server-side revocation failed (e.g. 503). The local tokens have already
      // been cleared by supabase-js before the network call, so we continue.
    }
    // Always go home: no usable session remains in the browser. A new document,
    // not the app router, or Back brings the signed-out dashboard back.
    openFresh('/');
  }

  function handleNavClick(e, id) {
    // Let the browser handle modifier-clicks (open in new tab/window) natively;
    // the items are real links, so only intercept plain left-clicks for SPA nav.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setRoute(id);
    // Close the drawer on mobile after navigation
    if (onClose) onClose();
  }

  const locale = useLocale();
  const tools = directoryCopy(locale);
  const news = workspace?.newsletters ? [{ id: 'newsletters', label: navLabels[locale] ?? navLabels.en, count: workspace.newsletters.waiting || undefined }] : [];
  const showCalendarTools = calendarEnabled(process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE);
  const invoice = { id: 'invoices', label: tr('sidebar.navInvoices'), icon: 'invoice' };
  const items = [
    { id: "overview", label: tr('sidebar.navOverview'), icon: "activity" },
    { id: "inboxes",  label: tr('sidebar.navInboxes'),  icon: "inbox",   count: counts.inboxes },
    { id: "keys",     label: tr('sidebar.navKeys'),     icon: "key",     count: counts.keys },
    { id: "members",  label: tr('sidebar.navMembers'),  icon: "users",   count: counts.members > 1 ? counts.members : undefined },
    { id: "usage",    label: tr('sidebar.navUsage'),    icon: "zap" },
    { id: "workflows", label: tr('sidebar.navWorkflows'), icon: "activity" },
    { id: "approvals", label: tr('sidebar.navApprovals'), icon: "shield", count: counts.approvals },
    ...(showCalendarTools ? [] : [invoice]),
    { id: "automations", label: tr('sidebar.navAutomations'), icon: "zap" },
  ];
  const navItem = it => (
      <a key={it.id}
         href={sectionToPath(it.id)}
         className={"nav-item" + (route === it.id ? " active" : "")}
         aria-current={route === it.id ? "page" : undefined}
         onFocus={it.id === 'contacts' ? prepareContacts : it.id === 'calendars' ? prepareCalendars : air && it.id === 'invoices' ? prepareInvoices : undefined}
         onPointerEnter={it.id === 'contacts' ? prepareContacts : it.id === 'calendars' ? prepareCalendars : air && it.id === 'invoices' ? prepareInvoices : undefined}
         onClick={e => handleNavClick(e, it.id)}>
        <NavIcon id={it.id} fallback={it.icon} />
        <span>{it.label}</span>
        {it.count != null ? <span className="count">{it.count}</span> : null}
      </a>
    );
  const settings = [
    { id: "settings", label: tr('sidebar.navSettings'), icon: "settings" },
    { id: "security", label: tr('sidebar.navSecurity'), icon: "shield" },
  ];

  return (
    <>
      {/* Mobile overlay backdrop: covers main content when drawer is open */}
      <div
        className={'sidebar-overlay' + (isOpen ? ' open' : '')}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        id="dashboard-sidebar"
        className={'sidebar' + (isOpen ? ' sidebar-open' : '')}
        aria-label="Dashboard navigation"
      >
        {/* A plain link, not next/link: the homepage only stays put for a
            signed-in visitor when the request carries this page as its Referer
            (src/lib/home-redirect.ts), and a full page load sends it. */}
        <a className="brand" href="/">
          {air ? <span className="air-wordmark">MCPEmails</span> : (
            <><img className="logo-light" src="/logo-wordmark.svg" alt="MCPEmails" /><img className="logo-dark" src="/logo-wordmark-dark.svg" alt="MCPEmails" /></>
          )}
        </a>

        {/* Workspace switcher */}
        <div className="ws-switcher" ref={wsRef}>
          <button
            type="button"
            className="ws-switcher-btn"
            onClick={() => setWsMenuOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={wsMenuOpen}
            disabled={switching}
          >
            <span className="ws-glyph" aria-hidden="true">
              {(activeWs.displayName || activeWs.slug || 'W').slice(0, 1).toUpperCase()}
            </span>
            <span className="ws-meta">
              <span className="ws-name">{activeWs.displayName || activeWs.slug}</span>
              {activeWs.plan ? (
                <span className="ws-plan">{tr('sidebar.planSuffix', { plan: planDisplayName(activeWs.plan) })}</span>
              ) : null}
            </span>
            <Icon name="chevron" size={14} color="var(--fg-3)" />
          </button>

          {wsMenuOpen && (
            <div className="ws-menu" role="listbox">
              <div className="ws-menu-label">{tr('sidebar.workspacesLabel')}</div>
              {workspaces.map((w) => {
                // Only the active workspace arrives with its effective plan
                // resolved; the rest carry null and get no plan label, so the
                // sub-line can collapse to the member suffix alone, or to
                // nothing at all for an unresolved workspace the user owns.
                const meta = [
                  w.plan ? tr('sidebar.planSuffix', { plan: planDisplayName(w.plan) }) : null,
                  w.isOwner ? null : tr('sidebar.memberSuffix'),
                ].filter(Boolean).join(' · ');
                return (
                  <button
                    key={w.id}
                    type="button"
                    role="option"
                    aria-selected={w.id === activeWorkspaceId}
                    className={'ws-menu-item' + (w.id === activeWorkspaceId ? ' active' : '')}
                    onClick={() => switchWorkspace(w.id)}
                  >
                    <span className="ws-glyph sm" aria-hidden="true">
                      {(w.displayName || w.slug || 'W').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="ws-meta">
                      <span className="ws-name">{w.displayName || w.slug}</span>
                      {meta ? <span className="ws-plan">{meta}</span> : null}
                    </span>
                    {w.id === activeWorkspaceId && <Icon name="check" size={14} color="var(--brand)" />}
                  </button>
                );
              })}

              <div className="ws-menu-sep" />

              {canCreateWorkspace ? (
                <button
                  type="button"
                  className="ws-menu-item ws-menu-action"
                  onClick={() => { setWsMenuOpen(false); setShowCreateWorkspace(true); }}
                >
                  <span className="ws-glyph sm plus" aria-hidden="true"><Icon name="plus" size={13} color="var(--brand)" /></span>
                  <span className="ws-meta"><span className="ws-name">{tr('sidebar.newWorkspace')}</span></span>
                </button>
              ) : (
                /* Extra workspaces are a Team feature, and Team is the plan
                   whose internal id is `pro`, so `pro` is the right id here
                   even though the menu sells it under the Team name.

                   Points at /pricing, not at /api/stripe/checkout/start. This
                   row used to hand a free user straight to a Stripe hosted page
                   for Team at $79/month, with the price stated nowhere in the
                   product and no interval choice, so annual was unreachable
                   from this surface. Carrying the offer in the query string
                   (`plan` and `interval`) lets /pricing seed its toggle and
                   emphasise the Team card, so the person sees the number and
                   both intervals before committing to anything.

                   Locale-aware Link, unlike the checkout CTAs elsewhere in the
                   dashboard: the plain anchor there exists only because a
                   next/link prefetch of the checkout API would open Stripe
                   sessions for people who never clicked. /pricing is an
                   ordinary page with no side effects, so prefetching it is
                   free, and a Norwegian user belongs on /nb/pricing.

                   /pricing also records `pricing_viewed`, which is how this
                   surface stops being invisible in the funnel. Deliberately no
                   `paywall_reached` beacon here: that stage is inbox-cap
                   specific (written with connection_type='first_connect') and
                   firing it from a dropdown would corrupt its denominator. */
                <Link href="/pricing?plan=pro&interval=month" className="ws-menu-item ws-menu-upsell">
                  <span className="ws-glyph sm plus" aria-hidden="true"><Icon name="zap" size={13} color="var(--brand)" /></span>
                  <span className="ws-meta">
                    <span className="ws-name">{tr('sidebar.newWorkspace')}</span>
                    <span className="ws-plan">{tr('sidebar.newWorkspaceUpsell')}</span>
                  </span>
                </Link>
              )}
            </div>
          )}
        </div>

        <nav className="nav">
          <div className="section-label">{tr('sidebar.sectionWorkspace')}</div>
          {items.map(navItem)}
          {(showCalendarTools || news.length > 0) && <>
            <div className="section-label">{tools.tools}</div>
            {[...(showCalendarTools ? [invoice, { id: 'contacts', label: tools.contacts },
              { id: 'calendars', label: tools.calendar }] : []), ...news].map(navItem)}
          </>}
          <div className="section-label">{tr('sidebar.sectionAccount')}</div>
          {settings.map(it => (
            <a key={it.id}
               href={sectionToPath(it.id)}
               className={"nav-item" + (route === it.id ? " active" : "")}
               aria-current={route === it.id ? "page" : undefined}
               onClick={e => handleNavClick(e, it.id)}>
              <NavIcon id={it.id} fallback={it.icon} />
              <span>{it.label}</span>
            </a>
          ))}
          {/* A dashboard section like the others: /dashboard/help renders the
              help center inside the app shell, with SPA navigation and the
              active state. The public /help page is unchanged. */}
          <a href={sectionToPath('help')}
             className={"nav-item" + (route === 'help' ? " active" : "")}
             aria-current={route === 'help' ? "page" : undefined}
             onClick={e => handleNavClick(e, 'help')}>
            <NavIcon id="help" fallback="mail" />
            <span>{tr('sidebar.navHelp')}</span>
          </a>
        </nav>

        {/* The referral program, while workspaces.referral_enabled is on (the
            dashboard page hands that flag down as `referralVisible`). Pinned
            above the account footer rather than ninth in the workspace list,
            where a paying customer never looked: 676 codes, 0 referrals by
            2026-11-11. Same Invite page, same route, one entry. Dashboard
            only: never in tool results, the draft card or directory text. */}
        {referralVisible ? (
          <a
            href={sectionToPath('invite')}
            className={"nav-item invite-promo" + (route === 'invite' ? " active" : "")}
            aria-current={route === 'invite' ? "page" : undefined}
            onClick={e => handleNavClick(e, 'invite')}
          >
            <Icon name="gift" size={16} color="var(--brand)" className="invite-promo-icon" />
            <span className="invite-promo-text">
              <span className="invite-promo-title">{tr('sidebar.navInvite')}</span>
              <span className="invite-promo-sub">{tr('sidebar.invitePromo')}</span>
            </span>
          </a>
        ) : null}

        <div className="footer-user">
          <Avatar initials={user?.initials ?? '?'} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontFamily: "var(--font-sans)", fontSize: 13, fontWeight: 600, color: "var(--fg-1)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {user?.displayName || user?.email || tr('sidebar.accountFallback')}
            </div>
            {/* The email is what tells two accounts apart: Google gives every
                account of one person the same display name. */}
            {user?.displayName && user?.email && user.displayName !== user.email ? (
              <div className="footer-user-email" title={user.email} style={{ fontFamily: "var(--font-sans)", fontSize: 11.5, color: "var(--fg-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {user.email}
              </div>
            ) : null}
            {/* Already the effective plan: the dashboard page resolves it
                through effective_workspace_plan() before it becomes
                `workspace.plan`. This is the label the switcher above now
                agrees with. */}
            {workspace?.plan ? (
              <div style={{ fontFamily: "var(--font-sans)", fontSize: 11.5, color: "var(--fg-3)", textTransform: "capitalize" }}>
                {tr('sidebar.planSuffix', { plan: planDisplayName(workspace.plan) })}
              </div>
            ) : null}
          </div>
          <button
            onClick={handleSignOut}
            title={tr('sidebar.signOut')}
            style={{
              background: "none",
              border: "none",
              padding: 8,
              cursor: "pointer",
              color: "var(--fg-3)",
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: 36,
              minHeight: 36,
              transition: "color 120ms var(--ease-out), background 120ms var(--ease-out)",
            }}
            onMouseEnter={e => { e.currentTarget.style.color = "var(--fg-1)"; e.currentTarget.style.background = "var(--ink-100)"; }}
            onMouseLeave={e => { e.currentTarget.style.color = "var(--fg-3)"; e.currentTarget.style.background = "none"; }}
          >
            <Icon name="logout" size={14} color="currentColor" />
          </button>
        </div>
      </aside>

      {showCreateWorkspace && (
        <CreateWorkspaceModal
          onClose={() => setShowCreateWorkspace(false)}
          planLabel={inheritPlanLabel}
        />
      )}
    </>
  );
}

/**
 * Topbar: horizontal bar at the top of the main column.
 *
 * `onMenuOpen` is called when the hamburger button is tapped on mobile.
 * The hamburger button is hidden on desktop via CSS (`.menu-btn`).
 */
/**
 * TopbarMcpLink: compact copy-to-clipboard control for the workspace MCP
 * endpoint, surfaced in the topbar so the URL is reachable from any dashboard
 * page. Shows the URL without its scheme to stay compact; clicking copies the
 * full URL.
 */
function TopbarMcpLink({ url }) {
  const tr = useTranslations('dashboardChrome');
  const [copied, setCopied] = useState(false);
  const display = url.replace(/^https?:\/\//, '');
  const copy = () => {
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };
  return (
    <button
      type="button"
      className="mcp-link"
      onClick={copy}
      title={tr('topbar.mcpCopyTitle')}
      aria-label={copied ? tr('topbar.mcpCopied') : tr('topbar.mcpCopy')}
    >
      <span className="mcp-link-label">{tr('topbar.mcpLabel')}</span>
      <code className="mcp-link-url">{display}</code>
      <Icon name={copied ? 'check' : 'copy'} size={13} color={copied ? 'var(--mint-500)' : 'var(--fg-3)'} />
    </button>
  );
}

export function Topbar({ route, workspace, mcpUrl, onMenuOpen, onOpenSearch, sidebarOpen }) {
  const locale = useLocale();
  const tools = directoryCopy(locale);
  const tr = useTranslations('dashboardChrome');
  const air = useAirDashboard();
  const labels = {
    overview: tr('sidebar.navOverview'),
    inboxes:  tr('sidebar.navInboxes'),
    keys:     tr('sidebar.navKeys'),
    members:  tr('sidebar.navMembers'),
    usage:    tr('sidebar.navUsage'),
    workflows: air ? tr('sidebar.navWorkflows') : 'Workflows',
    approvals: tr('sidebar.navApprovals'),
    contacts: tools.contacts,
    calendars: tools.calendar,
    invoices: tr('sidebar.navInvoices'),
    automations: tr('sidebar.navAutomations'),
    newsletters: navLabels[locale] ?? navLabels.en,
    invite: tr('sidebar.navInvite'),
    settings: tr('sidebar.navSettings'),
    security: tr('sidebar.navSecurity'),
    help:     tr('sidebar.navHelp'),
  };
  return (
    <header className="topbar">
      {/* Hamburger: only visible on mobile (display:none on desktop via CSS) */}
      <button
        className="menu-btn"
        onClick={onMenuOpen}
        aria-label={sidebarOpen ? tr('sidebar.closeMenu') : tr('sidebar.openMenu')}
        aria-expanded={sidebarOpen ? 'true' : 'false'}
        aria-controls="dashboard-sidebar"
      >
        <Icon name="menu" size={20} color="currentColor" />
      </button>

      <div className="crumbs">
        <span>{workspace?.displayName ?? workspace?.display_name ?? workspace?.slug ?? tr('sidebar.workspaceFallback')}</span>
        {air ? <span className="sep" aria-hidden="true"><Icon name="chevron" size={13} /></span> : <span className="sep">/</span>}
        <span className="here">{labels[route]}</span>
      </div>
      <div className="grow"></div>
      {mcpUrl ? <TopbarMcpLink url={mcpUrl} /> : null}
      <button
        type="button"
        className="search"
        onClick={onOpenSearch}
        aria-label={tr('sidebar.openSearch')}
      >
        <Icon name="search" size={14} color="var(--fg-3)" />
        <span className="search-placeholder">{tr('sidebar.searchPlaceholder')}</span>
        <span className="kbd">⌘K</span>
      </button>
    </header>
  );
}
