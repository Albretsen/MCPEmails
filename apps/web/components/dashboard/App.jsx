'use client';

import { DashboardDesign } from '@/components/DashboardDesign';
import { StoresProvider } from '../marketing/StoreLinks';
import { PhoneViewer } from './DashboardPhone';
import { SetupContinuation } from './SetupContinuation';
import { DashboardDataProvider, useDashboardData, usePrefetchDashboardData } from './data/dashboardData';
import { lazy, Suspense, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import ContactSkeleton from '../../app/dashboard/contacts/ContactSkeleton';
import CalendarSkeleton from '../../app/dashboard/calendars/CalendarSkeleton';
import NewsletterSkeleton from '../../app/dashboard/newsletters/NewsletterSkeleton';
import InvoiceLoading from './InvoiceSkeleton';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { usePageTheme } from '../usePageTheme';
import { useTweaks, TweakSection, TweakRadio, TweakToggle, TweaksPanel } from '../tweaks-panel';
import { Icon, Btn } from '../Primitives';
import { Sidebar, Topbar } from './Sidebar';
import { sectionToPath, pathSegmentToSection } from './routes';
import { waitingApprovals, waitingLabel } from '@/lib/approvals/waiting';
import { OverviewPage, PostConnectGuide, InboxesPage, KeysPage, UsagePage, SettingsPage, SecurityPage, MembersPage, WorkflowsPage, ApprovalsPage, AutomationsPage, InvitePage, planDisplayName, PLAN_LADDER } from './Pages';
import { ConnectModal, supportContactHref } from './ConnectModal';
import { HelpSection, helpDataUrl } from './HelpSection';
import { companyMailVisible } from './CompanyMailSection';
import { morningBriefAvailable } from './MorningBriefSection';
import { ssoUiEnabled } from '@/lib/sso/ui-flag.mjs';
import { parseConnectEntryPoint } from '@/lib/analytics/connect-entry-point.mjs';
import { CheckoutSuccessPanel } from './CheckoutSuccessPanel';
import { CheckoutCancelFeedback } from './CheckoutCancelFeedback';
import { ChinaWallets, CheckoutReturnPassCard, PassEndingBanner, useChinaWallets } from './PersonalPass';
import { PriceCurrencyProvider } from './price-currency';
import { FinishSetupLink } from './OnboardingEntry';
import { WelcomeChecklist } from './WelcomeChecklist';
import { welcomeShowsAtLoad } from '@/lib/onboarding/welcome-checklist';
import { PaymentIssueBanner } from './PaymentIssueBanner';
import { BrokenInboxBanner, brokenInboxBannerState } from './BrokenInboxBanner';
import { otherAccountDismissKey, OtherAccountBanner, ConnectedElsewhereNotice } from './OtherAccountBanner';
import { arrivedWithNotice } from '@/lib/notices/review-card.mjs';
import { switchAccount } from '@/lib/auth/switch-account';
import { AnnualSwitchNotice } from './AnnualSwitch';
import { AdminConsentLinkDialog } from './AdminConsentLinkDialog';
import { CommandPalette } from './CommandPalette';
import { ToastProvider, useToast } from './Toast';
import { warmSignatureEditor } from './signature-editor-loader.mjs';
import { trackProductEvent } from '@/lib/analytics.mjs';
import { parseUpgradeIntent } from '@/lib/billing/upgrade-intent.mjs';
import { pricesWithFounder } from '@/lib/stripe/founder-offer';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import { useDocumentTitle } from '../i18n/useDocumentTitle';
import { isBusinessShapedWorkspace } from '@/lib/segment/consumer-domains.mjs';
import { applySavedAccess } from './member-access.mjs';
import {
  connectIntentStorage,
  takeConnectIntent,
  takeConnectSettings,
  withoutConnectIntent,
} from '@/lib/connect/intent-carry.mjs';
import { ZOHO_IMAP } from '@/lib/email/auth-failure-help';
import { findMailHostPreset } from '@/lib/email-providers/host-presets';
import { backToChatPath, rememberChatReturn, takeChatReturn, withoutChatLinkParams } from '@/lib/onboarding/chat-return.mjs';
import { isKey } from '@/lib/keyboard.mjs';


/* App.jsx: dashboard root. Owns state, route, modals.
   firstrun param auto-opens the connect modal.
   Tweaks: light/dark mode, density. */

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "dark": false,
  "density": "spacious"
}/*EDITMODE-END*/;

// SEED_INBOXES removed: inboxes are now fetched server-side and passed as props.

// SEED_KEYS removed: API keys are now fetched server-side and passed as props.

// SEED_ACTIVITY removed: recent calls are now fetched server-side and passed as props.

/**
 * The name a person would recognise for a transport security mode.
 *
 * Reads the connect modal's own two labels rather than inventing a second pair,
 * so the toast that reports which mode a mailbox connected on and the select the
 * user chose it in cannot end up calling the same thing two different names.
 * Anything that is not STARTTLS is implicit TLS: those are the only two values
 * the routes and the database column carry.
 */
function securityLabel(tr, security) {
  return tr(security === 'starttls' ? 'connect.securityStarttls' : 'connect.securityTls');
}

/**
 * How a provider's inbox was connected, for the `inbox_connected` event.
 *
 * Only the OAuth callbacks come back through a query parameter, so this answers
 * for that path alone: Gmail and Outlook are the two providers with a consent
 * screen, and everything else that redirects here arrived with a credential.
 * The in-app connect path does not guess: ConnectModal knows which endpoint it
 * called and says so directly.
 */
function connectionMethodForCallback(provider) {
  // ?connected=zoho / fastmail only ever come from those sign-in callbacks
  // and ?connected=yahoo|aol only from /auth/mail-oauth
  // (the Fastmail app-password form connects in-app, not by redirect).
  if (provider === 'gmail' || provider === 'outlook' || provider === 'zoho' || provider === 'fastmail' || provider === 'yahoo' || provider === 'aol') return 'oauth';
  return provider === 'generic' || provider === 'imap' ? 'imap' : 'app_password';
}

function readQuery(searchParams, key) {
  return searchParams?.get(key) || null;
}

/**
 * localStorage key remembering the last purchase confirmation that was shown.
 *
 * The confirmation panel is normally one-shot because the mount effect strips
 * `?checkout=success` from the URL. That is not quite enough on its own: a
 * browser session restore, or a "duplicate tab", replays the ORIGINAL URL with
 * the params still on it, which would re-congratulate someone on a purchase
 * they made days ago. This marker closes that hole.
 *
 * Scoped by plan and expiring after a day so a genuine later purchase (an
 * upgrade from Personal to Pro, or a resubscribe) is still confirmed.
 */
const CHECKOUT_ACK_KEY = 'mcpe-checkout-ack';
const CHECKOUT_ACK_TTL_MS = 24 * 60 * 60 * 1000;

/** True when this exact plan purchase has already been confirmed recently. */
function checkoutAlreadyAcknowledged(planId) {
  try {
    const raw = localStorage.getItem(CHECKOUT_ACK_KEY);
    if (!raw) return false;
    const [ackedPlan, ackedAt] = raw.split(':');
    return ackedPlan === planId && Date.now() - Number(ackedAt) < CHECKOUT_ACK_TTL_MS;
  } catch {
    return false;
  }
}

/** Record that this plan purchase has been confirmed. */
function rememberCheckoutAcknowledged(planId) {
  try {
    localStorage.setItem(CHECKOUT_ACK_KEY, `${planId}:${Date.now()}`);
  } catch {
    /* localStorage unavailable: the URL strip is still the primary guard */
  }
}

/**
 * DashboardApp: exported dashboard root.
 *
 * Wraps everything in <ToastProvider> so that any component in the tree
 * can call useToast() to show success/error/info/warning notifications.
 * DashboardInner contains the actual state and routing logic, separated
 * here so it can call useToast() after the provider has mounted.
 */
export function DashboardApp(props) {
  return (
    <ToastProvider>
      <DashboardDataProvider workspaceId={props.workspace?.id ?? null}>
        <DashboardDesign.Provider value={props.airDashboard === true}>
          <PriceCurrencyProvider value={props.priceCurrency}>
            <ChinaWallets.Provider value={props.chinaWallets ?? null}>
              <StoresProvider value={props.storesAvailable === true && !props.taskView}>
                <DashboardInner {...props} />
              </StoresProvider>
            </ChinaWallets.Provider>
          </PriceCurrencyProvider>
        </DashboardDesign.Provider>
      </DashboardDataProvider>
    </ToastProvider>
  );
}

const ContactsWorkspace = lazy(() => import('../../app/dashboard/contacts/Workspace'));
const CalendarWorkspace = lazy(() => import('../../app/dashboard/calendars/Workspace'));
const NewsletterWorkspace = lazy(() => import('../../app/dashboard/newsletters/Workspace'));
const InvoicesPanel = lazy(() => import('./InvoicesPanel'));

// The setup flow (onboarding), a dialog over the dashboard. Loaded only when
// the page came with `?setup=1` for a workspace in the new flow.
const SetupModal = dynamic(() => import('../onboarding/SetupModal'), { ssr: false });

/** Query params that belong to the setup dialog, dropped when it closes. */
const SETUP_PARAMS = ['setup', 'client', 'provider', 'step', 'from', 'exp', 'sig', 'connected', 'outlook_error'];

/**
 * DashboardInner: holds all dashboard state and routing logic.
 * Calls useToast() for user-facing feedback on all mutating actions.
 */
