import { t } from '../i18n/index.ts';
import type { useAuth } from '../auth/useAuth';
import { groupedRules } from './presentation';
import { liveSetup } from '../onboarding/entry';
import { ConnectorConsent } from '../onboarding/ConnectorConsent';
import type { ConsentLink } from '../onboarding/useConsentLink';
import { useSetupBrowser } from '../onboarding/useSetupBrowser';
import { Setup } from '../onboarding/Setup';
import { AssistantPicker } from '../onboarding/AssistantPicker';
import { displayName } from '../onboarding/instructions';
import { type Assistant, initialSetup, liveInboxStatus, reduceSetup, setupRoutes, type SetupState } from '../onboarding/model';
import type { Guide } from '../onboarding/progress';
import { ActivityDetail, ActivityList } from '../activity/Activity';
import { activityEntry, type ActivityKey } from './recovery';
import { Reconnect } from './Reconnect';
import { useApprovalPush } from '../notifications/useApprovalPush';
import { useNoticeOpening } from '../notifications/useNoticeOpening';
import { attentionSubject, inboxAccess, offerFirstApproval } from './feedState';
import { Feed, ItemIcon } from './Feed';
import { requireOptionalNativeModule } from 'expo';
import { BannerLayer, RequestBanner, useBannerLayers } from '../notifications/BannerLayer';
import { ForegroundBanner } from '../notifications/foregroundBanner';
import { bannerScope, bannerTarget, foregroundArrivals, type ReviewIntent, type reviewRef } from '../notifications/foreground';
import { OpeningReview, ReviewHeader } from '../notifications/OpeningReview';
import { scopedReview, type ReviewPreview } from '../notifications/scopedReview';
import { approvalOpening, type OpeningState } from '../notifications/opening';
import { resolveReview, reviewOpener } from '../notifications/review';
import { StackActions, useNavigationContainerRef, type NavigatorScreenParams, DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SymbolView } from '../ui/Symbol';
import { AppState, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import { AssistantCache } from '../onboarding/useAssistantStatus';
import { recordConnections, recordStep } from '../journey/events';
import { type ReactNode, useContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decisionForeground } from '../approval/foreground';
import { Review, type Typed } from '../approval/Review';
import { within } from '../approval/memory';
import { typed, UnsavedProvider } from '../approval/unsaved';
import { AllowFailure, useAllow } from '../approval/Allow';
import { allowClient } from './allow';
import { loadOriginal } from './original';
import { DecisionToast } from '../attention/DecisionToast';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import type { Activity, AttentionAction } from '../attention/model';
import { approvedMessage, checkDraft, requestShown, reviewDraft, sameRequest, saveEdit } from './approval';
import { Action } from '../ui/Air';
import { useReducedMotion } from '../ui/Motion';
import { Touch } from '../ui/Touch';
import type { AppData } from './contract';
import { Preferences } from './Preferences';
import { Finish, Mark, Page, Row, Section } from './Rows';
import type { PreferencePage } from './presentation';
import { type heldTaps, otherWorkspace } from './workspace';
import { AutomationDetail, AutomationProblem, AutomationRun, Automations, AutomationsProvider } from '../automations/Automations';
import { DraftNotice } from '../drafts/DraftNotice';
import { DraftReview, type Typing as DraftTyping } from '../drafts/DraftReview';
import { Drafts } from '../drafts/Drafts';
import { moment } from '../i18n/dates.ts';
import { DraftsProvider } from '../drafts/Provider';
import type { Ref as DraftRef } from '../drafts/contract';
import { TabHeader } from '../navigation/TabHeader';
import { SystemTabs, Tab, TabPane } from '../navigation/TabBar';
import { attentionHome, type ActivityRoutes, type AttentionRoutes, type AutomationRoutes,
  type DraftRoutes, type TabRoutes } from '../navigation/tabs';
import { glance, pagesOf, PlaceProvider, places } from '../navigation/place';
import { useSettings } from './useSettings';
import { rating } from '../rating/rating';
import { AskSheet, askSheetOptions } from './AskFirst';

type Routes = { Ask: undefined; Assistants: { client: Assistant } | undefined; Setup: SetupState & { revisit?: boolean }; Practice: undefined; Draft: DraftRef; History: ActivityKey; Tabs: NavigatorScreenParams<TabRoutes> | undefined; Settings: PreferencePage | undefined; Request: { fromNotification?: boolean; notificationTicket?: number; edited?: boolean; changed?: boolean; choice?: 'APPROVE' | 'REJECT'; sheet?: boolean; id: string; revision: number; createdAt: string; mailboxId: string } };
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

type Request = { item: AppData['attention'][0]; box: AppData['mailboxes'][0] };
/** Text typed for a request that waits for approval. `item` is the version the editor opened with, `base` the one the next save is about. */
type RequestTyping = Request & { base: Request['item'] } & Pick<Typed, 'next'>;
const onServer = (item: Request['item']) => (name: string) => !!item.draft?.attachments?.some(file => file.name === name);
const requestKey = ({ id, createdAt, mailboxId }: { id: string; createdAt: string; mailboxId: string }) => 'request/' + JSON.stringify([id, createdAt, mailboxId]);

// Shows one workspace. Another one mounts a new Dashboard (App.tsx), so no list,
// selection or pending answer moves along.
export function Dashboard({ auth, joined, guide, switchAccount, onReady, consent, chooseWorkspace, taps, loading }: {
  chooseWorkspace: (id: string) => void;
  taps: ReturnType<typeof heldTaps>;
  loading?: ReactNode;
  joined: boolean;
  consent?: ConsentLink;
  onReady: () => void;
  auth: ReturnType<typeof useAuth>; guide: Guide; switchAccount?: () => void;
}) {
  const [progress, setProgress] = useState(guide.progress);
  const [saveFailed, setSaveFailed] = useState(false);
  const lastWrite = useRef(0);
  function remember(setup: SetupState, completed = false) {
    const write = ++lastWrite.current;
    setProgress({ setup, completed });
    void guide.save({ setup, completed }).then(ok => {
      if (write === lastWrite.current) setSaveFailed(!ok);
    });
  }

  const { request, signOut } = useAccount();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const window = useWindowDimensions();
  const navigationRef = useNavigationContainerRef<Routes>();
  // Requests this phone put back up for approval. Nobody needs a banner for their own.
  const [ownRenewals] = useState(() => new Set<string>());
  const [arrivals] = useState(() => foregroundArrivals(ownRenewals));
  const layers = useBannerLayers();
  const lease = useRef<{ key: string; started: number } | null>(null);
  const [queued, queue] = useState<ReviewIntent>();
  const [notice, setNotice] = useState<ReturnType<typeof reviewRef>>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);
  const dismissCurrent = useCallback(() => setNotice(old => old === notice ? undefined : old), [notice]);
  const [reviews] = useState(() => reviewOpener<Routes['Request']>(
    () => navigationRef.isReady(), decisionForeground, target => {
      const route = navigationRef.getCurrentRoute();
      const same = route?.name === 'Request' && route.params.id === target.id &&
        route.params.createdAt === target.createdAt && route.params.revision === target.revision;
      // Also protect a request that was already open before the notification tap.
      const params = { ...target, fromNotification: true };
      navigationRef.dispatch(same ? StackActions.replace('Request', params) : StackActions.push('Request', params));
    },
  ));
  const previewOffset = useRef(0);
  const [{ status: openingState, preview }, setOpening] = useState<{
    status: OpeningState; preview?: ReviewPreview;
  }>({ status: 'idle' });
  const opening = useMemo(() => alerts ? approvalOpening(
    () => taps.take('review', () => alerts.takeAsync()), (status, preview) => {
      previewOffset.current = 0;
      setOpening({ status, preview });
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
    dismissNotice();
    await opening?.resolve(snapshot, signal);
  }, [arrivals, dismissNotice, opening]);
  const owner = auth.environment + ':' + auth.userId;
  const [before] = useState(() => glance.take(owner, auth.resumed)?.data);
  const state = useSettings(request, onResume, opening, before);
  useEffect(() => {
    if (!alerts?.statusAsync) return;
    const listener = alerts.addListener?.('reviewReady', state.checkReview);
    return () => listener?.remove();
  }, [state.checkReview]);
  const [selecting, setSelecting] = useState(false);
  // A request whose editor is open, or whose draft is being checked. Its screen
  // moves on to a newer version, and stays when the request is gone, so typed
  // text is not lost. Any other screen shows a newer version and says so.
  const [held, hold] = useState<Request>();
  const shown = useRef(0);
  const base = useRef<Request['item']>(undefined);
  const [receipt, setReceipt] = useState<Activity>();
  const dismiss = useCallback((event: AttentionAction) => {
    if (event.type === 'clearReceipt') setReceipt(prev => prev === event.activity ? undefined : prev);
  }, []);
  const { data, refresh, refreshing, stale } = state;
  useEffect(() => { if (data) glance.data(owner, data); }, [data, owner]);
  const workspaceId = data?.workspaceId;
  const allowance = useMemo(() => workspaceId && auth.userId
    ? allowClient(request, { userId: auth.userId, workspaceId }) : undefined, [request, auth.userId, workspaceId]);
  const allow = useAllow(allowance, id => setReceipt(old => ({ id, title: old?.id === id ? old.title : '', mailbox: '', time: '', outcome: t('Approved. Rule saved.') })));
  const drafting = useMemo(() => workspaceId && auth.userId
    ? within(typed.for(owner), workspaceId + '/') : undefined, [owner, auth.userId, workspaceId]);
  const place = useMemo(() => workspaceId && auth.userId
    ? within(places.for(owner), workspaceId + '/') : undefined, [owner, auth.userId, workspaceId]);
  // Read once, for the first screen. Later it only follows along.
  const pages = useRef<{ state: ReturnType<typeof pagesOf> }>(undefined);
  if (place) pages.current ??= { state: place.get('pages') };
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const scoped = bannerScope(auth, data, stale || state.revalidating, foreground);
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
  useApprovalPush(request, data, stale || state.revalidating || !foreground ? undefined : data);
  const [mounted, setMounted] = useState(false);
  // Back to an editor that a lock, or another text size, took away. Not over
  // anything else that is opening, and once: later it opens from its row.
  const returned = useRef(false);
  useEffect(() => {
    if (!mounted || !drafting || openingState !== 'idle' || returned.current) return;
    // The same pages are open again, and the editor with them.
    if (pages.current?.state) { returned.current = true; return; }
    const { all } = drafting;
    function open() {
      if (returned.current || !navigationRef.isReady()) return;
      const request = all<RequestTyping>('request/').at(-1);
      const draft = all<DraftTyping>('draft/').at(-1);
      if (!request && !draft) { returned.current = true; return; }
      if (navigationRef.getRootState()?.routes.length !== 1) return;
      returned.current = true;
      if (request) {
        const { id, revision, createdAt, mailboxId } = request.item;
        navigationRef.dispatch(StackActions.push('Request', { id, revision, createdAt, mailboxId }));
      } else navigationRef.dispatch(StackActions.push('Draft', { id: draft!.opened.id, mailboxId: draft!.opened.mailboxId }));
    }
    open();
    return navigationRef.addListener('state', open);
  }, [mounted, drafting, openingState, navigationRef]);
  useNoticeOpening(mounted && foreground && !stale && !state.revalidating && !layers.top?.modal &&
    (openingState === 'idle' || openingState === 'checking') ? data : undefined,
  page => {
    const route = navigationRef.getCurrentRoute();
    if (route?.name !== 'Settings' || JSON.stringify(route.params) !== JSON.stringify(page))
      navigationRef.dispatch(StackActions.push('Settings', page));
  }, { taps, choose: chooseWorkspace });
  useEffect(() => {
    // Keep the launch cover until a notification screen or the normal app is ready.
    if ((!data && stale) || (openingState !== 'idle' && openingState !== 'checking') ||
        (mounted && (openingState === 'idle' || before))) onReady();
  }, [data, stale, onReady, openingState, mounted, before]);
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
        dismissNotice();
        queue(undefined);
        if (status === 'background') opening?.clear();
      }
    }
    const subscription = AppState.addEventListener('change', changed);
    if (AppState.currentState === 'inactive') changed('inactive');
    return () => { generation++; subscription.remove(); };
  }, [dismissNotice, reviews, opening]);
  useEffect(() => {
    if (!scoped) {
      lease.current = null;
      return dismissNotice();
    }
    const next = arrivals(scoped);
    setNotice(old => next ?? (old && resolveReview(old, scoped) ? old : undefined));
  }, [scoped, arrivals, dismissNotice]);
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
      if (active && Date.now() < queued.expires && navigationRef.isReady())
        navigationRef.dispatch(StackActions.push('Request', target));
    });
    return () => { current = false; };
  }, [queued, scoped, layers.top, navigationRef]);
  const theme = air.dark ? DarkTheme : DefaultTheme;
  // Do not flash a progress view during an ordinary foreground check.
  const covered = openingState !== 'idle' && openingState !== 'checking';
  const cover = covered && <OpeningReview status={openingState} onScroll={y => { previewOffset.current = y; }}
    preview={foreground && auth.status === 'signedIn' ? preview : undefined}
    dismiss={data || stale ? opening?.clear : undefined} />;
  if (!data && openingState !== 'failed' && (!stale || covered)) return cover || loading || null;
  // No title bar above this one, so it clears the clock itself. iOS insets the page.
  if (!data) return <View style={{ flex: 1, backgroundColor: air.page, paddingTop: Platform.OS === 'android' ? inset.top : 0 }}><Page>
    <LoadProblem id="retry-account" title={openingState === 'failed' ? t('Couldn’t open this approval') : t('Can’t load this account')}
      retry={() => { if (stale) opening?.clear(); refresh(); }} />
    <Finish id="sign-out" label={t('Sign out')} action={signOut} danger />
  </Page></View>;

  const target = scoped && resolveReview(notice, scoped);
  const row = target && data.attention.find(item => item.id === target.id);
  const rich = row && data.mailboxes.find(box => box.id === row.mailboxId)?.notifications.payloadMode === 'rich';
  const live = liveSetup(auth, data);
  const access = inboxAccess(data);
  const canConnect = access === 'allowed';
  const approvals = { ...initialSetup(true), step: 'approvals', revisit: true } as const;
  const start = live && guide.firstVisit && !guide.progress.completed;
  const banner = scoped && <ForegroundBanner key={JSON.stringify([scoped.user.id, scoped.workspaceId])}
    lease={lease} deferred={layers.top?.modal}
    current={target && row && row.draft && (row.canDecide ?? data.noDelivery)
      ? { key: JSON.stringify([scoped.user.id, scoped.workspaceId, row.id, row.createdAt]), subject: rich ? row.subject : undefined }
      : undefined}
    dismiss={dismissCurrent} review={sheet => {
      if (!notice || !target || !foreground) return;
      dismissCurrent();
      queue({ ref: notice, mailboxId: target.mailboxId, sheet, expires: Date.now() + 60_000 });
    }} />;
  const stackOptions = { headerTintColor: air.blue, headerBackButtonDisplayMode: 'minimal',
    headerShadowVisible: false, headerTitleStyle: { color: air.ink }, animation: reduced ? 'none' : 'default' } as const;
  // A decision that wasn't confirmed can be opened again while it still waits.
  const undecided = receipt?.keep && data.attention.find(item => item.kind === 'approval' && item.id === receipt.id);
  const toast = receipt ? <DecisionToast message={receipt.outcome} activity={receipt} dispatch={dismiss} open={undecided ? () => {
    const { id, revision, createdAt, mailboxId } = undecided;
    if (navigationRef.isReady()) navigationRef.navigate('Request', { id, revision, createdAt, mailboxId });
  } : undefined} /> : !selecting && <DraftNotice open={ref => { if (navigationRef.isReady()) navigationRef.navigate('Draft', ref); }} />;
  const header = (name: keyof TabRoutes) => <TabHeader data={data} title={t(name)}
    settings={() => { if (navigationRef.isReady()) navigationRef.navigate('Settings'); }} />;
  const reconnect = (mailboxId: string) => {
    const problem = data.attention.find(item => item.kind === 'disconnected' && item.mailboxId === mailboxId);
    if (!problem || !navigationRef.isReady()) return false;
    const { id, revision, createdAt } = problem;
    navigationRef.dispatch(StackActions.push('Request', { id, revision, createdAt, mailboxId }));
    return true;
  };
  const openAttention = () => { if (navigationRef.isReady()) navigationRef.navigate('Tabs', attentionHome); };
  // Registered wherever it opens from, so Back returns there: a tab, or setup.
  const history = ({ route, navigation }: {
    route: { params: ActivityKey };
    navigation: { goBack: () => void; isFocused: () => boolean };
  }) => {
    const entry = activityEntry(data, route.params);
    const renewed = entry?.renewedAs && data.attention.find(item => item.kind === 'approval' && item.id === entry.renewedAs);
    return <ActivityDetail data={data} entry={entry} verifyDecisions={auth.verifyDecisions}
    review={renewed ? () => {
      const { id, revision, createdAt, mailboxId } = renewed;
      if (navigation.isFocused() && navigationRef.isReady()) navigationRef.navigate('Request', { id, revision, createdAt, mailboxId });
    } : undefined}
    stale={stale} saving={state.saving} back={navigation.goBack}
    reconnect={() => { if (navigation.isFocused()) reconnect(route.params.mailboxId); }}
    act={command => {
      if (!navigation.isFocused()) return Promise.resolve(false);
      if (command.action === 'renew') ownRenewals.add(command.id);
      return state.recover(command, navigation.isFocused);
    }} />;
  };
  return <PlaceProvider value={place}><UnsavedProvider value={drafting}><AutomationsProvider auth={auth} userId={data.user.id} workspaceId={data.workspaceId}>
    <DraftsProvider userId={data.user.id} workspaceId={data.workspaceId} verifyDecisions={auth.verifyDecisions} sample={data.noDelivery}>
    <BannerLayer.Provider value={{ ...layers, banner }}>
    <View style={{ flex: 1 }} pointerEvents={covered ? 'none' : 'auto'}
      accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
    <NavigationContainer initialState={pages.current?.state ?? (start ? {
    routes: [{ name: 'Tabs' }, ...setupRoutes(guide.progress.setup)],
    index: setupRoutes(guide.progress.setup).length,
  } : undefined)} onStateChange={next => place?.set('pages', pagesOf(next))} ref={navigationRef} onReady={() => { setMounted(true); void reviews.flush(); }}
    theme={{ ...theme, colors: { ...theme.colors, background: air.page, card: air.page, primary: air.blue } }}>
    <Stack.Navigator screenOptions={stackOptions}>
      <Stack.Screen name="Tabs" options={{ headerShown: false }}>
        {({ navigation }) => <SystemTabs data={data} reduced={reduced} hidden={selecting}>
          <Tab.Screen name="Attention">
            {() => <TabPane toast={toast}><AttentionStack.Navigator screenOptions={stackOptions}>
              <AttentionStack.Screen name="Feed" options={{ headerShown: false }}>
                {({ navigation: inner }) => <Feed key={JSON.stringify([data.workspaceId, data.user.id, data.noDelivery, auth.verifyDecisions])}
                  decide={async (change, current) => {
                    const focused = () => current() && inner.isFocused();
                    const settled = focused() ? await state.decideAll(change, focused) : undefined;
                    if (live && focused() && [...settled?.outcomes.values() ?? []].includes('done')) recordStep('review');
                    return settled;
                  }}
                  verifyDecisions={auth.verifyDecisions} blocked={state.saving || state.revalidating}
                  {...{ data, refresh, refreshing, stale }} assistantAuth={live ? auth : undefined}
                  settings={() => navigation.navigate('Settings')} selecting={setSelecting}
                  opening={!!browser.pending}
                  askFirst={{ store: { ...state, data }, environment: auth.environment, open: () => navigation.navigate('Ask') }}
                  access={live ? access : undefined}
                  practice={live && offerFirstApproval(progress.completed, data.activity)
                    ? () => navigation.push('Setup', approvals) : undefined}
                  connect={live && canConnect ? () => browser.start('inbox', inner.isFocused) : undefined}
                  setup={live ? () => navigation.navigate('Assistants') : undefined}
                  open={({ id, revision, createdAt, mailboxId, kind }) => {
                    const key = { id, createdAt, mailboxId, kind: 'send' as const };
                    if (kind === 'failed' && activityEntry(data, key)) inner.navigate('History', key);
                    else navigation.navigate('Request', { id, revision, createdAt, mailboxId });
                  }} />}
              </AttentionStack.Screen>
              <AttentionStack.Screen name="History" options={{ title: t('Details') }}>{history}</AttentionStack.Screen>
            </AttentionStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Drafts">
            {() => <TabPane toast={toast}><DraftStack.Navigator screenOptions={stackOptions}>
              <DraftStack.Screen name="DraftList" options={{ headerShown: false }}>
                {() => <Drafts header={header('Drafts')} canWrite={data.canWrite} mailboxes={data.mailboxes.length} selecting={setSelecting} reconnect={reconnect}
                  open={ref => navigation.navigate('Draft', ref)} />}
              </DraftStack.Screen>
            </DraftStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Automations">
            {() => <TabPane toast={<>{toast}<AutomationProblem /></>}><AutomationStack.Navigator screenOptions={stackOptions}>
              <AutomationStack.Screen name="AutomationList" options={{ headerShown: false }}>
                {({ navigation: inner }) => <Automations open={id => inner.navigate('Automation', { id })} header={header('Automations')} />}
              </AutomationStack.Screen>
              <AutomationStack.Screen name="Automation" options={{ title: t('Automation') }}>
                {({ navigation: inner, route }) => <AutomationDetail id={route.params.id} back={inner.goBack}
                  openRun={runId => inner.navigate('Run', { id: route.params.id, runId })}
                  openAttention={openAttention} reconnect={mailboxId => inner.isFocused() && reconnect(mailboxId)} />}
              </AutomationStack.Screen>
              <AutomationStack.Screen name="Run" options={{ title: t('Run') }}>
                {({ route }) => <AutomationRun {...route.params} openAttention={openAttention} />}
              </AutomationStack.Screen>
            </AutomationStack.Navigator></TabPane>}
          </Tab.Screen>
          <Tab.Screen name="Activity">
            {() => <TabPane toast={toast}><ActivityStack.Navigator screenOptions={stackOptions}>
              <ActivityStack.Screen name="Timeline" options={{ headerShown: false }}>
                {({ navigation: inner }) => <ActivityList {...{ data, refreshing, refresh, stale }} header={header('Activity')}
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
      <Stack.Screen name="Draft" options={{ headerShown: false }} layout={({ navigation, children }) =>
        <View style={{ flex: 1 }}><ReviewHeader back={navigation.goBack} title={t('Draft')} />{children}</View>}>
        {({ navigation, route }) => <DraftReview target={route.params} recipientDomain={data.recipientDomain} openAttention={openAttention}
          back={() => { if (navigation.isFocused()) navigation.goBack(); }} reconnect={reconnect}
          waiting={refresh} />}
      </Stack.Screen>
      <Stack.Screen name="Practice" options={{ title: t('Activity') }}>
        {({ navigation }) => <ActivityList {...{ data, refreshing, refresh, stale }}
          practice={live ? navigation.goBack : undefined}
          open={({ id, mailboxId, createdAt, kind }) => navigation.navigate('History', { id, mailboxId, createdAt, kind })} />}
      </Stack.Screen>
      <Stack.Screen name="History" options={{ title: t('Details') }}>{history}</Stack.Screen>
      <Stack.Screen name="Setup" listeners={({ route }) => ({
        focus: () => { if (!route.params.revisit) remember(route.params); },
      })} options={({ navigation }) => ({
        title: '', headerStyle: { backgroundColor: air.page },
        headerRight: () => <Touch testID="setup-skip" accessibilityRole="button"
          style={{ minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' }}
          onPress={() => navigation.popToTop()}>
          <Text style={{ color: air.blue, fontSize: 17 }}>{t('Finish later')}</Text>
        </Touch>,
      })}>
        {({ navigation, route }) => live ? <Setup store={{ ...state, data }} auth={auth} workspaceId={data.workspaceId} state={route.params} canConnect={canConnect} grouped={groupedRules({ data, stale }, Platform.OS)}
          status={liveInboxStatus(data.mailboxes, stale, refreshing)} retry={refresh}
          browser={{ pending: browser.pending, start: step => step === 'assistant' ? navigation.navigate('Assistants') : browser.start(step, navigation.isFocused) }}
          onPracticeRejected={() => {
            if (navigation.isFocused()) navigation.push('Practice');
          }}
          openSettings={name => navigation.push('Settings', { name })}
          send={event => {
            if (!navigation.isFocused()) return;
            const next = reduceSetup(route.params, event);
            if (next !== route.params) navigation.push('Setup', next);
          }}
          finish={() => {
            if (!navigation.isFocused()) return;
            if (!route.params.revisit || !progress.completed) remember(route.params, true);
            navigation.popToTop();
          }} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Assistants" options={({ route }) => ({
        title: route.params ? displayName(route.params.client) : t('AI assistants'),
      })}>
        {({ route, navigation }) => live ? <AssistantPicker key={data.workspaceId}
          {...{ auth, browser, data }} focused={navigation.isFocused} client={route.params?.client}
          choose={client => navigation.push('Assistants', { client })} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Settings" options={({ route }) => ({ title: t(route.params?.name ?? 'Settings') })}>
        {({ navigation, route }) => <Preferences store={{ ...state, data }} page={route.params} retry={refresh}
          auth={auth} switchAccount={switchAccount} chooseWorkspace={chooseWorkspace}
          reconnect={live && !canConnect ? undefined : id => {
            if (!navigation.isFocused()) return;
            const problem = data.attention.find(row => row.kind === 'disconnected' && row.mailboxId === id);
            if (!problem) return refresh();
            const { id: requestId, revision, createdAt, mailboxId } = problem;
            navigation.push('Request', { id: requestId, revision, createdAt, mailboxId });
          }}
          setup={live ? {
            resumed: !progress.completed && progress.setup.step !== 'mailbox',
            practice: () => navigation.push('Setup', approvals),
            saveFailed,
            open: () => {
              if (!navigation.isFocused()) return;
              if (progress.setup.step === 'assistant') return navigation.navigate('Assistants');
              const routes = [...navigation.getState().routes, ...setupRoutes(progress.completed ? initialSetup(true) : progress.setup)];
              navigation.reset({ routes, index: routes.length - 1 });
            },
            pending: browser.pending,
            assistant: () => navigation.navigate('Assistants'),
            connect: canConnect ? () => browser.start('inbox', navigation.isFocused) : undefined,
          } : undefined}
          onExit={signOut} back={navigation.goBack} open={page => navigation.push('Settings', page)} />}
      </Stack.Screen>
      <Stack.Screen name="Request" layout={({ route, navigation, children }) =>
        <View style={{ flex: 1 }} onLayout={route.params.notificationTicket
          ? () => opening?.shown(route.params.notificationTicket) : undefined}>
          {!route.params.sheet && <ReviewHeader back={navigation.goBack} />}
          {children}{route.params.sheet && <RequestBanner />}
        </View>} options={({ route, navigation }) => ({
        headerShown: !!route.params.sheet,
        ...(route.params.fromNotification ? { animation: 'none' as const } : {}),
        ...(route.params.sheet ? {
        title: t('Approval request'), presentation: 'modal', headerBackVisible: false,
        headerLeft: () => <Touch testID="close-approval-sheet" accessibilityLabel={t('Close')} accessibilityRole="button"
          onPress={navigation.goBack} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}>
          <SymbolView name={{ ios: 'xmark', android: 'close' }} size={20} tintColor={air.ink} />
        </Touch>,
      } : { title: t('Details') }),
      })}>
        {({ navigation, route }) => {
          const typing = drafting?.get<RequestTyping>(requestKey(route.params));
          const kept = held && sameRequest(held.item, route.params) ? held : typing;
          const { item, moved } = requestShown(data.attention, route.params, kept?.item);
          const changed = moved || !!route.params.changed;
          // A choice made on a notification was about the version it showed.
          const choice = item?.revision === route.params.revision ? route.params.choice : undefined;
          const box = data.mailboxes.find(row => row.id === item?.mailboxId) ?? kept?.box;
          if (item?.kind === 'approval' && item.draft && box && typeof data.noDelivery === 'boolean') {
            const { id, revision, createdAt, mailboxId } = item;
            const time = moment(createdAt);
            const now = () => state.latest()?.attention.find(row => sameRequest(row, item));
            const follow = () => {
              const typing = drafting?.get<RequestTyping>(requestKey(item));
              const mine = { item: typing?.item ?? item, box };
              shown.current = mine.item.revision;
              base.current = typing?.base ?? mine.item;
              hold(mine);
              return () => {
                const next = now();
                if (next && next.revision !== shown.current && navigation.isFocused())
                  navigation.setParams({ revision: next.revision, changed: true, choice: undefined });
                hold(old => old === mine ? undefined : old);
              };
            };
            return <Review item={{ id, revision, time, assistant: t('Review') }} simulation={false} choice={choice}
              live={{
                initialOffset: route.params.notificationTicket ? previewOffset.current : 0,
                verifyDecisions: auth.verifyDecisions,
                fromNotification: !!route.params.fromNotification,
                // Words nobody has read on this screen yet are confirmed like an edit.
                edited: !!route.params.edited || changed,
                changed,
                justSaved: !!route.params.edited && !changed,
                hold: follow,
                typed: typing && {
                  draft: reviewDraft(typing.item.draft!, box.email), held: typing.item.edit,
                  next: { ...typing.next, attachments: typing.next.attachments.filter(onServer(typing.item)) },
                  lost: !typing.next.attachments.every(onServer(typing.item)),
                },
                keep: next => drafting?.set(requestKey(item), next && { ...(kept ?? { item, box }), base: base.current ?? item, next } satisfies RequestTyping | undefined),
                check: live && item.saved && item.canDecide && auth.userId && workspaceId && !data.noDelivery ? async signal => {
                  const release = follow();
                  try {
                    const status = await checkDraft(request, { userId: auth.userId!, workspaceId }, { id, mailboxId, createdAt, revision }, signal);
                    if (status === 'changed') await state.reload();
                    return status;
                  } finally { release(); }
                } : undefined,
                revalidating: state.revalidating,
                readOnly: !data.canWrite || !(item.canDecide ?? data.noDelivery),
                editable: data.canWrite && (item.canDecide ?? data.noDelivery) && (!!item.edit || (item.draft.editable ?? data.noDelivery)),
                held: item.edit,
                remote: item.draft.attachments && {
                  attachments: item.draft.attachments,
                  fetch: (attachmentId, signal) => request('/settings/attachment', {
                    method: 'POST', signal, body: { id, mailboxId, createdAt, revision, attachmentId },
                  }),
                },
                senderWarning: item.senderWarning,
                draft: reviewDraft(item.draft, box.email), saving: state.saving, stale,
                // The app can't edit a forward, so an editable draft never has one.
                allow: live && allowance && !data.noDelivery && item.canDecide && item.draft.editable === false
                  ? signal => allowance.offer({ id, mailboxId, createdAt, revision }, signal) : undefined,
                original: live && item.forward && auth.userId && workspaceId && !data.noDelivery
                  ? signal => loadOriginal(request, { userId: auth.userId!, workspaceId }, { id, mailboxId, createdAt, revision }, signal) : undefined,
                noDelivery: data.noDelivery, recipientDomain: data.recipientDomain,
                save: async (draft, files) => {
                  const result = await saveEdit({ opened: kept?.item ?? item, base: base.current ?? item }, draft, files, {
                    now, refusal: state.refusal, reload: state.reload,
                    act: change => navigation.isFocused() ? state.act(change) : Promise.resolve(false),
                  });
                  if ('why' in result) {
                    base.current = result.base;
                    // Also for an editor that a lock takes away after this answer.
                    const typing = drafting?.get<RequestTyping>(requestKey(item));
                    if (typing) drafting?.set(requestKey(item), { ...typing, base: result.base } satisfies RequestTyping);
                    return result.why;
                  }
                  shown.current = result.saved.revision;
                  if (navigation.isFocused()) navigation.setParams({ revision: shown.current, edited: true, changed: undefined, choice: undefined });
                },
              }}
              onDecision={async (decision, _edited, always) => {
                const action = decision === 'approved' ? 'approve' : 'reject';
                if (!navigation.isFocused()) return false;
                const receipt = { id, title: item.subject, mailbox: box.email, time };
                if (!await state.act({ id, mailboxId, createdAt, revision, action }, navigation.isFocused)) {
                  // The review says so itself while it is open.
                  if (!navigation.isFocused())
                    setReceipt({ ...receipt, keep: true, outcome: t('Couldn’t confirm this decision. Check Attention for the latest status.') });
                  return false;
                }
                if (choice) rating.pass();
                // After the approval, and only then. The server checks it again.
                if (always && action === 'approve') void allow.create({ key: { id, mailboxId, createdAt, revision }, offer: always });
                if (live) recordStep('review');
                const outcome = action === 'reject' ? t('Draft rejected') : approvedMessage(state.latest(), item);
                setReceipt({ ...receipt, outcome });
                if (navigation.isFocused()) navigation.goBack();
                return true;
              }} />;
          }
          if (!item && !stale && route.params.id === route.params.mailboxId &&
              data.mailboxes.some(m => m.id === route.params.mailboxId && m.status === 'active')) {
            return <Page>
              <Section><Row title={t('Mailbox reconnected')} icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} tone="green" />} /></Section>
              <Action testID="request-close" label={t('Done')} onPress={navigation.goBack} />
            </Page>;
          }
          if (item?.kind === 'disconnected' && box) return <Reconnect auth={auth}
            box={box} item={item} data={data} stale={stale} saving={state.saving} refresh={refresh}
            back={navigation.goBack} recover={state.recover} />;
          return <Page>
            {!stale && item && box ? <>
              <Section label={item.kind === 'approval' ? t('Awaiting approval') : t('Needs a fix')}>
                <Row title={attentionSubject(item)} icon={<ItemIcon kind={item.kind} subject={item.subject} />} detail={moment(item.createdAt)} />
                <Row title={t('Mailbox')} detail={box.email} />
                {!!item.recipients.length && <Row title={t('To')} detail={item.recipients.join(', ')} />}
              </Section>
              {item.kind === 'approval' ? <Text style={[s.caption, { color: air.body }]}>{t('This request is read-only.')}</Text>
                : <Action label={t('Mailbox settings')} testID="request-mailbox"
                  onPress={() => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })} />}
            </> : stale ? <LoadProblem id="request-retry" title={t('This request couldn’t be verified.')} retry={refresh} />
              : <Centered alert icon={{ ios: 'envelope', android: 'mail' }} title={t('This request changed or is no longer pending.')} />}
            <Action secondary label={t('Back to Attention')} testID="request-close" onPress={() => navigation.popTo('Tabs', attentionHome)} />
          </Page>;
        }}
      </Stack.Screen>
    </Stack.Navigator>
    {live && !stale && consent && <ConnectorConsent
      key={data.user.id + '/' + data.workspaceId}
      link={consent} request={request} userId={data.user.id} workspaceId={data.workspaceId}
      email={data.user.email} workspace={data.workspaceName?.trim() ? data.workspaceName.trim() + ' · ' + data.workspaceId.slice(-8) : data.workspaceId} />}
    {allow.failure && foreground && !covered && <AllowFailure key={allow.failure.key.id} failure={allow.failure} close={allow.clear}
      retry={() => void allow.create(allow.failure!)}
      open={() => { allow.clear(); navigationRef.navigate('Settings', { name: 'No-approval rules' }); }} />}
    {!layers.top && banner}
    </NavigationContainer>
    </View>
    {cover}
  </BannerLayer.Provider>
  </DraftsProvider>
  </AutomationsProvider></UnsavedProvider></PlaceProvider>;
}

const s = StyleSheet.create({ caption: { fontSize: 15, lineHeight: 21 } });
