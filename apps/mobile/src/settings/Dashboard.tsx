import { t } from '../i18n/index.ts';
import { ready } from '../message/native';
import type { useAuth } from '../auth/useAuth';
import { liveSetup } from '../onboarding/entry';
import { ConnectorConsent } from '../onboarding/ConnectorConsent';
import type { ConsentLink } from '../onboarding/useConsentLink';
import type { WebSetup } from '../onboarding/webSetup';
import { useWebSetupPage } from '../onboarding/useWebSetup';
import { useSetupBrowser } from '../onboarding/useSetupBrowser';
import { Setup } from '../onboarding/Setup';
import { ApprovalSetup } from '../onboarding/ApprovalSetup';
import { type Decision, practiceCard, practiceReceipt } from '../onboarding/practice';
import { PracticeReview } from '../onboarding/PracticeReview';
import { AssistantPicker } from '../onboarding/AssistantPicker';
import { displayName } from '../onboarding/instructions';
import { setupDepth } from '../navigation/back';
import { type Assistant, initialSetup, liveInboxStatus, reduceSetup, setupRoutes, type SetupState } from '../onboarding/model';
import type { Guide } from '../onboarding/progress';
import { ActivityDetail, ActivityList } from '../activity/Activity';
import { useChanged } from '../activity/changes.ts';
import { activityEntry, deliver, waitingFor, type ActivityKey } from './recovery';
import { useApprovalPush } from '../notifications/useApprovalPush';
import { useNoticeOpening } from '../notifications/useNoticeOpening';
import { useLaunch, usePress } from '../launch/useLaunch';
import { inboxAccess, offerFirstApproval } from './feedState';
import { Feed } from './Feed';
import { requireOptionalNativeModule } from 'expo';
import { BannerLayer, useBannerLayers } from '../notifications/BannerLayer';
import { ForegroundBanner } from '../notifications/foregroundBanner';
import { bannerSays, type Lease } from '../notifications/bannerTransition';
import { addNews, bannerScope, bannerTarget, dropNews, foregroundArrivals, newsCard, newsRows, noNews, reviewRef, unseen, type News, type ReviewIntent } from '../notifications/foreground';
import { OpeningReview } from '../notifications/OpeningReview';
import { scopedReview, type ReviewPreview } from '../notifications/scopedReview';
import { approvalOpening, type OpeningState } from '../notifications/opening';
import { reviewOpener, withRequest } from '../notifications/review';
import { CommonActions, getFocusedRouteNameFromRoute, StackActions, useNavigationContainerRef, type NavigationContainerRefWithCurrent, type NavigatorScreenParams, DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { AccessibilityInfo, AppState, Platform, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import { AssistantCache } from '../onboarding/useAssistantStatus';
import { recordConnections, recordStep } from '../journey/events';
import { type ReactNode, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { decisionForeground } from '../approval/foreground';
import { KnownPeople } from '../approval/contacts';
import { type Memory, within } from '../approval/memory';
import { UnsavedProvider } from '../approval/unsaved';
import { allowClient, approvalKey } from './allow';
import { sameRequest } from './approval';
import { RequestFrame, requestOptions, RequestScreen } from './RequestScreen';
import { undo } from '../ui/undo';
import { MailReceipt } from '../attention/MailReceipt';
import { mailScope, type Receipt } from '../ui/receipt';
import { UndoCard } from '../attention/DecisionToast';
import { Exit } from '../ui/Exit';
import { BarButton, pageLayout, pageOptions } from '../ui/Header';
import { Loading } from '../ui/Loading';
import { LoadProblem } from '../ui/LoadProblem';
import { useSomethingOver } from '../ui/covered';
import { haptic } from '../ui/haptics';
import { Overlaid } from '../ui/Modal';
import { useReducedMotion } from '../ui/Motion';
import type { ActivityCommand, AppData } from './contract';
import { Preferences } from './Preferences';
import { Page } from './Rows';
import { SignOut } from './SignOut';
import { pageTitle, type PreferencePage } from './presentation';
import { type heldTaps, otherWorkspace } from './workspace';
import { AutomationDetail, AutomationProblem, AutomationRun, Automations, AutomationsProvider } from '../automations/Automations';
import { DraftReview } from '../drafts/DraftReview';
import { Drafts } from '../drafts/Drafts';
import { DraftsProvider } from '../drafts/Provider';
import type { Ref as DraftRef } from '../drafts/contract';
import { TabHeader } from '../navigation/TabHeader';
import { SystemTabs, Tab, TabPane } from '../navigation/TabBar';
import { attentionHome, tabHome, type ActivityRoutes, type AttentionRoutes, type AutomationRoutes,
  type DraftRoutes, type TabRoutes } from '../navigation/tabs';
import { glance, includes, pagesOf, placeIn, PlaceProvider, without } from '../navigation/place';
import { goneFrom, startFrom } from '../storage/start';
import { decisions, Decisions, useDecisions } from './decisions';
import { useEdits } from './useEdits';
import { useSettings } from './useSettings';
import { AskSheet, askSheetOptions } from './AskFirst';

export type Routes = { Receipt: undefined; Ask: undefined; Assistants: { client: Assistant } | undefined; Setup: SetupState & { revisit?: boolean }; ApprovalSetup: undefined; Practice: undefined; Draft: DraftRef; History: ActivityKey; Tabs: NavigatorScreenParams<TabRoutes> | undefined; Settings: PreferencePage | undefined; Request: { fromNotification?: boolean; notificationTicket?: number; edited?: boolean; changed?: true | 'seen'; edit?: boolean; choice?: 'APPROVE' | 'REJECT'; sheet?: boolean; id: string; revision: number; createdAt: string; mailboxId: string } };
const alerts = requireOptionalNativeModule<{
  takeAsync(): Promise<unknown>;
  statusAsync?: () => Promise<string>;
  addListener?: (event: 'reviewReady', handler: () => void) => { remove(): void };
}>('ReviewResponse');
const Stack = createNativeStackNavigator<Routes>();
const AttentionStack = createNativeStackNavigator<AttentionRoutes>();
const DraftStack = createNativeStackNavigator<DraftRoutes>();
const AutomationStack = createNativeStackNavigator<AutomationRoutes>();
const ActivityStack = createNativeStackNavigator<ActivityRoutes>();

// The tabs have the card above their bar. The others have buttons of their own at the bottom: it waits on the page behind them.
const withoutCard: string[] = ['Tabs', 'Receipt', 'Request', 'Draft', 'Ask', 'Practice'] satisfies (keyof Routes)[];

/** The card for every page that lies over the tabs, such as settings and setup. */
function PageCard({ pages, toast }: { toast: ReactNode; pages: NavigationContainerRefWithCurrent<Routes> }) {
  const subscribe = useCallback((changed: () => void) => pages.addListener('state', changed), [pages]);
  const shown = useSyncExternalStore(subscribe, () => {
    const page = pages.isReady() ? pages.getRootState()?.routes.at(-1) : undefined;
    if (!page) return false;
    // An inbox to reconnect opens as a request, without its buttons.
    const { id, mailboxId } = (page.name === 'Request' && page.params || {}) as Partial<Routes['Request']>;
    return !withoutCard.includes(page.name) || !!id && id === mailboxId;
  });
  return shown && toast;
}

// Shows one workspace. Another one mounts a new Dashboard (App.tsx), so no list,
// selection or pending answer moves along.
export function Dashboard({ auth, workspace, joined, guide, switchAccount, onReady, consent, webSetup, chooseWorkspace, readWorkspace, taps, loading }: {
  /** Undefined until the server has said which one it is. */
  workspace?: string;
  chooseWorkspace: (id: string) => void;
  /** Before it is chosen from a list. False: there would be nothing to show in it now. */
  readWorkspace: (id: string) => Promise<boolean>;
  taps: ReturnType<typeof heldTaps>;
  loading?: ReactNode;
  joined: boolean;
  consent?: ConsentLink;
  webSetup?: WebSetup;
  onReady: () => void;
  auth: ReturnType<typeof useAuth>; guide: Guide; switchAccount?: () => void;
}) {
  const [progress, setProgress] = useState(guide.progress);
  function remember(setup: SetupState, completed = false) {
    setProgress({ setup, completed });
    void guide.save({ setup, completed });
  }

  const { request, signOut } = useAccount();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const navigationRef = useNavigationContainerRef<Routes>();
  const receipt = useRef<Receipt>(undefined);
  // Requests this phone put back up for approval. Nobody needs a banner for their own.
  const [ownRenewals] = useState(() => new Set<string>());
  const [arrivals] = useState(() => foregroundArrivals(ownRenewals));
  const layers = useBannerLayers();
  const lease = useRef<Lease>(undefined);
  /** When a new row last made itself felt. */
  const felt = useRef(0);
  const [queued, queue] = useState<ReviewIntent>();
  const [news, setNews] = useState(noNews);
  const dismissNews = useCallback((key: string) => setNews(old => String(old.batch) === key ? dropNews(old) : old), []);
  // Whether the first row of the list of requests is in sight, and something lies over the page.
  const listed = useRef(true);
  const over = useRef(false);
  const lookedAt = useCallback((old: News) =>
    unseen(old, navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined, listed.current && !over.current), [navigationRef]);
  // What was typed in requests and isn't saved yet. Known once the account is.
  const unsaved = useRef<Memory>(undefined);
  const arrive = useCallback((params: Routes['Request']) => {
    const root = navigationRef.getRootState();
    // Without a target it would go to the tabs, which have no requests.
    if (root) navigationRef.dispatch({ ...CommonActions.reset({ ...root, ...withRequest(root.routes, params, unsaved.current) }), target: root.key });
  }, [navigationRef]);
  const [reviews] = useState(() => reviewOpener<Routes['Request']>(() => navigationRef.isReady(), decisionForeground,
    // Also protect a request that was already open before the notification tap.
    target => arrive({ ...target, fromNotification: true })));
  const previewOffset = useRef(0);
  // Whether somebody went back from a notification before there was an account to go back to.
  const [left, setLeft] = useState(false);
  /** `asked`: the phone has said whether a notification was tapped. */
  const [{ status: openingState, preview, asked }, setOpening] = useState<{
    status: OpeningState; preview?: ReviewPreview; asked?: boolean;
  }>({ status: 'idle' });
  const opening = useMemo(() => alerts ? approvalOpening(
    () => taps.take('review', () => alerts.takeAsync()), (status, preview) => {
      previewOffset.current = 0;
      setOpening({ status, preview, asked: true });
    },
    (target, signal, notificationTicket) => { void reviews.enqueue({ ...target, notificationTicket }, signal); },
    reviews.clear,
    async (reference, signal, workspace) => {
      const draft = await scopedReview(request, auth.userId, workspace, reference, signal);
      if (draft && await decisionForeground(() => !signal.aborted)) return draft;
    },
    (reference, snapshot) => {
      const workspace = otherWorkspace(reference, snapshot);
      if (!workspace) return false;
      taps.keep('review', reference);
      chooseWorkspace(workspace);
      return true;
    },
  ) : undefined, [auth.userId, request, reviews, taps, chooseWorkspace]);
  const onResume = useCallback(async (snapshot: AppData, signal: AbortSignal) => {
    arrivals(snapshot, true);
    // What was just decided here isn’t opened again.
    await opening?.resolve(decisions.visible(request, snapshot)!, signal);
  }, [arrivals, opening, request]);
  const owner = auth.environment + ':' + auth.userId;
  const [before] = useState(() => glance.take(owner, auth.resumed)?.data);
  const [stored] = useState(() => before ?? (workspace && auth.userId ? startFrom(auth.kept.shelf(owner, workspace), auth.userId, workspace) : undefined));
  const server = useSettings(request, onResume, opening, stored);
  const workspaceId = server.data?.workspaceId;
  /** What this person has on the phone in this workspace. */
  const shelf = useMemo(() => workspaceId && auth.userId ? auth.kept.shelf(owner, workspaceId) : undefined, [auth.kept, owner, auth.userId, workspaceId]);
  const state = useEdits(server, { request, shelf,
    shows: item => {
      const route = navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
      return route?.name === 'Request' && sameRequest(item, route.params);
    },
    open: item => { if (navigationRef.isReady()) navigationRef.navigate('Request', approvalKey(item)); },
  });
  /** By the server, since the app opened with what the phone had. */
  const [answered, setAnswered] = useState(!stored || !!before);
  useEffect(() => {
    if (!alerts?.statusAsync) return;
    const listener = alerts.addListener?.('reviewReady', state.checkReview);
    return () => listener?.remove();
  }, [state.checkReview]);
  const [selecting, setSelecting] = useState(false);
  const [practiced, setPracticed] = useState<Decision>();
  const { data: read, untouched, refresh, refreshing, stale, unsure } = state;
  // Kept for the next start. If the app is stopped while Undo is up nothing was decided, and the request is there again.
  useEffect(() => { if (untouched) glance.data(owner, untouched); }, [untouched, owner]);
  const data = useChanged(read);
  const activeScope = data && mailScope(data.user.id, data.workspaceId);
  useLayoutEffect(() => {
    undo.showing(activeScope);
    return () => undo.showing(undefined);
  }, [activeScope]);
  const styled = !!data?.attention.some(item => item.formatted);
  useEffect(() => { if (styled) ready(); }, [styled]);
  const drafting = useMemo(() => shelf && within(shelf, 'typed/'), [shelf]);
  useLayoutEffect(() => { unsaved.current = drafting; }, [drafting]);
  const decide = useDecisions({ request, data, typed: drafting, verifyDecisions: auth.verifyDecisions, live: !!data && liveSetup(auth, data), arrived: state.edits?.arrived,
    refresh: () => void state.reload(),
    open: target => {
      if (!navigationRef.isReady()) return;
      const now = state.latest();
      const item = 'item' in target ? now?.attention.find(row => sameRequest(row, target.item)) : undefined;
      if (item) return navigationRef.navigate('Request', approvalKey(item));
      const { id, mailboxId, createdAt } = 'item' in target ? target.item : target.entry;
      const kind = 'item' in target ? 'approval' : target.entry.kind;
      navigationRef.dispatch(StackActions.push('History', { id, mailboxId, createdAt, kind }));
    } });
  const allowance = useMemo(() => workspaceId && auth.userId
    ? allowClient(request, { userId: auth.userId, workspaceId }) : undefined, [request, auth.userId, workspaceId]);
  const place = useMemo(() => workspaceId && auth.userId
    ? placeIn(auth.kept.shelf(owner, ''), workspaceId) : undefined, [auth.kept, owner, auth.userId, workspaceId]);
  // Read once, for the first screen. Later it only follows along.
  const pages = useRef<{ state: ReturnType<typeof pagesOf> }>(undefined);
  if (place) pages.current ??= { state: place.get('pages') };
  /** This page wasn't opened by a tap: the app came back to it. */
  const returned = (name: string, params: object) => !answered && includes(pages.current?.state, { name, params });
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  // Notifications name a request by the number the server has for it.
  const scoped = bannerScope(auth, server.data, stale || state.revalidating, foreground);
  const assistantCache = useContext(AssistantCache);
  useEffect(() => {
    if (!data || !liveSetup(auth, data) || !foreground || stale || state.revalidating || !assistantCache ||
        assistantCache.userId !== data.user.id || assistantCache.environment !== auth.environment) return;
    if (joined) recordStep('created');
    const check = () => {
      const verified = assistantCache.snapshot();
      recordConnections(data.mailboxes.some(box => box.status === 'active'),
        verified.workspaceId === data.workspaceId && !verified.unavailable && verified.status?.connected === true);
    };
    check();
    return assistantCache.subscribe(check);
  }, [assistantCache, auth, data, foreground, joined, stale, state.revalidating]);
  const browser = useSetupBrowser(auth, data?.workspaceId, refresh);
  useApprovalPush(request, answered ? server.data : undefined);
  // An edit made here can change what the widget says as well, and that is only in `data`.
  useLaunch(useMemo(() => untouched && !stale && !state.revalidating && foreground ? { request, data: untouched, view: state.view } : undefined,
    [request, untouched, data, stale, state.revalidating, foreground]));
  const [mounted, setMounted] = useState(false);
  // A page that came back, about something that has gone since, closes by itself. One that was opened after that says what happened.
  useEffect(() => {
    if (answered || !mounted || !data || stale || state.revalidating) return;
    setAnswered(true);
    const now = navigationRef.getRootState();
    const gone = goneFrom(data, drafting);
    const left = now && without(now, page => gone(page) && includes(pages.current?.state, page));
    if (left && left !== now) navigationRef.resetRoot(left);
  }, [answered, mounted, data, stale, state.revalidating, drafting, navigationRef]);
  useNoticeOpening(mounted && foreground && !stale && !state.revalidating && !layers.top?.modal &&
    (openingState === 'idle' || openingState === 'checking') ? data : undefined,
  page => {
    webSetup?.take();
    const route = navigationRef.getCurrentRoute();
    if (route?.name !== 'Settings' || JSON.stringify(route.params) !== JSON.stringify(page))
      navigationRef.dispatch(StackActions.push('Settings', page));
  }, { taps, choose: chooseWorkspace });
  usePress(mounted && foreground && (openingState === 'idle' || openingState === 'checking') ? data : undefined, (tab, item) => {
    webSetup?.take();
    const route = navigationRef.getCurrentRoute();
    if (item && route?.name === 'Request' && route.params.id === item.id) return;
    // What was being typed is kept, and opens again from its row.
    navigationRef.dispatch(StackActions.popTo('Tabs', tabHome(tab)));
    if (item) navigationRef.dispatch(StackActions.push('Request', approvalKey(item)));
  });
  useEffect(() => {
    // Keep the launch cover until a notification screen or the normal app is ready.
    if ((!data && stale) || (openingState !== 'idle' && openingState !== 'checking') ||
        (mounted && (before || openingState === 'idle' && (asked || !opening)))) onReady();
  }, [data, stale, onReady, openingState, asked, opening, mounted, before]);
  useEffect(() => {
    let generation = 0;
    function changed(status: string) {
      const version = ++generation;
      setForeground(status === 'active');
      if (status === 'active') void reviews.flush();
      if (status === 'inactive' && Platform.OS === 'ios') {
        // JS may miss the final active event after Face ID. A fresh UIKit
        // reading restores the banner host without replaying old notices.
        const current = () => generation === version;
        void decisionForeground(current).then(active => {
          if (active && current()) setForeground(true);
        }).catch(() => {});
      }
      if (status !== 'active') {
        queue(undefined);
        // Face ID only hides what waits to be shown. Leaving the app ends it.
        if (status === 'background') {
          setNews(old => dropNews(old));
          opening?.clear();
        }
      }
    }
    const subscription = AppState.addEventListener('change', changed);
    if (AppState.currentState === 'inactive') changed('inactive');
    return () => { generation++; subscription.remove(); };
  }, [reviews, opening]);
  useEffect(() => {
    if (!scoped) return;
    const arrived = arrivals(scoped);
    const came = addNews(noNews, arrived, scoped);
    // It came in as a row, in front of somebody. It is felt and said like the card, once for several.
    const card = came.refs.length && !lookedAt(came).refs.length && navigationRef.getCurrentRoute()?.name === 'Feed'
      && newsCard(0, newsRows(came, scoped), scoped);
    if (card) {
      if (Date.now() - felt.current > 6500) haptic.press();
      felt.current = Date.now();
      AccessibilityInfo.announceForAccessibility(bannerSays(card));
    }
    setNews(old => lookedAt(addNews(old, arrived, scoped)));
  }, [scoped, arrivals, lookedAt, navigationRef]);
  useEffect(() => navigationRef.addListener('state', () => setNews(lookedAt)), [navigationRef, lookedAt]);
  useEffect(() => {
    if (!queued) return;
    const target = bannerTarget(scoped, queued);
    if (!target) return queue(undefined);
    if (layers.top?.modal) {
      const timer = setTimeout(() => queue(undefined), queued.expires - Date.now());
      return () => clearTimeout(timer);
    }
    let current = true;
    void decisionForeground(() => current).catch(() => false).then(active => {
      if (!current) return;
      queue(undefined);
      if (active && Date.now() < queued.expires && navigationRef.isReady()) arrive(target);
    });
    return () => { current = false; };
  }, [queued, scoped, layers.top, navigationRef, arrive]);
  const theme = air.dark ? DarkTheme : DefaultTheme;
  // Do not flash a progress view during an ordinary foreground check.
  // Without an account the page below says itself what went wrong.
  const covered = openingState !== 'idle' && openingState !== 'checking' && (!!data || openingState !== 'failed');
  const somethingOver = useSomethingOver();
  // A notification tap takes priority over an unfinished setup link.
  useEffect(() => { if (covered || queued) webSetup?.take(); }, [covered, queued, webSetup]);
  // Await the authenticated workspace read after a cold launch or resume.
  // Keep approval reviews, consent and any open sheets in front.
  useWebSetupPage(webSetup, auth, mounted && foreground && answered && !stale && !unsure && !state.revalidating &&
    !consent && !browser.pending && !somethingOver && !layers.top?.modal && openingState === 'idle' &&
    (!opening || asked) ? data : undefined, navigationRef);
  useLayoutEffect(() => { over.current = covered || somethingOver || !!layers.top?.modal; });
  const openAttention = () => { if (navigationRef.isReady()) navigationRef.dispatch(StackActions.popTo('Tabs', attentionHome)); };
  const leave = useCallback(() => { setLeft(true); opening?.clear(); }, [opening]);
  // Always in the same place, so the cover stays while the account loads and the pages come up below it.
  const shown = (page: ReactNode) => <>
    <View style={{ flex: 1 }} pointerEvents={covered ? 'none' : 'auto'}
      accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>{page}</View>
    {covered && <OpeningReview status={openingState} onScroll={y => { previewOffset.current = y; }}
      preview={foreground && auth.status === 'signedIn' ? preview : undefined}
      left={leave} home={() => { leave(); openAttention(); }} />}
  </>;
  if (!data && openingState !== 'failed' && !stale) return shown(loading
    || <View style={{ flex: 1, backgroundColor: air.page }}>{left && <Loading />}</View>);
  // No title bar above this one, so it clears the clock itself. iOS insets the page.
  if (!data) return shown(<View style={{ flex: 1, backgroundColor: air.page, paddingTop: Platform.OS === 'android' ? inset.top : 0 }}><Page>
    <LoadProblem id="retry-account" title={openingState === 'failed' ? t('Couldn’t open this request') : t('Couldn’t open your account')}
      retry={() => { if (stale) opening?.clear(); refresh(); }} />
    <SignOut signOut={signOut} />
  </Page></View>);

  const fresh = scoped ? newsRows(news, scoped) : [];
  const live = liveSetup(auth, data);
  const access = inboxAccess(data);
  const canConnect = access === 'allowed';
  const approvals = { ...initialSetup(true), step: 'approvals', revisit: true } as const;
  const start = live && guide.firstVisit && !guide.progress.completed;
  const banner = scoped && <ForegroundBanner key={JSON.stringify([scoped.user.id, scoped.workspaceId])}
    lease={lease} waits={selecting || covered || !!layers.top?.modal} current={newsCard(news.batch, fresh, scoped)}
    dismiss={dismissNews} open={() => {
      setNews(old => dropNews(old));
      if (fresh.length > 1) openAttention();
      else if (fresh[0]) queue({ ref: reviewRef(scoped, fresh[0]), mailboxId: fresh[0].mailboxId, expires: Date.now() + 60_000 });
    }} />;
  const pushed = { screenOptions: pageOptions(air, reduced), screenLayout: pageLayout };
  const toast = <UndoCard scope={mailScope(data.user.id, data.workspaceId)} view={copy => {
    if (navigationRef.isReady()) { receipt.current = copy; navigationRef.navigate('Receipt'); }
  }} />;
  const header = (name: keyof TabRoutes) => <TabHeader data={data} title={t(name)}
    settings={() => { if (navigationRef.isReady()) navigationRef.navigate('Settings'); }} />;
  /** False when nothing is waiting to be reconnected. The caller then reads again. */
  const reconnect = (mailboxId: string) => {
    const problem = data.attention.find(item => item.kind === 'disconnected' && item.mailboxId === mailboxId);
    if (!problem || !navigationRef.isReady()) return false;
    navigationRef.dispatch(StackActions.push('Request', approvalKey(problem)));
    return true;
  };
  // What is done in Activity is told to the server a little later, from whatever page a person is on by then.
  const managing = { data, verifyDecisions: auth.verifyDecisions,
    act: (command: ActivityCommand) => {
      if (command.action === 'renew') ownRenewals.add(command.id);
      return deliver(command, { ...state, recover: change => state.recover(change, () => true) });
    },
    follow: ({ id, mailboxId, createdAt, kind }: ActivityKey) => {
      if (!navigationRef.isReady()) return;
      const now = state.latest(), key = { id, mailboxId, createdAt, kind };
      const entry = now && activityEntry(now, key), waiting = entry && waitingFor(now, entry);
      const route = navigationRef.getCurrentRoute();
      if (waiting) navigationRef.navigate('Request', approvalKey(waiting));
      else if (route?.name !== 'History' || route.params.id !== id) navigationRef.dispatch(StackActions.push('History', key));
    } };
  // Registered wherever it opens from, so Back returns there: a tab, or setup.
  const history = ({ route, navigation }: {
    route: { params: ActivityKey };
    navigation: { goBack: () => void; isFocused: () => boolean };
  }) => <ActivityDetail {...managing} entry={activityEntry(data, route.params)} back={navigation.goBack}
    reconnect={() => { if (navigation.isFocused()) reconnect(route.params.mailboxId); }} />;
  return shown(<Decisions.Provider value={decide}><PlaceProvider value={place}><UnsavedProvider value={drafting}><AutomationsProvider auth={auth} userId={data.user.id} workspaceId={data.workspaceId} shelf={shelf}>
    <DraftsProvider userId={data.user.id} workspaceId={data.workspaceId} shelf={shelf} verifyDecisions={auth.verifyDecisions} sample={data.noDelivery}
      asked={refresh} open={ref => {
        if (!navigationRef.isReady()) return;
        if (navigationRef.getCurrentRoute()?.name === 'Receipt') navigationRef.dispatch(StackActions.replace('Draft', ref));
        else navigationRef.navigate('Draft', ref);
      }}>
    <KnownPeople data={data}>
    <BannerLayer.Provider value={{ ...layers, banner }}>
    <Overlaid.Provider value={covered}>
    <NavigationContainer initialState={pages.current?.state ?? (start ? {
    routes: [{ name: 'Tabs' }, ...setupRoutes(guide.progress.setup)],
    index: setupRoutes(guide.progress.setup).length,
  } : undefined)} onStateChange={next => place?.set('pages', pagesOf(next))} ref={navigationRef} onReady={() => { setMounted(true); void reviews.flush(); }}
    theme={{ ...theme, colors: { ...theme.colors, background: air.page, card: air.page, primary: air.blue } }}>
    <Stack.Navigator {...pushed}>
      <Stack.Screen name="Tabs" options={({ route }) => ({ headerShown: false, title: t(getFocusedRouteNameFromRoute(route) ?? 'Attention') })}>
        {({ navigation }) => <SystemTabs data={data} reduced={reduced} hidden={selecting}>
          <Tab.Screen name="Attention">
            {() => <TabPane toast={toast}><AttentionStack.Navigator {...pushed}>
              <AttentionStack.Screen name="Feed" options={{ headerShown: false, title: t('Attention') }}>
                {({ navigation: inner }) => <Feed key={JSON.stringify([data.workspaceId, data.user.id, data.noDelivery, auth.verifyDecisions])}
                  {...{ data, refresh, refreshing, stale, unsure }} assistantAuth={live ? auth : undefined}
                  sees={first => { listed.current = first; if (first) setNews(lookedAt); }}
                  settings={() => navigation.navigate('Settings')} selecting={setSelecting}
                  opening={!!browser.pending}
                  askFirst={{ store: { ...state, data }, environment: auth.environment, open: () => navigation.navigate('Ask') }}
                  access={live ? access : undefined}
                  practice={live && offerFirstApproval(progress.completed, data.activity)
                    ? () => navigation.push('Setup', approvals) : undefined}
                  connect={live && canConnect ? () => browser.start('inbox', inner.isFocused) : undefined}
                  setup={live ? () => navigation.navigate('Assistants') : undefined}
                  open={(item, edit) => {
                    const { id, createdAt, mailboxId } = item;
                    const key = { id, createdAt, mailboxId, kind: 'send' as const };
                    if (item.kind === 'failed' && activityEntry(data, key)) inner.navigate('History', key);
                    else navigation.navigate('Request', { ...approvalKey(item), edit });
                  }} />}
              </AttentionStack.Screen>
              <AttentionStack.Screen name="History" options={{ title: t('Details') }}>{history}</AttentionStack.Screen>
            </AttentionStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Drafts">
            {() => <TabPane toast={toast}><DraftStack.Navigator {...pushed}>
              <DraftStack.Screen name="DraftList" options={{ headerShown: false, title: t('Drafts') }}>
                {() => <Drafts header={header('Drafts')} canWrite={data.canWrite} mailboxes={data.mailboxes.length} selecting={setSelecting} reconnect={reconnect}
                  open={ref => navigation.navigate('Draft', ref)} />}
              </DraftStack.Screen>
            </DraftStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Automations">
            {() => <TabPane toast={<>{toast}<AutomationProblem /></>}><AutomationStack.Navigator {...pushed}>
              <AutomationStack.Screen name="AutomationList" options={{ headerShown: false, title: t('Automations') }}>
                {({ navigation: inner }) => <Automations open={id => inner.navigate('Automation', { id })} header={header('Automations')} />}
              </AutomationStack.Screen>
              <AutomationStack.Screen name="Automation" options={{ title: t('Automation') }}>
                {({ navigation: inner, route }) => <AutomationDetail id={route.params.id} back={inner.goBack} returned={returned(route.name, route.params)}
                  openRun={runId => inner.navigate('Run', { id: route.params.id, runId })}
                  openAttention={openAttention} reconnect={mailboxId => inner.isFocused() && reconnect(mailboxId)} />}
              </AutomationStack.Screen>
              <AutomationStack.Screen name="Run" options={{ title: t('Run') }}>
                {({ navigation: inner, route }) => <AutomationRun {...route.params} openAttention={openAttention}
                  back={inner.goBack} returned={returned(route.name, route.params)} />}
              </AutomationStack.Screen>
            </AutomationStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Activity">
            {() => <TabPane toast={toast}><ActivityStack.Navigator {...pushed}>
              <ActivityStack.Screen name="Timeline" options={{ headerShown: false, title: t('Activity') }}>
                {({ navigation: inner }) => <ActivityList {...managing} {...{ refreshing, refresh, stale }} header={header('Activity')}
                  open={({ id, mailboxId, createdAt, kind }) => inner.navigate('History', { id, mailboxId, createdAt, kind })} />}
              </ActivityStack.Screen>
              <ActivityStack.Screen name="History" options={{ title: t('Details') }}>{history}</ActivityStack.Screen>
            </ActivityStack.Navigator></TabPane>}
          </Tab.Screen>
        </SystemTabs>}
      </Stack.Screen>
      <Stack.Screen name="Ask" options={askSheetOptions(window)}>
        {({ navigation }) => <AskSheet key={data.user.id + data.workspaceId} store={{ ...state, data }} close={navigation.goBack} />}
      </Stack.Screen>
      <Stack.Screen name="Receipt" options={{ title: t('Details') }} listeners={{ beforeRemove: () => { receipt.current = undefined; } }}>
        {({ navigation }) => receipt.current && (!receipt.current.scope || receipt.current.scope === mailScope(data.user.id, data.workspaceId))
          ? <MailReceipt receipt={receipt.current} close={() => { if (navigation.isFocused()) navigation.goBack(); }} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Draft" options={{ title: t('Draft') }}>
        {({ navigation, route }) => <DraftReview target={route.params} recipientDomain={data.recipientDomain} openAttention={openAttention}
          back={() => { if (navigation.isFocused()) navigation.goBack(); }} reconnect={reconnect} returned={returned(route.name, route.params)} />}
      </Stack.Screen>
      <Stack.Screen name="Practice" options={{ title: t('Practice') }}>
        {({ navigation }) => <PracticeReview decide={decision => {
          if (!navigation.isFocused()) return;
          navigation.goBack();
          setPracticed(decision);
          practiceCard.show(decision, () => {
            setPracticed(undefined);
            if (navigationRef.isReady()) navigationRef.navigate('Practice');
          });
          AccessibilityInfo.announceForAccessibility(practiceReceipt(decision));
        }} />}
      </Stack.Screen>
      <Stack.Screen name="ApprovalSetup" options={{ title: t('Set up approvals') }} listeners={{ beforeRemove: () => setPracticed(undefined) }}>
        {({ navigation }) => live ? <ApprovalSetup auth={auth} store={{ ...state, data }} {...{ refresh, refreshing }}
          practice={{ open: () => navigation.navigate('Practice'), answer: practiced }}
          connect={canConnect ? () => browser.start('inbox', navigation.isFocused) : undefined}
          openAssistant={client => navigation.push('Assistants', client && { client })}
          openSettings={page => navigation.push('Settings', page)} /> : null}
      </Stack.Screen>
      <Stack.Screen name="History" options={{ title: t('Details') }}>{history}</Stack.Screen>
      <Stack.Screen name="Setup" listeners={({ route }) => ({
        focus: () => { if (!route.params.revisit) remember(route.params); },
        beforeRemove: () => setPracticed(undefined),
      })} options={({ navigation, route }) => ({
        title: '',
        // The last step has its own way out, which also ends the setup.
        headerRight: route.params.step === 'approvals' ? undefined
          : () => <BarButton id="setup-skip" label={t('Finish later')} press={() => {
            if (!navigation.isFocused()) return;
            const count = setupDepth(navigation.getState().routes);
            if (count) navigation.pop(count);
          }} />,
      })}>
        {({ navigation, route }) => live ? <Setup store={{ ...state, data }} auth={auth} workspaceId={data.workspaceId} state={route.params} canConnect={canConnect}
          status={liveInboxStatus(data.mailboxes, refreshing)} retry={refresh}
          browser={{ pending: browser.pending, start: step => step === 'assistant' ? navigation.navigate('Assistants') : browser.start(step, navigation.isFocused) }}
          practice={{ open: () => navigation.navigate('Practice'), answer: practiced }}
          openAssistant={client => navigation.push('Assistants', { client })}
          openSettings={page => navigation.push('Settings', page)}
          send={event => {
            if (!navigation.isFocused()) return;
            const next = reduceSetup(route.params, event);
            if (next !== route.params) navigation.push('Setup', next);
          }}
          finish={() => {
            if (!navigation.isFocused()) return;
            if (!route.params.revisit || !progress.completed) remember(route.params, true);
            openAttention();
          }} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Assistants" options={({ route }) => ({
        title: route.params ? displayName(route.params.client) : t('Assistants'),
      })}>
        {({ route, navigation }) => live ? <AssistantPicker key={data.workspaceId}
          {...{ auth, browser, data }} focused={navigation.isFocused} client={route.params?.client}
          choose={client => navigation.push('Assistants', { client })} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Settings" options={({ route }) => ({ title: pageTitle(route.params?.name) })}>
        {({ navigation, route }) => <Preferences store={{ ...state, data }} page={route.params} retry={refresh}
          auth={auth} {...{ switchAccount, chooseWorkspace, readWorkspace }}
          reconnect={live && !canConnect ? undefined : id => { if (navigation.isFocused() && !reconnect(id)) refresh(); }}
          setup={live ? {
            resumed: !progress.completed && progress.setup.step !== 'mailbox',
            practice: () => navigation.push('ApprovalSetup'),
            open: () => {
              if (!navigation.isFocused()) return;
              if (progress.setup.step === 'assistant') return navigation.navigate('Assistants');
              // Resume opens one page. Back goes to the Settings page that
              // opened it, without inserting steps from an earlier visit.
              navigation.push('Setup', { ...progress.setup, assistant: null });
            },
            pending: browser.pending,
            assistant: () => navigation.navigate('Assistants'),
            connect: canConnect ? () => browser.start('inbox', navigation.isFocused) : undefined,
          } : undefined}
          onExit={signOut} back={navigation.goBack} open={page => navigation.push('Settings', page)} />}
      </Stack.Screen>
      <Stack.Screen name="Request" options={props => requestOptions(props, air.ink, data.attention.find(item => item.id === props.route.params.id)?.kind)}
        layout={({ route, children }) => <RequestFrame {...{ route, children }} shown={opening?.shown} />}>
        {({ route, navigation }) => <RequestScreen {...{ route, navigation, auth, state, data, live, drafting, previewOffset, allowance }}
          openRules={() => { if (navigationRef.isReady()) navigationRef.navigate('Settings', { name: 'No-approval rules' }); }}
          renewing={id => ownRenewals.add(id)} />}
      </Stack.Screen>
    </Stack.Navigator>
    <Exit>{live && answered && !stale && consent && <ConnectorConsent
      key={data.user.id + '/' + data.workspaceId}
      link={consent} request={request} userId={data.user.id} workspaceId={data.workspaceId}
      email={data.user.email} workspace={data.workspaceName?.trim() ? data.workspaceName.trim() + ' · ' + data.workspaceId.slice(-8) : data.workspaceId} />}</Exit>
    <PageCard pages={navigationRef} toast={toast} />
    {(!layers.top || layers.top.modal) && banner}
    </NavigationContainer>
    </Overlaid.Provider>
  </BannerLayer.Provider>
  </KnownPeople>
  </DraftsProvider>
  </AutomationsProvider></UnsavedProvider></PlaceProvider></Decisions.Provider>);
}