function DashboardInner({ repairId = null, taskView = false, invoiceSetup = false, airDashboard = false, initialRoute = 'overview', user, workspace: serverWorkspace, workspaces = [], activeWorkspaceId, canCreateWorkspace = false, mcpUrl, userRole, planLimits, actionAllowance = null, inboxesGrandfathered = false, stripePrices: serverStripePrices, passState = null, overviewStats, activityFeed, inboxes: serverInboxes, inboxesReadAt, apiKeys: serverApiKeys, usageData, auditLog, members: serverMembers, pendingInvites: serverPendingInvites, firstToolEvent = null, referralTileFacts = null, chatReturn = null, setup = null, calendarPanel, contactsPanel }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const tr = useTranslations('dashboardChrome');
  useDocumentTitle(tr('app.tabTitle'));
  // The Business founder price, when the server attached it: priced in here,
  // once, for the viewer's language (zh keeps the normal price), so every
  // surface below quotes what checkout charges.
  const { locale: appLocale } = useAppLocale();
  const stripePrices = useMemo(
    () => pricesWithFounder(serverStripePrices, appLocale),
    [serverStripePrices, appLocale],
  );
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const firstrun = readQuery(searchParams, "firstrun") === "1";
  // A signed chat connect link (`from=chat`, page.js verified it): connect
  // only, then "Go back to <client> and ask again" on /onboarding/back-to-chat.
  const [chatDone, setChatDone] = useState(null);
  useEffect(() => {
    if (chatDone) router.push(backToChatPath(chatDone.client));
  }, [chatDone, router]);
  useEffect(() => {
    if (!chatReturn) return;
    rememberChatReturn(chatReturn);
    try {
      const stripped = withoutChatLinkParams(window.location.href);
      if (stripped !== window.location.href) window.history.replaceState(window.history.state, '', stripped);
    } catch { /* cosmetic */ }
  }, [chatReturn]);
  // The setup dialog: open while `setup` came from the server and it has not
  // been closed. Closing drops its params and re-reads the server props, so
  // an inbox connected inside it shows up here.
  const [setupOpen, setSetupOpen] = useState(Boolean(setup));
  // The dialog's code loads after the page paints. Until it has mounted, a
  // server-rendered scrim covers the dashboard so it does not flash first.
  const [setupMounted, setSetupMounted] = useState(false);
  const onSetupMounted = useCallback(() => setSetupMounted(true), []);
  const closeSetup = useCallback((href) => {
    setSetupOpen(false);
    if (typeof href === 'string') {
      router.push(href);
      return;
    }
    try {
      const url = new URL(window.location.href);
      for (const key of SETUP_PARAMS) url.searchParams.delete(key);
      router.replace(url.pathname + url.search, { scroll: false });
    } catch {
      router.refresh();
    }
  }, [router]);
  const returnedOnboardingClient = readQuery(searchParams, 'onboarding_client');
  const upgradePlan = readQuery(searchParams, 'upgrade');
  const upgradeInterval = readQuery(searchParams, 'interval');
  const upgradeIntent = parseUpgradeIntent(upgradePlan, upgradeInterval);
  const { toast } = useToast();

  // Initial section comes from the URL (resolved server-side by the catch-all
  // route); firstrun still forces the inboxes section for the connect flow.
  const [route, setRouteState] = useState(firstrun ? "inboxes" : initialRoute);
  // Right after the first paint, fill the cache for every page in the
  // sidebar, so a click renders the page from memory instead of a loading
  // state. Live lists are included for the instant paint: their pages still
  // refresh on open, and their actions wait for that refresh. Only reads this
  // role and plan may make; nothing per-inbox and nothing that talks to a
  // mail server.
  const prefetchLocale = useLocale();
  const isAdmin = userRole === 'owner' || userRole === 'admin';
  const wsId = serverWorkspace?.id ? encodeURIComponent(serverWorkspace.id) : null;
  usePrefetchDashboardData([
    '/api/user/profile',
    '/api/webhook-endpoints',
    '/api/automations',
    '/api/no-approval-rules',
    '/api/approvals',
    '/api/approvals/settings',
    '/api/approvals/slack',
    '/api/workflows/runs',
    '/api/security/sessions',
    helpDataUrl(prefetchLocale, ''),
    isAdmin ? '/api/security/audit-log?source=events&pageSize=25' : null,
    isAdmin && ssoUiEnabled() ? '/api/sso' : null,
    serverWorkspace?.isOwner === true ? '/api/billing/invoice-recipients' : null,
    serverWorkspace?.referralEnabled === true ? '/api/referrals' : null,
    wsId && companyMailVisible({ userRole, plan: serverWorkspace?.plan }) ? `/api/workspaces/${wsId}/mail-settings` : null,
    wsId && morningBriefAvailable(serverWorkspace?.proFeatures) ? `/api/workspaces/${wsId}/morning-brief` : null,
  ]);
  // Mobile sidebar drawer state
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Navigate to a section: update state, close the mobile drawer, and push the
  // matching URL so the section is deep-linkable and back/forward work. Browser
  // back/forward is handled by the popstate listener below (state-only, no push).
  const setRoute = (r) => {
    if (taskView) return;
    setRouteState(r);
    setSidebarOpen(false);
    // The rule filter belongs to one visit to Approvals, not to the whole session.
    setApprovalsRule(null);
    try {
      const path = sectionToPath(r);
      const params = new URLSearchParams(window.location.search);
      if (["calendars","contacts"].includes(route) && r !== route) {
        for (const key of ['review', 'configure', 'status']) params.delete(key);
      }
      const hadFilter = params.has('rule');
      params.delete('rule');
      if (window.location.pathname !== path || hadFilter) {
        const search = params.toString();
        window.history.pushState({ route: r }, '', path + (search ? `?${search}` : ''));
      }
    } catch { /* SSR / unsupported history: state still updates */ }
  };

  // Approvals filtered to one automation: /dashboard/approvals?rule=<id>. The
  // link from an automation row and the link in the notice email both land here.
  const [approvalsRule, setApprovalsRule] = useState(() => readQuery(searchParams, 'rule'));
  const openApprovalsForRule = (ruleId) => {
    setRouteState('approvals');
    setSidebarOpen(false);
    setApprovalsRule(ruleId);
    try {
      window.history.pushState({ route: 'approvals' }, '', `${sectionToPath('approvals')}?rule=${encodeURIComponent(ruleId)}`);
    } catch { /* SSR / unsupported history: state still updates */ }
  };

  // The one list of waiting approvals: the dashboard's shared cache of
  // GET /api/approvals (data/dashboardData). The sidebar, the automation rows
  // and the queue all count from it, and the queue writes its decisions
  // through the same cache, so every count moves at once. It refreshes on
  // mount and when the tab comes back, like every other cached read.
  const approvalsQueue = useDashboardData('/api/approvals');
  const pendingApprovals = useMemo(
    () => (Array.isArray(approvalsQueue.data?.approvals) ? approvalsQueue.data.approvals : []),
    [approvalsQueue.data],
  );

  // Bumped to remount the help section when the connect modal sends someone
  // there with a new topic, so it refetches with the new form seed.
  const [helpKey, setHelpKey] = useState(0);

  // Fetch the signature editor once the dashboard has gone idle.
  //
  // The editor and its sanitiser (TipTap, ProseMirror, DOMPurify) are no longer
  // in the page's own JavaScript; they load on demand (see
  // signature-editor-loader.mjs). On demand alone would mean the first inbox
  // modal opened after a page load waits on the network. Asking for them here,
  // as soon as the browser has nothing better to do, means that in ordinary use
  // they are already in memory before anyone can reach an inbox row, and
  // opening the modal and saving behave exactly as when they were bundled. The
  // page still becomes interactive without them, which is the saving.
  //
  // `timeout` caps how long a busy page can put it off. Safari has no
  // requestIdleCallback, so there a short timer stands in.
  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(() => warmSignatureEditor(), { timeout: 2000 });
      return () => window.cancelIdleCallback(handle);
    }
    const timer = setTimeout(() => warmSignatureEditor(), 200);
    return () => clearTimeout(timer);
  }, []);

  // Keep the active section in sync with browser back/forward navigation.
  useEffect(() => {
    const onPopState = () => {
      const segment = window.location.pathname.replace(/^\/dashboard\/?/, '').split('/')[0];
      const resolved = pathSegmentToSection(segment);
      setRouteState(resolved ?? 'overview');
      setApprovalsRule(new URLSearchParams(window.location.search).get('rule'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  // Make workspace stateful so that a rename (PATCH /api/workspaces/[id])
  // is immediately reflected in the sidebar name + breadcrumb without a page reload.
  const [editedWorkspace, setWorkspace] = useState(serverWorkspace ?? null);
  // Other people's personal mailboxes (metadata, owners/admins only). Kept in
  // state so a removal that moves someone's mailboxes out updates the
  // Members page counts without a reload.
  const [hiddenInboxes, setHiddenInboxes] = useState(serverWorkspace?.hiddenInboxes ?? []);
  // Company mailboxes with who can read or send (MCPE-3) and personal
  // mailboxes as a count per person (MCPE-4), from the page. State, so a save
  // on the Members page shows without a reload; adopted again when a
  // router.refresh() hands down new ones.
  const [mailboxAccess, setMailboxAccess] = useState(serverWorkspace?.mailboxAccess ?? null);
  const [personalCounts, setPersonalCounts] = useState(serverWorkspace?.personalCounts ?? {});
  const [accessSyncedFrom, setAccessSyncedFrom] = useState({ access: serverWorkspace?.mailboxAccess, counts: serverWorkspace?.personalCounts, hidden: serverWorkspace?.hiddenInboxes });
  if (
    accessSyncedFrom.access !== serverWorkspace?.mailboxAccess ||
    accessSyncedFrom.counts !== serverWorkspace?.personalCounts ||
    accessSyncedFrom.hidden !== serverWorkspace?.hiddenInboxes
  ) {
    setAccessSyncedFrom({ access: serverWorkspace?.mailboxAccess, counts: serverWorkspace?.personalCounts, hidden: serverWorkspace?.hiddenInboxes });
    setMailboxAccess(serverWorkspace?.mailboxAccess ?? null);
    setPersonalCounts(serverWorkspace?.personalCounts ?? {});
    setHiddenInboxes(serverWorkspace?.hiddenInboxes ?? []);
  }

  /**
   * The workspace as displayed: locally edited fields, but the plan always as
   * the server last reported it.
   *
   * The plan is the one field this component must never hold stale. After a
   * Stripe checkout the browser can arrive before the webhook has updated
   * `workspaces.plan`, and the confirmation panel asks for a refetch; that
   * refetch changes the `serverWorkspace` prop, but state initialised once from
   * a prop would keep the sidebar on the old plan forever. Deriving it here
   * rather than syncing it in an effect means a rename in flight is never
   * clobbered and there are no cascading renders.
   */
  const workspace =
    editedWorkspace && serverWorkspace && editedWorkspace.plan !== serverWorkspace.plan
      ? { ...editedWorkspace, plan: serverWorkspace.plan }
      : editedWorkspace;

  // Initialise from server-fetched data; fallback to empty array so the
  // empty-state UI renders correctly on first run or when fetch fails.
  const [inboxes, setInboxes] = useState(serverInboxes ?? []);
  // The invite welcome checklist (WelcomeChecklist.jsx): whether it is on
  // screen (the Overview then hides its getting-started guide), and how it
  // reports a mailbox's Just for me / For the workspace choice. Starts from
  // the facts the server read for this page, so neither the card nor the
  // guide it replaces appears or vanishes after the first paint.
  const [welcomeVisible, setWelcomeVisible] = useState(() => (
    userRole !== 'owner' && Boolean(user?.id) && welcomeShowsAtLoad(serverWorkspace?.welcome, {
      workspaceId: serverWorkspace?.id ?? '',
      ownInboxCount: (serverInboxes ?? []).filter((i) => (i.ownerUserId ?? i.owner_user_id) === user.id).length,
    })
  ));
  // Dismissed notices (src/lib/notices/dismissed-notices.ts), read on the
  // server so a dismissed banner is never painted. A dismissal hides at once
  // and is saved to the person's account, so it holds on every device.
  const [dismissedNotices, setDismissedNotices] = useState(() => user?.dismissedNotices ?? []);
  const dismissNotices = useCallback((keys) => {
    if (!Array.isArray(keys) || keys.length === 0) return;
    setDismissedNotices((xs) => [...new Set([...xs, ...keys])]);
    fetch('/api/user/dismissed-notices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys }),
    }).catch(() => { /* hidden for this visit; saved again next time it is dismissed */ });
  }, []);
  // The Trustpilot ask gives way to every other notice (lib/notices/
  // review-card.mjs). What was up on arrival stays counted for the whole
  // visit, so closing one thing never brings the ask up in its place.
  const [noticeOnArrival] = useState(() => (
    arrivedWithNotice(searchParams)
    || Boolean(setup)
    || (() => {
      const key = otherAccountDismissKey(serverWorkspace?.otherAccount);
      return key !== null && !(user?.dismissedNotices ?? []).includes(key);
    })()
  ));
  // The welcome checklist saw the first call land: re-read the server data so
  // the Overview's call counts and activity show it without a reload.
  const onWelcomeFirstCall = useCallback(() => { router.refresh(); }, [router]);
  const onInboxVisibilityChanged = useCallback((id, visibility) => {
    setInboxes(xs => xs.map(x => (x.id === id ? { ...x, visibility } : x)));
  }, []);
  // Does this workspace already hold a mailbox on a company domain? Decided
  // ONCE, here, from the live inbox list, and handed as the same boolean to the
  // two surfaces that sell at the inbox cap (the ConnectModal's panel and the
  // notice on the Inboxes page), so they cannot classify one workspace two
  // ways. It has to be decided from what is ALREADY connected: the panel is
  // drawn the moment the modal opens, before a new address has been typed.
  //
  // The account email is OR-ed in for the OWNER only. A member's own address
  // says nothing about who pays for the workspace.
  const businessShaped = isBusinessShapedWorkspace({
    inboxes,
    ownerEmail: serverWorkspace?.isOwner === true ? user?.email : null,
  });
  // Initialise from server-fetched API keys; empty array on first run or error.
  const [keys, setKeys] = useState(serverApiKeys ?? []);
  const [members, setMembers] = useState(serverMembers ?? []);
  const [pendingInvites, setPendingInvites] = useState(serverPendingInvites ?? []);

  // Adopt fresh server data when a `router.refresh()` delivers it.
  //
  // These four lists are seeded from props and then mutated optimistically, so
  // without this they were frozen at the values of the first page load: a
  // refresh re-ran the server component, handed down new props, and every one
  // of them was ignored because `useState` only reads its argument on mount.
  // The optimistic row a connect appends carries a `Date.now()` id rather than
  // the real inbox UUID, and it kept that fake id until a full page reload —
  // which is also why Remove and Check on a just-connected inbox hit an id the
  // API has never heard of.
  //
  // The identity check is the point: props only get a new identity when the
  // server component actually re-rendered, so an ordinary client re-render does
  // not stomp on local edits. React's documented "adjust state during render"
  // pattern, not an effect, so the resynced values render in the same pass.
  const [syncedFrom, setSyncedFrom] = useState({ inboxes: serverInboxes, keys: serverApiKeys, members: serverMembers, invites: serverPendingInvites });
  if (
    syncedFrom.inboxes !== serverInboxes ||
    syncedFrom.keys !== serverApiKeys ||
    syncedFrom.members !== serverMembers ||
    syncedFrom.invites !== serverPendingInvites
  ) {
    setSyncedFrom({ inboxes: serverInboxes, keys: serverApiKeys, members: serverMembers, invites: serverPendingInvites });
    if (syncedFrom.inboxes !== serverInboxes) setInboxes(serverInboxes ?? []);
    if (syncedFrom.keys !== serverApiKeys) setKeys(serverApiKeys ?? []);
    if (syncedFrom.members !== serverMembers) setMembers(serverMembers ?? []);
    if (syncedFrom.invites !== serverPendingInvites) setPendingInvites(serverPendingInvites ?? []);
  }
  const [showConnect, setShowConnect] = useState(false);
  // Which control opened the connect modal, from the closed list in
  // lib/analytics/connect-entry-point.mjs. Every opener goes through
  // `openConnect` so none of them can open the modal without naming itself:
  // the funnel used to see nine paywall views seconds after a first connect
  // and could not say which button had been pressed. A value that is not on
  // the list (a click event handed straight to `onConnect`, say) is 'other'.
  const [connectEntry, setConnectEntry] = useState(null);
  // An OAuth connection returns to the bare dashboard. Keep only a short-lived
  // navigation hint in this tab, never any mailbox or invoice details.
  useEffect(() => {
    if (route !== 'invoices' || !showConnect) return;
    const key = 'invoice-connect:' + wsId;
    try {
      const region = new URLSearchParams(window.location.search).get('region');
      window.sessionStorage.setItem(key, JSON.stringify({
        until: Date.now() + 900_000,
        region: /^[A-Z]{2}$/.test(region) ? region : null,
      }));
    } catch { /* optional */ }
    return () => {
      try { window.sessionStorage.removeItem(key); } catch { /* optional */ }
    };
  }, [route, showConnect, wsId]);
  const openConnect = useCallback((entry) => {
    setConnectEntry(parseConnectEntryPoint(entry) ?? 'other');
    setShowConnect(true);
  }, []);
  // The provider a /connect/<slug> landing page sent this person for, resolved
  // into what the ConnectModal preselects. Set at most once per page load (see
  // the first-run effect below) and dropped when the modal closes, so every
  // later opening of the modal is the ordinary one.
  const [connectPreselect, setConnectPreselect] = useState(null);
  // A notice the connect modal opens with, e.g. 'outlook_cancelled'.
  const [connectNotice, setConnectNotice] = useState(null);
  // undefined = not looked at yet, null = nothing (or already spent).
  const connectIntentSlug = useRef(undefined);
  // Servers carried from /tools/email-settings-lookup (intent-carry.mjs).
  const connectIntentSettings = useRef(null);
  // The shareable Microsoft 365 admin-consent link (AdminConsentLinkDialog).
  const [showAdminLink, setShowAdminLink] = useState(false);
  // When set, the ConnectModal opens in reconnect mode for this existing inbox
  // (identity pre-filled and locked; only the password is re-entered).
  const [reconnectInbox, setReconnectInbox] = useState(null);

  // "Still stuck? Contact support" in the connect modal: close the modal and
  // open the help section in place, keeping the modal's query (topic,
  // provider, code) and the #contact anchor in the URL for the section to read.
  const openHelpFromConnect = (href) => {
    setShowConnect(false);
    setReconnectInbox(null);
    setConnectPreselect(null);
    setSidebarOpen(false);
    try {
      window.history.pushState({ route: 'help' }, '', href);
    } catch { /* the section still opens; it just has no seed */ }
    setHelpKey((k) => k + 1);
    setRouteState('help');
  };
  const [showCommand, setShowCommand] = useState(false);
  // { planId, interval } while the post-checkout confirmation panel is open.
  const [checkoutSuccess, setCheckoutSuccess] = useState(null);
  // The "what stopped you?" card shown on return from a cancelled checkout.
  const [checkoutCancelled, setCheckoutCancelled] = useState(false);
  const dismissCheckoutCancelled = useCallback(() => setCheckoutCancelled(false), []);
  // Which plan the abandoned checkout was for. Only a Personal one can show the
  // 3-month pass card (treatment arm only; see PersonalPass.jsx).
  const [cancelledPlan, setCancelledPlan] = useState(null);
  const chinaWallets = useChinaWallets();
  const [onboardingClient, setOnboardingClient] = useState(returnedOnboardingClient);
  const [postConnectGuide, setPostConnectGuide] = useState(null);
  const [guideResumeKey, setGuideResumeKey] = useState(0);

  /**
   * Refetch this route's server data.
   *
   * Used by the post-checkout confirmation panel: Stripe redirects the browser
   * and delivers `checkout.session.completed` on its own schedule, so the plan
   * on the workspace row can still be the old one when the dashboard renders.
   * A refresh re-runs the server component and brings back the updated plan and
   * inbox allowance without a full page load.
   */
  const refreshServerData = useCallback(() => {
    router.refresh();
  }, [router]);

  useEffect(() => {
    if (!firstrun) return;
    fetch('/api/onboarding', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'started' }) }).catch(() => {});
  }, [firstrun]);

  const selectOnboardingClient = (client) => {
    setOnboardingClient(client);
    fetch('/api/onboarding', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'client_selected', client }) }).catch(() => {});
  };

  useEffect(() => {
    if (!firstToolEvent) return;
    trackProductEvent('first_mcp_tool_call', firstToolEvent);
    trackProductEvent('activation_completed', { activation_path: firstToolEvent.activation_path });
    fetch('/api/analytics/first-tool-reported', { method: 'POST' }).catch(() => {});
  }, [firstToolEvent]);

  // Global ⌘K / Ctrl+K opens the command palette from anywhere in the dashboard.
  // Escape also closes the mobile sidebar drawer when it is open.
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setShowCommand(v => !v);
        return;
      }
      if (isKey(e, 'Escape')) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [dark, chooseTheme] = usePageTheme();

  // Auto-open Connect modal on first run, with a brief welcome delay.
  //
  // A visitor who came from a provider landing page ("Connect IONOS free")
  // carries that provider here as `?provider=<slug>` and/or in browser storage
  // (lib/connect/intent-carry.mjs). For them the modal opens with that provider
  // preselected, on a first run and on an ordinary sign-in alike. For everyone
  // else `slug` is null and this is the same timer it has always been.
  useEffect(() => {
    if (connectIntentSlug.current === undefined) {
      // Read it and spend it in the same breath: the stored record is removed
      // and the parameter leaves the address bar before anything is shown, so
      // a reload, a dismissal or a finished connection never sees it again.
      // The ref (not the storage) is what a development double-run of this
      // effect reads the second time.
      let slug = null;
      try {
        slug = takeConnectIntent({ search: window.location.search, storage: connectIntentStorage() });
        connectIntentSettings.current = takeConnectSettings(connectIntentStorage());
        const stripped = withoutConnectIntent(window.location.href);
        if (stripped !== window.location.href) window.history.replaceState({}, '', stripped);
      } catch { /* a hint is never worth an error */ }
      connectIntentSlug.current = slug;
    }
    const slug = connectIntentSlug.current;
    const carried = connectIntentSettings.current;

    if (!slug && !carried) {
      if (firstrun || chatReturn) {
        const id = setTimeout(() => openConnect(firstrun ? 'first_run' : 'other'), 400);
        return () => clearTimeout(id);
      }
      return;
    }

    // The registry is 80 KB, so it is loaded only for someone who arrived with
    // a hint, and the modal waits for it: ConnectModal reads `preselect` once,
    // when it mounts. The first-run welcome delay is kept alongside.
    let cancelled = false;
    const welcome = new Promise(resolve => setTimeout(resolve, firstrun ? 400 : 0));
    const resolved = import('@/lib/connect/intent.mjs')
      .then(({ resolveConnectIntent, connectPreselectFor, withCarriedSettings }) =>
        withCarriedSettings(connectPreselectFor(resolveConnectIntent(slug), findMailHostPreset), carried, findMailHostPreset))
      // Failing to load a hint must leave the dashboard exactly as it was.
      .catch(() => null);
    Promise.all([resolved, welcome]).then(([preselect]) => {
      if (cancelled) return;
      connectIntentSlug.current = null;
      connectIntentSettings.current = null;
      // An unknown, unreleased or unsupported provider resolves to null. So
      // does nothing at all: a first run still gets its modal, and an ordinary
      // sign-in gets the dashboard and no modal.
      // At the inbox cap the modal IS the upgrade panel, and a hint never opens
      // a paywall on its own.
      const atCap = planLimits != null && planLimits.maxInboxes != null
        && (serverInboxes?.length ?? 0) >= planLimits.maxInboxes;
      if (preselect && !atCap) {
        setConnectPreselect(preselect);
        openConnect('provider_intent');
      } else if (firstrun || chatReturn) {
        openConnect(firstrun ? 'first_run' : 'other');
      }
    });
    return () => { cancelled = true; };
    // Runs once per `firstrun`; the plan and inbox props it reads are the ones
    // the page loaded with, which is the moment the question is about.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstrun]);

  // Handle ?connected=<provider> and ?error=<code> params injected by OAuth callbacks.
  // "Contact support" on a connect failure that a retry will not fix: the
  // in-app help form, seeded with the provider and error code.
  const contactSupportAction = (provider, code) => ({
    label: tr('app.contactSupport'),
    onClick: () => {
      window.location.assign(supportContactHref(provider, code));
    },
  });

  // MCPE-16: the mailbox just connected is also connected in another
  // MCPEmails account (whose is never said). A warning; the connect stands.
  const connectedElsewhereToast = () => toast({
    message: tr('app.connectedElsewhere'),
    variant: 'warning',
    duration: 0,
    action: { label: tr('app.switchAccount'), onClick: () => { switchAccount('/dashboard'); } },
  });

  useEffect(() => {
    const connectedParam = readQuery(searchParams, 'connected');
    let invoiceReturn = null;
    if (connectedParam || readQuery(searchParams, 'error')) {
      try {
        const key = 'invoice-connect:' + wsId;
        const hint = JSON.parse(window.sessionStorage.getItem(key) || 'null');
        if (connectedParam && hint?.until > Date.now()) invoiceReturn = hint;
        window.sessionStorage.removeItem(key);
      } catch { /* Storage disabled. Use the normal inbox return. */ }
    }
    const errorParam = readQuery(searchParams, 'error');
    const adminConsentParam = readQuery(searchParams, 'admin_consent');
    const signupMethod = readQuery(searchParams, 'signup_method');

    // A browser beacon only; signups are counted from the database
    // (product_funnel_events stage 'signup_completed'), see src/lib/analytics.mjs.
    if (signupMethod === 'google' || signupMethod === 'github' || signupMethod === 'microsoft') {
      trackProductEvent('signup_completed', { method: signupMethod });
    }

    if (connectedParam) {
      trackProductEvent('inbox_connected', {
        provider: connectedParam === 'generic' ? 'imap' : connectedParam,
        connection_method: connectionMethodForCallback(connectedParam),
      });
      const label = connectedParam.charAt(0).toUpperCase() + connectedParam.slice(1);
      toast({ message: tr('app.connectedSuccess', { provider: label }), variant: 'success' });
      if (readQuery(searchParams, 'elsewhere') === '1') connectedElsewhereToast();
      // Routes once off the ?connected= param the OAuth callback redirects back with.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRouteState(invoiceReturn ? 'invoices' : returnedOnboardingClient ? 'overview' : 'inboxes');
      // Came from a chat link before the Microsoft sign-in: back to the chat.
      // The setup dialog handles a chat link's return itself.
      const fromChat = setup ? null : takeChatReturn();
      if (fromChat) setChatDone(fromChat);
    } else if (readQuery(searchParams, 'connect') === 'second_inbox') {
      // Onboarding Flow B, B1: "Connect your other inbox" on It works, for a
      // workspace already at its inbox cap. The modal opens on the existing
      // upgrade panel (consumer or business wording, monthly with annual
      // beside it, Continue on Free). No toast: nothing went wrong.
      setRouteState('inboxes');
      openConnect('second_inbox');
    } else if (errorParam === 'inbox_limit_reached') {
      // The provider OAuth callbacks redirect here carrying the error code and
      // nothing else, so this path must not depend on a count or a max.
      toast({
        message: tr('app.inboxLimitReached', { plan: planDisplayName(workspace?.plan) }),
        variant: 'warning',
      });
      // Re-open the connect modal in its upgrade state. The user came here
      // trying to add a mailbox; sending them to an inbox list with a toast
      // makes them find the offer themselves, and the two instrumented
      // checkouts we have both came from people pushed at a card form before
      // they wanted anything. The offer belongs where the intent already is.
      setRouteState('inboxes');
      openConnect('other');
    } else if (errorParam === 'admin_consent_required') {
      // Microsoft refused before the user ever saw a consent screen: their
      // organisation's default policy does not let employees approve mailbox
      // access. Nothing they can do in our UI fixes this, so the message names
      // the real next step (their IT admin) instead of reading as a failure on
      // their side. Held open rather than auto-dismissed: it carries an action
      // the person has to take somewhere else.
      //
      // The action opens a dialog with a real, copyable link: the admin who
      // can clear this usually has no MCPEmails account, so "send it to them"
      // has to produce something that can be sent.
      toast({
        message: tr('app.adminConsentRequired'),
        variant: 'warning',
        duration: 0,
        action: {
          label: tr('app.adminConsentAction'),
          onClick: () => setShowAdminLink(true),
        },
      });
      setRouteState('inboxes');
    } else if (errorParam === 'admin_consent_failed') {
      // The signed-in user followed their own approval link ("I'm the admin,
      // approve now") and Microsoft did not come back with a grant. Usually
      // they are not an admin after all, so the action reopens the link dialog
      // to send it to someone who is.
      toast({
        message: tr('app.adminConsentFailed'),
        variant: 'error',
        duration: 0,
        action: {
          label: tr('app.adminConsentFailedAction'),
          onClick: () => setShowAdminLink(true),
        },
      });
      setRouteState('inboxes');
    } else if (errorParam === 'outlook_email_missing') {
      // Microsoft signed the person in but returned no usable email address to
      // attach the inbox to. Retrying the same account fails the same way, so
      // the message points at another account or support, and stays open.
      toast({ message: tr('app.outlookEmailMissing'), variant: 'error', duration: 0, action: contactSupportAction('outlook', errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'inbox_exists_other_provider') {
      // The address is already connected through a different provider (e.g.
      // IMAP, then an Outlook or Gmail sign-in with the same address). The
      // callback refused rather than overwrite a working inbox, so nothing
      // changed; the message says so and how to switch on purpose. Held open:
      // the fix is an action elsewhere on the page.
      toast({ message: tr('app.inboxExistsOtherProvider'), variant: 'warning', duration: 0 });
      setRouteState('inboxes');
    } else if (errorParam === 'private_inbox_limit_reached') {
      // Business per-person cap on PRIVATE mailboxes (lib/plans/
      // check-private-inbox-limit.ts). Upgrading does not lift it; making a
      // mailbox company-wide does, so no upgrade panel.
      toast({ message: tr('app.privateInboxLimitReached'), variant: 'warning', duration: 0 });
      setRouteState('inboxes');
    } else if (errorParam === 'inbox_owned_by_other') {
      // The address is already connected in this workspace as somebody
      // else's private mailbox (lib/inboxes/visibility.ts). The callback
      // refused rather than overwrite their connection; nothing changed.
      toast({ message: tr('app.inboxOwnedByOther'), variant: 'warning', duration: 0 });
      setRouteState('inboxes');
    } else if (errorParam === 'outlook_shared_access') {
      toast({ message: tr('app.outlookSharedAccess'), variant: 'warning', duration: 0 });
      setRouteState('inboxes');
    } else if (errorParam === 'outlook_no_mailbox') {
      // Microsoft signed the person in, but the account has no Exchange Online
      // mailbox, so no inbox was created. The same account gives the same
      // answer, so the message points at IMAP; a first connect shows
      // Microsoft's account picker, so it also says to retry with the right
      // account in case the wrong one was chosen.
      toast({ message: tr('app.outlookNoMailbox'), variant: 'error', duration: 0, action: contactSupportAction('outlook', errorParam) });
      setRouteState('inboxes');
    } else if (adminConsentParam === 'granted') {
      // The tenant-wide approval went through. That grants nothing by itself:
      // no mailbox is attached until someone runs the normal Outlook connect,
      // so the toast says so and offers the connect modal straight away.
      toast({
        message: tr('app.adminConsentGranted'),
        variant: 'success',
        duration: 0,
        action: {
          label: tr('app.adminConsentGrantedAction'),
          onClick: () => openConnect('other'),
        },
      });
      setRouteState('inboxes');
    } else if (errorParam === 'gmail_oauth_unavailable') {
      // /auth/gmail refused a NEW Gmail connection through Google sign-in: it
      // is Pro and Business only, and closes when the unverified Google
      // client's lifetime cap is nearly spent (src/lib/oauth/gmail-oauth-gate.ts).
      // Open the modal on the Gmail card, where the app password path works on
      // every plan.
      toast({ message: tr('app.gmailOauthUnavailable'), variant: 'info', duration: 0 });
      setConnectPreselect({ card: 'gmail' });
      openConnect('other');
      setRouteState('inboxes');
    } else if (errorParam === 'token_exchange_failed') {
      toast({ message: tr('app.tokenExchangeFailed'), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'insufficient_role') {
      // The provider OAuth callbacks redirect here when a workspace VIEWER
      // completes a connect flow. Read-only members cannot attach a mailbox.
      toast({ message: tr('app.insufficientRole'), variant: 'error' });
      setRouteState('inboxes');
    } else if (errorParam === 'outlook_cancelled') {
      // Declined on Microsoft's consent screen. Reopen the connect modal on
      // the Outlook card with a panel that says so and retries in place,
      // rather than a four-second toast.
      setConnectNotice('outlook_cancelled');
      openConnect('other');
      setRouteState('inboxes');
    } else if (errorParam === 'mail_oauth_no_mail_access') {
      // Signed in to Yahoo/AOL, but the token could not open the mailbox over
      // IMAP (Yahoo had not granted our app its mail scopes), so nothing was
      // saved. The app password still works; the message says so.
      toast({ message: tr('app.mailOauthNoMailAccess'), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'mail_oauth_email_missing') {
      toast({ message: tr('app.mailOauthEmailMissing'), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'zoho_imap_disabled') {
      // Signed in with Zoho, but IMAP is off for the account (or its plan has
      // none, like Zoho Mail Free), so no inbox was created.
      // The link is Zoho's own page on turning IMAP on.
      toast({
        message: tr('app.zohoImapDisabled'),
        variant: 'error',
        duration: 0,
        link: { label: tr('connect.fix.link.imapSetting', { provider: 'Zoho' }), href: ZOHO_IMAP },
        action: contactSupportAction(null, errorParam),
      });
      setRouteState('inboxes');
    } else if (errorParam === 'fastmail_imap_refused') {
      // Signed in with Fastmail, but the token could not open IMAP, so no
      // inbox was created. The app-password form still works.
      toast({ message: tr('app.fastmailImapRefused'), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'zoho_no_mailbox') {
      // Signed in with Zoho, but the Zoho account has no Zoho Mail mailbox
      // (Zoho answers the account lookup with HTTP 500 until Mail is set up),
      // so no inbox was created.
      toast({ message: tr('app.zohoNoMailbox'), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    } else if (errorParam === 'cancelled') {
      toast({ message: tr('app.connectionCancelled'), variant: 'info' });
      setRouteState('inboxes');
    } else if (errorParam) {
      toast({ message: tr('app.connectionFailed', { error: errorParam }), variant: 'error', duration: 0, action: contactSupportAction(null, errorParam) });
      setRouteState('inboxes');
    }

    if (connectedParam || errorParam || adminConsentParam || signupMethod || readQuery(searchParams, 'connect') === 'second_inbox') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('connect');
        url.searchParams.delete('connected');
        url.searchParams.delete('elsewhere');
        url.searchParams.delete('error');
        url.searchParams.delete('admin_consent');
        url.searchParams.delete('signup_method');
        url.searchParams.delete('onboarding_client');
        // Preserve the original deep link for signup-only returns. Mailbox
        // OAuth callbacks land on /dashboard, so reflect the selected section.
        if (connectedParam || errorParam || adminConsentParam || readQuery(searchParams, 'connect') === 'second_inbox') {
          url.pathname = sectionToPath(invoiceReturn ? 'invoices' : connectedParam && returnedOnboardingClient ? 'overview' : 'inboxes');
          if (/^[A-Z]{2}$/.test(invoiceReturn?.region)) url.searchParams.set('region', invoiceReturn.region);
        }
        window.history.replaceState({}, '', url.toString());
      } catch { /* ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Confirm the purchase when returning from Stripe Checkout.
  // Stripe appends ?checkout=success&plan=<planId> or ?checkout=cancelled.
  //
  // A four second toast in the bottom right corner is not a purchase
  // confirmation. It fires only once the dynamic server render and hydration
  // have both finished, it lands diagonally opposite everything the buyer is
  // reading, and this effect then strips the params, so after those four
  // seconds nothing in the product acknowledges the payment at all. Success
  // now opens a persistent panel instead. A cancelled checkout needs no
  // acknowledgement, but it is the one moment to learn why someone who wanted
  // to pay did not, so it opens a small, ignorable feedback card where the
  // toast used to be (CheckoutCancelFeedback).
  useEffect(() => {
    const checkoutParam = readQuery(searchParams, 'checkout');
    if (!checkoutParam) return;
    if (checkoutParam === 'success') {
      const planParam = readQuery(searchParams, 'plan');
      // Only a real paid tier opens the panel. An unrecognised value means a
      // hand-edited or stale URL, so fall back to the old toast rather than
      // congratulating someone on a plan that does not exist.
      const isPaidPlan = !!planParam && planParam !== 'free' && PLAN_LADDER.includes(planParam);
      if (isPaidPlan && !checkoutAlreadyAcknowledged(planParam)) {
        // The interval is not in the return URL today. When the checkout route
        // starts appending it, the panel picks it up and shows price and
        // renewal date; until then it renders without those two rows.
        const intervalParam = readQuery(searchParams, 'interval');
        // A Business founder purchase (checkout-core adds offer=founder). The
        // panel may only quote a price when the founder amounts are on this
        // page; once the plan has landed they are not, and the price rows are
        // left out rather than showing the $39 nobody was charged.
        const founderPurchase = readQuery(searchParams, 'offer') === 'founder';
        const priceKnown =
          !founderPurchase ||
          Boolean(stripePrices?.pro?.founder) ||
          stripePrices?.pro?.founderSubscriber === true;
        // The return URL is a one-shot signal that only exists on the client,
        // and the panel is an overlay: deriving it during render instead would
        // put a server render that shows nothing against a client render that
        // shows a dialog, which is a hydration mismatch.
        // `currency=eur` is an optional hint a EUR checkout can append to its
        // return URL; allow-listed, anything else keeps the USD wording.
        const currencyParam = readQuery(searchParams, 'currency');
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCheckoutSuccess({
          planId: planParam,
          // A BRL (Brazil), JPY (Japan) or INR (India) checkout was charged in
          // that currency: the USD price rows would quote a price nobody paid,
          // so they are left out.
          interval:
            priceKnown && currencyParam !== 'brl' && currencyParam !== 'jpy' && currencyParam !== 'inr' && (intervalParam === 'month' || intervalParam === 'year')
              ? intervalParam
              : null,
          currency: currencyParam === 'eur' ? 'eur' : 'usd',
        });
        rememberCheckoutAcknowledged(planParam);
      } else if (!isPaidPlan) {
        toast({
          message: tr('app.checkoutSuccess', { plan: tr('app.checkoutSuccessPlanFallback') }),
          variant: 'success',
        });
      }
    } else if (checkoutParam === 'cancelled') {
      // One-shot signal from the return URL, client only: same reasoning as
      // the success panel above.
      setCheckoutCancelled(true);
      setCancelledPlan(readQuery(searchParams, 'plan'));
    }
    // Clean up the query params from the URL without a reload, so a refresh
    // does not replay the confirmation.
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('checkout');
      url.searchParams.delete('plan');
      url.searchParams.delete('interval');
      url.searchParams.delete('offer');
      url.searchParams.delete('currency');
      window.history.replaceState({}, '', url.toString());
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Show welcome toast when a user accepts an invite and lands on the dashboard.
  useEffect(() => {
    const joinedParam = readQuery(searchParams, 'joined');
    if (joinedParam === '1') {
      toast({ message: tr('app.joinedWorkspace'), variant: 'success' });
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('joined');
        window.history.replaceState({}, '', url.toString());
      } catch { /* ignore */ }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Density
  useEffect(() => {
    document.documentElement.setAttribute("data-density", t.density);
  }, [t.density]);

  const counts = {
    inboxes: inboxes.length,
    keys: keys.length,
    members: members.length,
    approvals: waitingLabel(waitingApprovals(pendingApprovals).length, pendingApprovals.length),
  };
  // Inboxes that hold a slot under the plan's inbox cap. A parked inbox
  // (src/lib/billing/parking.ts) is still listed but does not, matching the
  // server's checkInboxLimit.
  const activeInboxCount = inboxes.filter((ib) => !ib.parked).length;

  /**
   * Disconnects an inbox by calling DELETE /api/inboxes/[id].
   *
   * The handler revokes the OAuth token with the provider, clears all
   * credential columns, and soft-deletes the row. This function returns a
   * Promise so the InboxesPage confirmation dialog can await it and stay open
   * on error, giving the user a chance to retry.
   *
   * On success: removes the inbox from local state and shows a success toast.
   * On failure: shows an error toast and re-throws so the dialog stays open.
   */
  const onRemoveInbox = async (id) => {
    try {
      const res = await fetch(`/api/inboxes/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        let message = tr('app.inboxDisconnectFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') message = data.error;
        } catch { /* ignore JSON parse failure */ }
        toast({ message, variant: 'error' });
        throw new Error(message);
      }
      setInboxes(xs => xs.filter(x => x.id !== id));
      toast({ message: tr('app.inboxDisconnected'), variant: 'info' });
      // Pull the server's own view back down: the removal frees a slot against
      // the plan cap, and every count derived server-side has to move with it.
      refreshServerData();
    } catch (err) {
      // Re-throw so the confirmation dialog knows to stay open.
      throw err;
    }
  };

  /**
   * "Make active" on a parked inbox: POST /api/inboxes/swap-parked. The
   * parked inbox comes back and `activeInboxId` (when given) is parked in its
   * place, at most once a day per workspace. Resolves { ok, error,
   * nextSwapAt } for the dialog, which shows a failure as one line; on
   * success local state takes the server's active/parked lists.
   */
  const onSwapParkedInbox = async (parkedInboxId, activeInboxId) => {
    let data = {};
    try {
      const res = await fetch('/api/inboxes/swap-parked', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parkedInboxId, activeInboxId: activeInboxId ?? null }),
      });
      try { data = await res.json(); } catch { /* ignore JSON parse failure */ }
      if (!res.ok) return { ok: false, error: data?.error ?? 'swap_failed', nextSwapAt: data?.next_swap_at ?? null };
    } catch {
      return { ok: false, error: 'swap_failed', nextSwapAt: null };
    }
    const active = new Set(Array.isArray(data.active) ? data.active : []);
    const parked = new Set(Array.isArray(data.parked) ? data.parked : []);
    setInboxes(xs => xs.map(x => (
      active.has(x.id) ? { ...x, parked: false } : parked.has(x.id) ? { ...x, parked: true } : x
    )));
    refreshServerData();
    return { ok: true, error: null, nextSwapAt: data.next_swap_at ?? null };
  };

  /**
   * Checks whether an inbox's stored credentials still work by calling
   * POST /api/inboxes/[id]/check. The server refreshes/validates OAuth tokens
   * (or performs an IMAP login for app-password inboxes) and returns the
   * resulting status. We update local state to reflect the new status unless
   * the check was inconclusive (transient network/provider error).
   */
  const onCheckInbox = async (inbox) => {
    let data = {};
    try {
      const res = await fetch(`/api/inboxes/${inbox.id}/check`, { method: 'POST' });
      try { data = await res.json(); } catch { /* ignore JSON parse failure */ }
      if (!res.ok) {
        toast({ message: data?.error || data?.message || tr('app.connectionCheckFailed'), variant: 'error' });
        return;
      }
    } catch {
      toast({ message: tr('app.connectionCheckFailedRetry'), variant: 'error' });
      return;
    }
    // Reflect the server-confirmed status locally, unless the check could not
    // reach the provider (transient), in which case we leave the row as-is.
    if (!data.transient && data.status) {
      setInboxes(xs => xs.map(x => (
        x.id === inbox.id ? { ...x, status: data.status, lastError: data.lastError ?? null } : x
      )));
    }
    toast({
      message: data.message || (data.ok ? tr('app.connectionHealthy') : tr('app.connectionCheckFailed')),
      variant: data.ok ? 'success' : 'error',
    });
  };

  /**
   * Saves a per-inbox signature via PATCH /api/inboxes/[id]. Returns a Promise
   * so the editor can show in-flight/error state and stay open on failure.
   *
   * `patch` now carries `signature_html` (already sanitized client-side by the
   * rich editor) alongside `signature_text`, `signature_enabled`, and
   * `signature_reply_mode`; the whole object is forwarded to the PATCH route.
   * NOTE: until Phase 3 lands, the route ignores `signature_html` and returns
   * it as null in `data.signature`, so this handler stays forward-compatible —
   * it reads back whatever the server persisted and re-syncs local state to it.
   *
   * On success: merges the server-confirmed signature fields into local state
   * (so the modal reflects source = 'manual' and the saved values) and shows a
   * success toast. On failure: shows an error toast and re-throws.
   */
  // `options.successMessage`: the review setting saves through this same PATCH
  // on its own (inbox settings page), and "Signature saved" would misreport it.
  const onSaveSignature = async (id, patch, options = {}) => {
    let data = {};
    try {
      const res = await fetch(`/api/inboxes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      try { data = await res.json(); } catch { /* ignore JSON parse failure */ }
      if (!res.ok) {
        const message = typeof data?.error === 'string' ? data.error : tr('app.signatureSaveFailed');
        toast({ message, variant: 'error' });
        throw new Error(message);
      }
    } catch (err) {
      if (err instanceof Error && err.message) throw err;
      const message = tr('app.signatureSaveFailed');
      toast({ message, variant: 'error' });
      throw new Error(message);
    }
    const sig = data.signature ?? {};
    setInboxes(xs => xs.map(x => (
      x.id === id
        ? {
            ...x,
            ...('display_name' in patch && 'display_name' in data ? {
              displayName: data.display_name,
              label: data.display_name ?? String(x.address ?? '').split('@')[0],
            } : {}),
            signatureText: sig.signature_text ?? null,
            signatureHtml: sig.signature_html ?? null,
            signatureEnabled: sig.signature_enabled ?? true,
            signatureReplyMode: sig.signature_reply_mode ?? 'first_only',
            signatureEmbedImages: sig.signature_embed_images ?? x.signatureEmbedImages ?? false,
            signatureSource: sig.signature_source ?? 'manual',
            sendApprovalRequired: data.sendApprovalRequired ?? x.sendApprovalRequired ?? false,
            sendReviewMode: data.sendReviewMode ?? x.sendReviewMode ?? 'off',
          }
        : x
    )));
    toast({ message: options.successMessage ?? tr('app.signatureSaved'), variant: 'success' });
  };

  /**
   * Saves the per-inbox sender display name via PATCH /api/inboxes/[id]
   * (`{ display_name }`). Deliberately a separate call from onSaveSignature:
   * the two forms are independent, so saving one never resubmits the other.
   *
   * `value` is the normalised name or null to clear it. On success the
   * server-confirmed `display_name` is merged into local state together with
   * `label`, which the inbox list derives from it (falling back to the
   * address local-part, exactly as the server-side model does). Returns a
   * Promise so the editor can hold its in-flight state and stay open on error.
   */
  const onSaveSenderName = async (id, value) => {
    let data = {};
    try {
      const res = await fetch(`/api/inboxes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: value ?? '' }),
      });
      try { data = await res.json(); } catch { /* ignore JSON parse failure */ }
      if (!res.ok) {
        const message = typeof data?.error === 'string' ? data.error : tr('app.senderNameSaveFailed');
        toast({ message, variant: 'error' });
        throw new Error(message);
      }
    } catch (err) {
      if (err instanceof Error && err.message) throw err;
      const message = tr('app.senderNameSaveFailed');
      toast({ message, variant: 'error' });
      throw new Error(message);
    }
    const displayName = typeof data.display_name === 'string' && data.display_name.length > 0
      ? data.display_name
      : null;
    setInboxes(xs => xs.map(x => (
      x.id === id
        ? { ...x, displayName, label: displayName ?? String(x.address ?? '').split('@')[0] }
        : x
    )));
    toast({ message: tr('app.senderNameSaved'), variant: 'success' });
  };

  /**
   * Saves the per-inbox draft editor preference via PATCH /api/inboxes/[id]
   * (`{ draft_editor_hidden }`).
   *
   * Optimistic, unlike the signature and sender-name saves above, and for a
   * reason: this is a checkbox, so the control IS its own state. Waiting for a
   * round trip before the tick moves reads as a dead checkbox. On failure the
   * previous value is put back from the closure rather than re-derived, so a
   * rejected save cannot leave the screen claiming a preference the database
   * does not hold.
   *
   * `hidden` is the COLUMN sense (true = the card is off). Callers get there
   * through `hiddenFromShown`, never by writing `!checked`.
   */
  const onSaveDraftEditorHidden = async (id, hidden) => {
    const previous = inboxes.find(x => x.id === id)?.draftEditorHidden ?? false;
    setInboxes(xs => xs.map(x => (x.id === id ? { ...x, draftEditorHidden: hidden } : x)));
    let data = {};
    try {
      const res = await fetch(`/api/inboxes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft_editor_hidden: hidden }),
      });
      try { data = await res.json(); } catch { /* ignore JSON parse failure */ }
      if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : '');
    } catch (err) {
      setInboxes(xs => xs.map(x => (x.id === id ? { ...x, draftEditorHidden: previous } : x)));
      const message = err instanceof Error && err.message
        ? err.message
        : tr('app.draftEditorSaveFailed');
      toast({ message, variant: 'error' });
      throw new Error(message);
    }
    toast({ message: tr('app.draftEditorSaved'), variant: 'success' });
  };

  /**
   * Merges a saved connection-type change (Advanced > Connection type, which
   * calls PATCH /api/inboxes/[id]/connection itself) into the inbox list, so
   * the detail view and the row read the new type without a reload.
   */
  const onInboxConnectionChanged = (id, fields) => {
    setInboxes(xs => xs.map(x => (x.id === id ? { ...x, ...fields, hasImap: true } : x)));
  };

  /**
   * Restarts the OAuth (or app-password) flow for an errored inbox.
   *
   * For OAuth inboxes: navigate to the provider's server-side initiation
   * route. The callback handler upserts the existing row so the inbox ID
   * and audit history are preserved.
   *
   * For Fastmail app-password inboxes (hasImap === true): navigate to the
   * standalone app-password form which submits to POST /api/inboxes/fastmail-app-password.
   */
  const onReconnectInbox = (inbox) => {
    const oauthRoutes = {
      gmail: '/auth/gmail',
      outlook: '/auth/outlook',
    };
    // IMAP inboxes connected with a provider sign-in (no password) restart
    // that sign-in; the callback upserts the same row by address.
    const imapOAuthRoutes = {
      fastmail: '/auth/fastmail',
      zoho: '/auth/zoho',
      yahoo: '/auth/mail-oauth?provider=yahoo',
      aol: '/auth/mail-oauth?provider=aol',
    };
    const imapOAuthRoute = inbox.imapOAuth ? imapOAuthRoutes[inbox.service] : null;
    if (imapOAuthRoute) {
      window.location.href = taskView ? imapOAuthRoute + (imapOAuthRoute.includes('?') ? '&' : '?') + 'view=task' : imapOAuthRoute;
    } else if (inbox.hasImap) {
      // Re-open the SAME connect form this inbox was created with, pre-filled and
      // identity-locked. Previously this navigated EVERY IMAP inbox to the
      // Fastmail app-password page regardless of its real provider/host, which
      // both showed the wrong form and left an empty login field for the browser
      // to autofill with another account's saved login (the wrong-mailbox bug).
      setReconnectInbox(inbox);
      openConnect('reconnect');
    } else {
      // The inbox id marks this as a reconnect: /auth/gmail pre-selects the
      // account and skips the gate that applies to NEW Gmail sign-in
      // connections (src/lib/oauth/gmail-oauth-gate.ts).
      const route = oauthRoutes[inbox.provider] ?? '/auth/gmail';
      const destination = new URL(route, window.location.origin);
      if (inbox.id) destination.searchParams.set('inbox', inbox.id);
      if (taskView) destination.searchParams.set('view', 'task');
      window.location.href = destination.href;
    }
  };

  /**
   * Soft-deletes (revokes) an API key via PATCH /api/workspaces/api-keys/[id]/revoke.
   * Removes the key from local state immediately (optimistic) and shows a toast.
   * If the server call fails, the key is restored and an error toast is shown.
   */
  const onRevokeKey = async (id) => {
    // Optimistic: remove from list immediately.
    const previous = keys;
    setKeys(xs => xs.filter(x => x.id !== id));
    try {
      const res = await fetch(`/api/api-keys/${id}/revoke`, { method: 'PATCH' });
      if (!res.ok) {
        let message = tr('app.apiKeyRevokeFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') message = data.error;
        } catch { /* ignore JSON parse failure */ }
        setKeys(previous);
        toast({ message, variant: 'error' });
        // Re-throw so the confirmation dialog knows to stay open.
        throw new Error(message);
      }
      toast({ message: tr('app.apiKeyRevoked'), variant: 'info' });
    } catch (err) {
      // Only restore + toast for network-level failures; API failures already
      // handled above (key already restored, toast already shown).
      if (err instanceof TypeError) {
        // TypeError = network failure (fetch itself threw)
        setKeys(previous);
        toast({ message: tr('app.apiKeyRevokeFailed'), variant: 'error' });
      }
      // Re-throw so the confirmation dialog knows to stay open.
      throw err;
    }
  };

  /**
   * Updates an existing key's scopes and inbox access via PATCH /api/api-keys/[id].
   *
   * Called by KeysPage > EditConnectionModal on save. `inboxIds` is null for
   * "all inboxes" or a non-empty array of inbox ids for an explicit allowlist.
   * On success the row is updated in local state so the change is reflected
   * immediately without a reload. Throws on API error so the modal can surface
   * an inline message.
   */
  const onUpdateKey = async (id, { scopes, inboxIds }) => {
    const res = await fetch(`/api/api-keys/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scopes, inboxIds }),
    });
    if (!res.ok) {
      let message = tr('app.apiKeyUpdateFailed');
      try {
        const data = await res.json();
        if (typeof data?.error === 'string') message = data.error;
      } catch { /* ignore JSON parse failure */ }
      throw new Error(message);
    }
    const updated = await res.json(); // { id, scopes, inboxIds, ... }
    setKeys(xs => xs.map(x => (x.id === id ? { ...x, scopes: updated.scopes, inboxIds: updated.inboxIds } : x)));
    toast({ message: tr('app.apiKeyUpdated'), variant: 'success' });
  };

  /**
   * A mailbox has just been verified and saved.
   *
   * `connectionMethod` and `transport` both come from ConnectModal, which is
   * the only place that knows them: it picked the endpoint, and it read the
   * route's answer.
   *
   * @param {'imap'|'app_password'} [connectionMethod] - Which connector was
   *   used. Falls back to 'app_password' only for a caller that predates the
   *   field; every current caller sends one.
   * @param {object|null} [transport] - Present only when the route reports that
   *   the settings it connected on are not the ones that were submitted.
   */
  const onConnect = ({ label, provider, address, connectionMethod, transport, savedHost = null, keepOpen = false, connectedElsewhere = false }) => {
    // This used to say 'app_password' unconditionally, which is wrong for the
    // generic IMAP connector: 'imap' is the largest provider bucket on this
    // event, so the connection-method split was wrong for most of the rows it
    // had. It is not a cosmetic label either. It is the field that says
    // whether the app-password default is carrying the traffic OAuth used to.
    trackProductEvent('inbox_connected', {
      provider,
      connection_method: connectionMethod ?? 'app_password',
    });
    // Optimistic update: the real row will appear on next page load via router.refresh().
    const next = { id: String(Date.now()), label, address: address || label, provider, status: "active", calls: 0 };
    // On a reconnect the row already exists — update it in place (clear the error,
    // mark active) instead of appending a duplicate. Match on the address.
    setInboxes(xs => {
      const idx = xs.findIndex(x => x.address && address && x.address.toLowerCase() === address.toLowerCase());
      if (idx !== -1) {
        const copy = xs.slice();
        copy[idx] = { ...copy[idx], status: "active", lastError: null };
        return copy;
      }
      return [...xs, next];
    });
    // Came from a chat link: the next step is the chat, not the client guide.
    if (reconnectInbox == null) {
      const fromChat = takeChatReturn();
      if (fromChat) setChatDone(fromChat);
    }
    setReconnectInbox(null);
    // `keepOpen`: a first inbox, and the modal moves on to its "Now connect
    // your AI app" screen; it closes from there (onOpenClientGuide or Later).
    if (!keepOpen) {
      setShowConnect(false);
      setConnectEntry(null);
      setConnectPreselect(null);
      setConnectNotice(null);
    }
    // Say which settings the mailbox is actually on, when they are not the ones
    // the user submitted. All three connect routes autodetect the transport and
    // store what worked, and they have always reported it back; nothing read
    // the answer, so someone who typed 993 implicit TLS and was connected on
    // 143 STARTTLS closed a form still showing 993 and heard only "connected".
    //
    // Still a success toast, and it still leads with the connection working.
    // The settings are stated, not apologised for: nothing went wrong, and the
    // only person who needs the sentence is the one who would otherwise find a
    // different number on the Inboxes page later and have to work out why.
    if (savedHost) {
      // The typed server name failed the certificate check and we connected
      // with the name the certificate is for. The Inboxes page will show it,
      // so say why once.
      toast({ message: tr('app.inboxConnectedHost', { label, host: savedHost }), variant: 'success', duration: 10000 });
    } else if (transport) {
      // A receive-only or send-only connection has one half, and its other
      // port comes back null; reciting "SMTP null" would be worse than nothing.
      const hasImapPort = transport.imapPort != null;
      const hasSmtpPort = transport.smtpPort != null;
      const adjustedKey = hasImapPort && hasSmtpPort
        ? 'app.inboxConnectedAdjusted'
        : hasImapPort ? 'app.inboxConnectedAdjustedImap' : 'app.inboxConnectedAdjustedSmtp';
      toast({
        message: tr(adjustedKey, {
          label,
          imapPort: String(transport.imapPort),
          imapSecurity: securityLabel(tr, transport.imapSecurity),
          smtpPort: String(transport.smtpPort),
          smtpSecurity: securityLabel(tr, transport.smtpSecurity),
        }),
        variant: 'success',
        // Longer than the default: it carries four values a reader may want to
        // note down, and the default success dismissal is tuned for a sentence
        // with none.
        duration: 10000,
      });
    } else {
      toast({ message: tr('app.inboxConnectedSuccess', { label }), variant: 'success' });
    }
    if (connectedElsewhere) connectedElsewhereToast();
    if (route !== 'invoices' && !keepOpen && (firstrun || onboardingClient)) {
      // Continue the chosen-client guide instead of dropping every provider
      // into a generic API-key screen.
      setGuideResumeKey(value => value + 1);
      setTimeout(() => setRoute("overview"), 600);
    }
    // Replace the optimistic row with the real one. The comment above promised
    // this happened "on next page load", which meant the row kept a synthetic
    // id, and the plan's remaining inbox allowance stayed at its pre-connect
    // value, for as long as the user stayed on the dashboard.
    refreshServerData();
  };

  /**
   * Creates a new API key via POST /api/api-keys.
   *
   * Called by KeysPage > CreateKeyModal on submit. Returns the full response
   * object including rawKey (which is included in the response exactly once).
   * The KeysPage shows the rawKey in the KeyRevealModal and calls onKeyCreated
   * after the user acknowledges.
   *
   * Throws on API error so CreateKeyModal can surface an inline error message.
   */
  const onCreateKey = async (name, scopes) => {
    const res = await fetch('/api/api-keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, scopes, workspaceId: workspace.id }),
    });
    if (!res.ok) {
      let message = tr('app.apiKeyCreateFailed');
      try {
        const data = await res.json();
        if (typeof data?.error === 'string') message = data.error;
      } catch { /* ignore JSON parse failure */ }
      throw new Error(message);
    }
    return res.json(); // { id, name, keyPrefix, scopes, createdAt, lastUsedAt, expiresAt, rawKey }
  };

  /**
   * Called by KeysPage after the user acknowledges the key reveal modal.
   * Adds the new key row (without rawKey) to local state and shows a toast.
   */
  const onKeyCreated = (keyRow) => {
    // The creator is the person who just made it; the POST response does not
    // carry it, and the Keys page needs it to offer Edit/Revoke on this row.
    setKeys(xs => [{ createdBy: user?.id ?? null, ...keyRow }, ...xs]);
    toast({
      message: tr('app.apiKeyCreated'),
      variant: 'success',
    });
  };

  /** Send a workspace invite via POST /api/workspaces/invite. */
  const onInviteMember = async (email, role) => {
    const res = await fetch('/api/workspaces/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id, email, role }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? tr('app.inviteSendFailed'));
    // Optimistically add to pending invites list. Normalize to the same shape
    // the server loader returns ({ id, ... }); the POST response names the id
    // `inviteId`, and MembersPage / onCancelInvite key off `id`.
    setPendingInvites(xs => [{
      id:        data.inviteId,
      email:     data.email,
      role:      data.role,
      expiresAt: data.expiresAt,
      createdAt: data.createdAt,
      // The invite row is stored even when the email did not go out (refused
      // by Resend, or skipped by a test environment's allowlist), so a 201 is
      // not proof the person was told. The server's verdict rides on the row,
      // and so does the accept link, so MembersPage can say why and let the
      // admin copy the link instead of waiting seven days for an accept.
      emailStatus: data.emailStatus ?? (data.emailDelivered === false ? 'failed' : 'sent'),
      emailError:  data.emailError ?? null,
      inviteUrl:   data.inviteUrl ?? null,
    }, ...xs]);
    if (data.emailDelivered === false) {
      toast({ message: tr('app.inviteNotEmailed', { email }), variant: 'warning' });
    } else {
      toast({ message: tr('app.inviteSent', { email }), variant: 'success' });
    }
  };

  /** Re-send a pending invite via POST /api/workspaces/invite-resend/[id]. */
  const onResendInvite = async (inviteId) => {
    const res = await fetch(`/api/workspaces/invite-resend/${inviteId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id }),
    });
    const data = await res.json().catch(() => ({}));
    // A resend whose email did not go out still minted a new link: keep it on
    // the row with the reason, so the admin can copy it.
    if (!res.ok && data.error_code !== 'invite_email_failed') {
      throw new Error(data.error ?? tr('app.inviteResendFailed'));
    }
    // The resend mints a NEW token and a fresh 7-day window, so the row's
    // expiry moves and its delivery state is replaced.
    setPendingInvites(xs => xs.map(x => (
      x.id === inviteId ? {
        ...x,
        expiresAt:   data.expiresAt ?? x.expiresAt,
        emailStatus: data.emailStatus ?? (res.ok ? 'sent' : 'failed'),
        emailError:  data.emailError ?? null,
        inviteUrl:   data.inviteUrl ?? null,
      } : x
    )));
    if (res.ok) {
      toast({ message: tr('app.inviteResent', { email: data.email ?? '' }), variant: 'success' });
    } else {
      toast({ message: tr('app.inviteNotEmailed', { email: data.email ?? '' }), variant: 'warning' });
    }
  };

  /**
   * A fresh accept link for the admin to share by hand, no email (the resend
   * route with sendEmail: false). Only the token's hash is stored, so an old
   * link cannot be shown again; links in earlier emails stop working.
   */
  const onCopyInviteLink = async (inviteId) => {
    const res = await fetch(`/api/workspaces/invite-resend/${inviteId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id, sendEmail: false }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.inviteUrl) throw new Error(data.error ?? tr('app.inviteLinkFailed'));
    setPendingInvites(xs => xs.map(x => (
      x.id === inviteId ? {
        ...x,
        expiresAt:   data.expiresAt ?? x.expiresAt,
        emailStatus: 'link',
        emailError:  null,
        inviteUrl:   data.inviteUrl,
      } : x
    )));
    return data.inviteUrl;
  };

  /** Cancel a pending invite via DELETE /api/workspaces/invite/[token]. */
  const onCancelInvite = async (inviteId) => {
    // We don't have the raw token client-side, so call a dedicated cancel-by-id endpoint.
    // Use the invite's id as the "token" placeholder; the route accepts workspaceId for auth.
    // For now, optimistically remove and call the token endpoint isn't available without the token.
    // Instead POST to a cancel-by-id route pattern, handled by deleting via invite id.
    const res = await fetch(`/api/workspaces/invite-cancel/${inviteId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast({ message: data.error ?? tr('app.inviteCancelFailed'), variant: 'error' });
      return;
    }
    setPendingInvites(xs => xs.filter(x => x.id !== inviteId));
    toast({ message: tr('app.inviteCancelled'), variant: 'info' });
  };

  /** Remove a member via DELETE /api/workspaces/members/[userId]. */
  const onRemoveMember = async (userId) => {
    const res = await fetch(
      `/api/workspaces/members/${userId}?workspaceId=${encodeURIComponent(workspace.id)}`,
      { method: 'DELETE' },
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? tr('app.memberRemoveFailed'));
    setMembers(xs => xs.filter(x => x.userId !== userId));
    // Their personal mailboxes left with them; company ones they connected
    // stay, and their own access rows go (the DB drops them on leaving).
    setPersonalCounts(counts => {
      const next = { ...counts };
      delete next[userId];
      return next;
    });
    setMailboxAccess(list => (Array.isArray(list)
      ? list.map(m => (Array.isArray(m.grants) ? { ...m, grants: m.grants.filter(g => g.userId !== userId) } : m))
      : list));
    if (data.mailboxesMoved > 0) {
      setInboxes(xs => xs.filter(x => !(x.ownerUserId === userId && x.visibility === 'private')));
      setHiddenInboxes(xs => xs.filter(x => x.ownerUserId !== userId));
    }
    toast({
      message: data.mailboxesMoved > 0
        ? tr('app.memberRemovedWithMailboxes', { count: data.mailboxesMoved })
        : tr('app.memberRemoved'),
      variant: 'info',
    });
  };

  /**
   * Who can read and who can send from a company mailbox, via
   * PUT /api/inboxes/[id]/access with only the changed rows (owner/admin).
   * When the caller's own access flips (an admin adding themselves), the
   * page is refreshed so the Inboxes list follows.
   */
  const onSaveMailboxAccess = async (mailbox, body) => {
    const res = await fetch(`/api/inboxes/${mailbox.id}/access`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : tr('app.accessSaveFailed'));
    const saved = applySavedAccess(mailbox, data, user?.id ?? null);
    setMailboxAccess(list => (Array.isArray(list) ? list.map(m => (m.id === mailbox.id ? saved : m)) : list));
    toast({ message: tr('app.accessSaved'), variant: 'success' });
    if (Boolean(saved.myAccess) !== Boolean(mailbox.myAccess)) router.refresh();
  };

  /**
   * Hand a company mailbox to one member as their personal mailbox (owner/
   * admin) via PATCH /api/inboxes/[id]/visibility.
   */
  const onMakeMailboxPersonal = async (mailbox, newOwnerId) => {
    const res = await fetch(`/api/inboxes/${mailbox.id}/visibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'private', owner_user_id: newOwnerId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : tr('app.makePersonalFailed'));
    setMailboxAccess(list => (Array.isArray(list) ? list.filter(m => m.id !== mailbox.id) : list));
    setPersonalCounts(counts => ({ ...counts, [newOwnerId]: (counts[newOwnerId] ?? 0) + 1 }));
    setHiddenInboxes(xs => xs.filter(x => x.id !== mailbox.id));
    setInboxes(xs => (newOwnerId === user?.id
      ? xs.map(x => (x.id === mailbox.id ? { ...x, visibility: 'private', ownerUserId: newOwnerId } : x))
      : xs.filter(x => x.id !== mailbox.id)));
    toast({ message: tr('app.madePersonal'), variant: 'success' });
  };

  /** Change a member's role via PATCH /api/workspaces/members/[userId]. */
  const onChangeRole = async (userId, role) => {
    const res = await fetch(`/api/workspaces/members/${userId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId: workspace.id, role }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? tr('app.roleUpdateFailed'));
    setMembers(xs => xs.map(x => x.userId === userId ? { ...x, role } : x));
    toast({ message: tr('app.roleUpdated'), variant: 'success' });
  };

  /**
   * Hand the workspace to another member (owner only). Reloads: the caller is
   * now an admin, which changes what every panel may show and do.
   */
  const onTransferOwnership = async (newOwnerId) => {
    const res = await fetch(`/api/workspaces/${workspace.id}/transfer-ownership`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: newOwnerId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? tr('app.ownershipTransferFailed'));
    window.location.href = taskView ? '/dashboard/members?view=task' : '/dashboard/members';
  };

  /**
   * Leave the active workspace via POST /api/workspaces/[id]/leave.
   *
   * A full reload rather than a local state edit: the member has just removed
   * themselves from the workspace every panel on this screen is reading, and
   * the server has cleared the active-workspace cookie, so the correct next
   * view is whatever the dashboard loader resolves for them now (their own
   * workspace, or the next one they belong to).
   */
  const onLeaveWorkspace = async () => {
    const res = await fetch(`/api/workspaces/${workspace.id}/leave`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? tr('app.workspaceLeaveFailed'));
    // Full reload on purpose: we just left the workspace, so every server component must re-render against the new active workspace.
    window.location.href = taskView ? '/dashboard?view=task' : '/dashboard';
  };

  // A phone handoff is already in the app. Keep setup and recovery focused on
  // their own next step, and wait for the viewer's existing queue read.
  const phoneViewer = isAdmin && !taskView && !firstrun && !setupOpen && !showConnect &&
    !postConnectGuide && !chatReturn && !serverWorkspace?.onboarding?.finishSetup &&
    approvalsQueue.data && !approvalsQueue.error && !approvalsQueue.data.reviewedOnPhone
    ? user?.id : null;

  // Never offer an app switch inside a chat return, an OAuth retry, a repair
  // or an app-launched task. Only the foreground setup surface gets a link.
  const setupContinuation = isAdmin && user?.id && workspace?.id && activeWorkspaceId === workspace.id &&
    !taskView && !repairId &&
    !chatReturn && !setup?.chatReturn && !chatDone && !reconnectInbox && !connectNotice &&
    !readQuery(searchParams, 'error') && !readQuery(searchParams, 'outlook_error') && route !== 'invoices'
    ? {
        userId: user.id, workspaceId: workspace.id, inboxesReadAt, refresh: refreshServerData,
        surface: setupOpen ? 'setup' : showConnect ? 'connect' : 'guide',
        canAddInbox: planLimits?.maxInboxes == null || activeInboxCount < planLimits.maxInboxes,
      }
    : null;

  return (
    <SetupContinuation.Provider value={setupContinuation}>
    <PhoneViewer.Provider value={phoneViewer}>
    <div className="shell" style={taskView ? { gridTemplateColumns: "1fr" } : undefined} data-screen-label={"Dashboard / " + route} data-air-dashboard={airDashboard ? "air" : undefined}>
      {!taskView && <>
      {setupOpen && setup && !setupMounted && <div className="scrim scrim-setup" aria-hidden="true" data-testid="setup-pending" />}
      {setupOpen && setup && <SetupModal setup={setup} mcpUrl={mcpUrl} flowB={serverWorkspace?.flowB ?? null} onClose={closeSetup} onMounted={onSetupMounted} />}
      <Sidebar
        route={route}
        setRoute={setRoute}
        counts={counts}
        user={user}
        workspace={workspace}
        workspaces={workspaces}
        activeWorkspaceId={activeWorkspaceId}
        canCreateWorkspace={canCreateWorkspace}
        referralVisible={workspace?.referralEnabled === true}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      </>}
      <div className="main-col">
        {!taskView && <>
        <Topbar route={route} workspace={workspace} mcpUrl={mcpUrl} onMenuOpen={() => setSidebarOpen(true)} onOpenSearch={() => setShowCommand(true)} sidebarOpen={sidebarOpen} />

        {/* Owner only, while the renewal payment is failing. Not dismissible. */}
        <PaymentIssueBanner
          isOwner={serverWorkspace?.isOwner === true}
          subscriptionStatus={serverWorkspace?.subscriptionStatus ?? null}
          lastDeclineCode={serverWorkspace?.lastDeclineCode ?? null}
        />
        {/* MCPE-16: another account this person provably owns (OtherAccountBanner.jsx). */}
        <OtherAccountBanner notice={serverWorkspace?.otherAccount ?? null} dismissed={dismissedNotices} onDismiss={dismissNotices} />
        {route === "inboxes" && <ConnectedElsewhereNotice inboxes={inboxes} dismissed={dismissedNotices} onDismiss={dismissNotices} />}
        {/* Broken-inbox alert arm only (src/lib/retention/inbox-alert.ts): every page but Inboxes. */}
        <BrokenInboxBanner
          enabled={serverWorkspace?.inboxAlertBanner === true}
          route={route}
          userRole={userRole}
          inboxes={inboxes}
          onReconnect={onReconnectInbox}
          onOpenInboxes={() => setRoute("inboxes")}
        />
        {/* The /onboarding flow, not finished yet: a way back (OnboardingEntry.jsx). */}
        <FinishSetupLink onboarding={serverWorkspace?.onboarding} />
        {(cancelledPlan === 'personal' || (cancelledPlan && chinaWallets)) && (
          <CheckoutReturnPassCard
            workspaceId={workspace?.id}
            stripePrices={stripePrices}
            onDismiss={() => setCancelledPlan(null)}
          />
        )}
        {route !== "settings" && (
          <PassEndingBanner passState={passState} workspaceId={workspace?.id} onOpenBilling={() => setRoute("settings")} />
        )}
        {/* Owner on monthly, decided on the server (annual-switch.ts). */}
        {route === "overview" && (
          <AnnualSwitchNotice
            annualSwitch={serverWorkspace?.annualSwitch ?? null}
            stripePrices={stripePrices}
            workspaceId={workspace?.id ?? null}
            onOpenBilling={() => setRoute("settings")}
          />
        )}

        {firstrun && inboxes.length === 0 && route === "inboxes" && !showConnect && (
          <FirstRunBanner onConnect={() => openConnect('first_run')} />
        )}

        {route === "overview" && <OverviewPage key={guideResumeKey} userRole={userRole} inboxes={inboxes} apiKeys={keys} activity={activityFeed ?? []} stats={overviewStats} usageData={usageData} planLimits={planLimits} actionAllowance={actionAllowance} plan={workspace?.plan ?? 'free'} mcpUrl={mcpUrl} memberCount={members.length} onConnect={openConnect} onGoToKeys={() => setRoute("keys")} onGoToMembers={() => setRoute("members")} onboardingClient={postConnectGuide ? null : onboardingClient} onClientSelected={selectOnboardingClient} businessShaped={businessShaped} onReconnect={onReconnectInbox} onGoToInboxes={() => setRoute("inboxes")} onGoToAutomations={() => setRoute("automations")} firstToolUsed={workspace?.firstToolUsed === true} referralEnabled={workspace?.referralEnabled === true} referralTileFacts={referralTileFacts} heardAboutPending={serverWorkspace?.heardAboutPending === true} reviewAskPending={serverWorkspace?.reviewAskPending === true} dismissedNotices={dismissedNotices} onDismissNotices={dismissNotices} country={serverWorkspace?.country ?? null} shellNotices={[
          noticeOnArrival,
          serverWorkspace?.isOwner === true && ['past_due', 'unpaid'].includes(serverWorkspace?.subscriptionStatus),
          brokenInboxBannerState({ enabled: serverWorkspace?.inboxAlertBanner === true, route, userRole, inboxes }),
          serverWorkspace?.onboarding?.finishSetup,
          passState?.inLastWeek,
          serverWorkspace?.annualSwitch?.noticeVisible,
          welcomeVisible,
        ]} isOwner={serverWorkspace?.isOwner === true} onGoToInvite={() => setRoute("invite")} flowB={serverWorkspace?.flowB ?? null} onGoToUsage={() => setRoute("usage")} welcomeActive={welcomeVisible} welcome={<WelcomeChecklist key={workspace?.id ?? ''} initialFacts={serverWorkspace?.welcome} workspaceId={workspace?.id ?? ''} myInboxAccess={serverWorkspace?.myInboxAccess ?? {}} workspaceName={workspace?.displayName ?? ''} userRole={userRole} currentUserId={user?.id ?? null} inboxes={inboxes} mcpUrl={mcpUrl} onConnect={openConnect} onGoToKeys={() => setRoute("keys")} onVisibilityChanged={onInboxVisibilityChanged} onVisibleChange={setWelcomeVisible} onFirstCall={onWelcomeFirstCall} />} />}
        </>}
        {route === "inboxes"  && <InboxesPage repairId={repairId} taskView={taskView} workspaceId={workspace?.id} inboxes={inboxes} planLimits={planLimits} stripePrices={stripePrices} businessShaped={businessShaped} onConnect={openConnect} onRemove={onRemoveInbox} onSwapParked={onSwapParkedInbox} onReconnect={onReconnectInbox} onCheck={onCheckInbox} onSaveSignature={onSaveSignature} onSaveSenderName={onSaveSenderName} onSaveDraftEditorHidden={onSaveDraftEditorHidden} onConnectionChanged={onInboxConnectionChanged} draftEditorRolledOut={workspace?.draftEditorEnabled === true} draftEditorWorkspaceHidden={workspace?.draftEditorHidden === true} chatConfirmRolledOut={workspace?.chatConfirmEnabled === true} proFeatures={taskView && !workspace?.proFeatures?.allowed ? null : workspace?.proFeatures ?? null} userRole={userRole} onGoToKeys={taskView ? null : () => setRoute("keys")} onContactSupport={taskView ? null : openHelpFromConnect} hiddenInboxes={hiddenInboxes} currentUserId={user?.id ?? null} myInboxAccess={serverWorkspace?.myInboxAccess ?? {}} showVisibilityControl={workspace?.plan === 'pro' || members.length > 1} multiMember={members.length > 1} onVisibilityChanged={(id, visibility) => setInboxes(xs => xs.map(x => (x.id === id ? { ...x, visibility } : x)))} />}
        {route === "keys"     && <KeysPage taskView={taskView} keys={keys} workspaceId={workspace?.id} inboxes={inboxes} mcpUrl={mcpUrl} onCreate={onCreateKey} onKeyCreated={onKeyCreated} onRevoke={onRevokeKey} onUpdate={onUpdateKey} userRole={userRole} currentUserId={user?.id} members={members} />}
        {route === "members"  && <MembersPage taskView={taskView} billingWorkspaceId={!taskView && workspace?.plan === 'pro' ? workspace.id : null} members={members} pendingInvites={pendingInvites} planLimits={planLimits} userRole={userRole} currentUserId={user?.id} workspaceName={workspace?.displayName ?? workspace?.display_name ?? workspace?.slug ?? ''} onInvite={onInviteMember} onCancelInvite={onCancelInvite} onResendInvite={onResendInvite} onRemove={onRemoveMember} onChangeRole={onChangeRole} onLeave={onLeaveWorkspace} onTransferOwnership={onTransferOwnership} inboxes={inboxes} mailboxAccess={mailboxAccess} personalCounts={personalCounts} myInboxAccess={serverWorkspace?.myInboxAccess ?? {}} onSaveMailboxAccess={onSaveMailboxAccess} onMakeMailboxPersonal={onMakeMailboxPersonal} onCopyInviteLink={onCopyInviteLink} />}
        {!taskView && <>
        {route === "calendars" && <Suspense fallback={<CalendarSkeleton/>}>
          {calendarPanel && ['review', 'configure', 'status'].some(key => searchParams.has(key))
            ? calendarPanel : <CalendarWorkspace workspace={activeWorkspaceId}/>}
        </Suspense>}
        {route === "newsletters" && workspace?.newsletters && <Suspense fallback={<NewsletterSkeleton/>}><NewsletterWorkspace workspace={activeWorkspaceId}/></Suspense>}
        {route === "usage"    && <UsagePage usageData={usageData} planLimits={planLimits} actionAllowance={actionAllowance} stripePrices={stripePrices} workspaceId={workspace?.id} onConnect={() => openConnect('other')} onGoToKeys={() => setRoute("keys")} />}
        {route === "workflows" && <WorkflowsPage mcpUrl={mcpUrl} userRole={userRole} inboxes={inboxes} onGoToAutomations={() => setRoute("automations")} />}
        </>}
        {route === "approvals" && <ApprovalsPage inboxes={inboxes} taskView={taskView} userRole={userRole} ruleFilter={approvalsRule} onClearRuleFilter={() => setRoute('approvals')} />}
        {!taskView && <>
        {route === "invoices" && <Suspense fallback={<InvoiceLoading
          air={airDashboard} userRole={userRole} invoiceSetup={invoiceSetup} currentUserId={user?.id} workspaceId={workspace?.id}
          dashboardInboxes={inboxes} plan={workspace?.plan} dashboardLocale={appLocale} />}>
        <InvoicesPanel
          invoiceSetup={invoiceSetup}
          currentUserId={user?.id}
          plan={workspace?.plan}
          air={airDashboard}
          key={wsId}
          dashboardLocale={appLocale}
          workspaceId={workspace?.id}
          userRole={userRole}
          dashboardInboxes={inboxes}
          onConnect={() => openConnect('other')}
        /></Suspense>}
        {route === "invite" && workspace?.referralEnabled === true && <InvitePage />}
        {route === "settings" && <SettingsPage user={user} workspace={workspace} workspaces={workspaces} userRole={userRole} inboxes={inboxes} proFeatures={workspace?.proFeatures ?? null} stripePrices={stripePrices} passState={passState} upgradeIntent={upgradeIntent} planLimits={planLimits} actionAllowance={actionAllowance} inboxCount={activeInboxCount} grandfathered={inboxesGrandfathered} businessShaped={businessShaped} onboarding={serverWorkspace?.onboarding ?? null} onWorkspaceUpdate={setWorkspace} onGoToInvite={() => setRoute("invite")} />}
        </>}
        {!taskView && route === "contacts" && <Suspense fallback={<ContactSkeleton/>}>
          {contactsPanel && ['review','status'].some(key => searchParams.has(key))
            ? contactsPanel : <ContactsWorkspace key={activeWorkspaceId}/>}
        </Suspense>}
        {route === "automations" && <AutomationsPage userRole={userRole} inboxes={inboxes} keys={keys} pendingApprovals={pendingApprovals} onOpenApprovalsForRule={openApprovalsForRule} />}
        {route === "security" && <SecurityPage taskView={taskView} auditLog={auditLog} userRole={userRole} />}
        {!taskView && route === "help" && <HelpSection key={helpKey} onNavigateSection={setRoute} />}
      </div>

      {/* atInboxLimit is false whenever maxInboxes is null, which is how every
          paid, comped, and grandfathered account arrives here: no cap, no
          upgrade panel, straight to the provider picker.

          `stripePrices` is what lets the cap panel offer the annual interval
          and quote its real saving. It also carries the only signal that says
          whether a yearly price exists to be bought at all, so without it the
          panel sells monthly and nothing else. */}
      {!taskView && postConnectGuide && (
        <PostConnectGuide
          initialClient={postConnectGuide.client}
          country={serverWorkspace?.country ?? null}
          onClientSelected={selectOnboardingClient}
          onClose={() => setPostConnectGuide(null)}
          mcpUrl={mcpUrl}
          inbox={inboxes[0]}
          canCheckConnection={userRole !== 'viewer'}
          onGoToKeys={() => setRoute('keys')}
        />
      )}
      {showConnect && (!taskView || route === "inboxes") && (
        <ConnectModal
          taskView={taskView}
          workspaceId={workspace?.id}
          reconnect={reconnectInbox}
          account={user?.email ?? null}
          workspace={workspace?.id ?? null}
          inboxes={inboxes}
          onClose={() => { setShowConnect(false); setReconnectInbox(null); setConnectPreselect(null); setConnectEntry(null); setConnectNotice(null); }}
          returnNotice={reconnectInbox == null ? connectNotice : null}
          showNextStepAfterConnect={!taskView && route !== 'invoices' && reconnectInbox == null && inboxes.length === 0 && !chatReturn}
          onboardingClient={onboardingClient}
          onOpenClientGuide={(client) => {
            setShowConnect(false);
            setConnectEntry(null);
            setConnectPreselect(null);
            setConnectNotice(null);
            if (client) setOnboardingClient(client);
            // Air owns the dialog outside the optional Overview card. Avoid
            // also auto-opening a second copy when the card remounts.
            if (airDashboard) setPostConnectGuide({ client });
            setGuideResumeKey(value => value + 1);
            setRoute('overview');
          }}
          entryPoint={connectEntry}
          onConnect={onConnect}
          preselect={reconnectInbox == null ? connectPreselect : null}
          atInboxLimit={reconnectInbox == null && planLimits != null && planLimits.maxInboxes != null && activeInboxCount >= planLimits.maxInboxes}
          planName={planDisplayName(workspace?.plan)}
          inboxCount={activeInboxCount}
          maxInboxes={planLimits?.maxInboxes ?? null}
          stripePrices={stripePrices}
          businessShaped={businessShaped}
          // Onboarding Flow B: at the Free cap the panel's dismiss button
          // reads "Continue on Free" at the buy button's size.
          continueOnFree={serverWorkspace?.onboarding?.convert === 'on'}
          gmailOauthAllowed={workspace?.gmailOAuthAllowed === true}
          zohoOauthAllowed={workspace?.zohoOAuthAllowed === true}
          fastmailOauthAllowed={workspace?.fastmailOAuthAllowed === true}
          onAdminConsentLink={shared => setShowAdminLink(shared ? 'shared' : true)}
          onContactSupport={openHelpFromConnect}
        />
      )}

      {showAdminLink && (
        <AdminConsentLinkDialog shared={showAdminLink === 'shared'} onClose={() => setShowAdminLink(false)} />
      )}

      {!taskView && <>
      {/* Purchase confirmation on return from Stripe. Rendered after the
          connect modal so that "Connect another inbox" hands straight over to
          it. `livePlan` is the server's view of the workspace, which may still
          lag the purchase; the panel resolves that itself. */}
      {checkoutSuccess && (
        <CheckoutSuccessPanel
          planId={checkoutSuccess.planId}
          interval={checkoutSuccess.interval}
          livePlan={serverWorkspace?.plan ?? null}
          maxInboxes={planLimits?.maxInboxes ?? null}
          inboxCount={activeInboxCount}
          stripePrices={stripePrices}
          currency={checkoutSuccess.currency}
          onRefreshPlan={refreshServerData}
          onConnectInbox={() => { setCheckoutSuccess(null); setRoute('inboxes'); openConnect('post_checkout'); }}
          onViewBilling={() => { setCheckoutSuccess(null); setRoute('settings'); }}
          onDismiss={() => setCheckoutSuccess(null)}
        />
      )}

      {checkoutCancelled && <CheckoutCancelFeedback onDismiss={dismissCheckoutCancelled} />}

      <CommandPalette
        open={showCommand}
        onClose={() => setShowCommand(false)}
        setRoute={setRoute}
        onConnect={() => openConnect('command_palette')}
        inboxes={inboxes}
        members={members}
        keys={keys}
      />

      <TweaksPanel>
        <TweakSection label={tr('app.themeLabel')}/>
        <TweakToggle  label={tr('app.darkModeLabel')} value={dark} onChange={chooseTheme}/>
        <TweakSection label={tr('app.layoutLabel')}/>
        <TweakRadio   label={tr('app.densityLabel')} value={t.density}
                      options={[{value:"compact", label:tr('app.densityCompact')},{value:"spacious", label:tr('app.densitySpacious')}]}
                      onChange={v => setTweak("density", v)}/>
      </TweaksPanel>
      </>}
    </div>
    </PhoneViewer.Provider>
    </SetupContinuation.Provider>
  );
}

function FirstRunBanner({ onConnect }) {
  const tr = useTranslations('dashboardChrome');
  return (
    <div className="dash-banner-slot">
      <div style={{
        background: "linear-gradient(180deg, var(--cobalt-50) 0%, transparent 100%)",
        border: "1px solid rgba(37,71,229,0.18)", borderRadius: 12, padding: "20px 24px",
        display: "flex", alignItems: "center", gap: 16,
      }}>
        <div style={{ width: 40, height: 40, borderRadius: 10, background: "var(--brand)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Icon name="mail" size={20} color="#fff"/>
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: "var(--font-sans)", fontSize: 15, fontWeight: 600, color: "var(--fg-1)" }}>{tr('app.firstRunTitle')}</div>
          <div style={{ fontFamily: "var(--font-sans)", fontSize: 13, color: "var(--fg-2)", marginTop: 2 }}>
            {tr('app.firstRunBody')}
          </div>
        </div>
        <Btn variant="primary" icon="plus" onClick={onConnect}>{tr('app.firstRunCta')}</Btn>
      </div>
    </div>
  );
}
