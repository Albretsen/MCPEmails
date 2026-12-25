import { clearJourney } from './src/journey/events';
import { rating } from './src/rating/rating';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as Capture from 'expo-screen-capture';
import { SymbolView } from './src/ui/Symbol';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Linking, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { alerts, showAlert } from './src/ui/alert';
import { AlertHost, NoAlerts } from './src/ui/AlertHost';
import { useCovered } from './src/ui/covered';
import Animated, { Easing, FadeInDown, FadeOutDown, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { createGuideStore, transientGuide, type Guide } from './src/onboarding/progress';
import { destination, type HeldSample, type Scenario } from './src/attention/model';
import { afterAuthentication, localAttention, previewTarget, type DraftScenario, type PreviewTarget } from './src/onboarding/entry';
import { entryStore, FirstRun } from './src/onboarding/FirstRun';
import { ArrivalCheck, useArrival } from './src/ui/Arrival';
import { arrival, fadeOut, skyPointerEvents } from './src/ui/arrivalTiming';
import { useAttention } from './src/attention/theme';
import { CloudSky, DepartingSky, type SkyLayout } from './src/ui/CloudSky';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSuccessSounds } from './src/audio/useSuccessSounds';
import { Account } from './src/auth/Account';
import { heldTaps, workspaceChoice, workspaceVisit } from './src/settings/workspace';
import { t } from './src/i18n';
import { useConsentLink, type ConsentLink } from './src/onboarding/useConsentLink';
import { decisionForeground } from './src/approval/foreground';
import { typed } from './src/approval/unsaved';
import { glance, places } from './src/navigation/place';
import { createSession } from './src/auth/session';
import { connectedAssistant, connectionLabel } from './src/onboarding/assistantStatus';
import { assistantHints, createAssistantCache } from './src/onboarding/assistantCache';
import { AssistantCache } from './src/onboarding/useAssistantStatus';
import { Dashboard } from './src/settings/Dashboard';
import { automaticOnLaunch, developmentAvailable, useAuth } from './src/auth/useAuth';
import { Breeze, useBreeze } from './src/ui/Breeze';
import { ReducedMotion, useReducedMotion } from './src/ui/Motion';
import { developmentEntry } from './src/ui/registration';
import { Launch, Session } from './src/ui/Session';

type Auth = ReturnType<typeof useAuth>;

// Mount the destination immediately. The opaque sky consumes a touch to
// dismiss it, so the same tap cannot trigger an unseen action underneath.
function Arrival({ auth, play, reducedMotion }: {
  auth: Auth | null; play: () => () => void; reducedMotion: boolean;
}) {
  const air = useAttention();
  const departure = useContext(DepartingSky);
  const [source] = useState(() => departure?.current);
  const { width, height } = useWindowDimensions();
  const [dismissed, setDismissed] = useState(false);
  const clock = useArrival(auth, reducedMotion, play, dismissed);
  const offset = useSharedValue(0);
  const [finished, setFinished] = useState(false);
  const fade = useAnimatedStyle(() => ({
    opacity: fadeOut(clock?.value ?? arrival.end, arrival.reveal, arrival.end),
    pointerEvents: skyPointerEvents(clock?.value ?? arrival.end),
  }));
  const check = useAnimatedStyle(() => ({
    opacity: fadeOut(clock?.value ?? arrival.end, 950, arrival.clearCheck),
  }));
  useAnimatedReaction(
    () => clock !== null && clock.value >= arrival.end,
    done => { if (done) scheduleOnRN(setFinished, true); },
  );
  if (dismissed || finished || !clock || reducedMotion) return null;
  const artHeight = source?.height ?? Math.min(400, Math.max(160, height * (height < 730 ? .31 : .36)));
  return (
    <Animated.View
      onTouchStart={() => setDismissed(true)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, {
        backgroundColor: air.page, justifyContent: 'center', overflow: 'hidden', zIndex: 1,
      }, fade]}
    >
      <CloudSky width={width} height={artHeight} canvas={height} clock={clock}
        dark={air.dark} offset={offset} insetFlight={source?.inset} />
      <Animated.View style={check}>
        <ArrivalCheck takeoff clock={clock} dark={air.dark} />
      </Animated.View>
    </Animated.View>
  );
}

type Preview = { scenario: PreviewTarget; sequence: number };
type Entry = { startedAuth: boolean; preview: Preview | null };
const defaultMode = __DEV__
  ? developmentEntry(require('./src/ui/testMode').testMode, developmentAvailable, automaticOnLaunch)
  : 'regular';
const normal: Entry = { startedAuth: true, preview: null };

function PreviewHome({ preview, exit }: { preview: Preview; exit: () => void }) {
  const [sample, setSample] = useState(false);
  const welcome = preview.scenario === 'welcome';
  const wind = useBreeze(welcome && !sample, useReducedMotion());
  if (!__DEV__) return null;
  const { AttentionNavigation } = require('./src/attention/Navigation') as typeof import('./src/attention/Navigation');
  if (preview.scenario.startsWith('drafts/')) {
    const { DraftsPreview } = require('./src/drafts/Preview') as typeof import('./src/drafts/Preview');
    return <DraftsPreview scenario={preview.scenario.slice(7) as DraftScenario} exit={exit} />;
  }
  if (preview.scenario === 'locked') return <LockedPreview exit={exit} />;
  if (preview.scenario === 'workspaces') return <WorkspacesPreview exit={exit} />;
  if (preview.scenario.startsWith('held')) {
    const { HeldPreview } = require('./src/attention/HeldPreview') as typeof import('./src/attention/HeldPreview');
    return <HeldPreview sample={preview.scenario as HeldSample} exit={exit} />;
  }
  if (preview.scenario !== 'welcome') return <AttentionNavigation scenario={preview.scenario as Scenario} auth={null} exitPreview={exit} />;
  if (sample) return <AttentionNavigation startMailbox auth={null} exitPreview={exit} />;
  return <Breeze.Provider value={wind}>
    <FirstRun auth={null} onExit={exit} onSample={() => setSample(true)}
      onTestSignIn={defaultMode === 'regular' ? undefined : exit} />
  </Breeze.Provider>;
}

// The real switching between workspaces, over sample data. The choice is
// remembered as for an account, so opening the link again returns to it.
function WorkspacesPreview({ exit }: { exit: () => void }) {
  const [server] = useState(() => __DEV__ ? (require('./src/attention/heldSample') as typeof import('./src/attention/heldSample')).workspacesRequest() : null);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  useEffect(() => server?.stop, [server]);
  if (!__DEV__ || !server) return null;
  const { sampleAuth } = require('./src/attention/HeldPreview') as typeof import('./src/attention/HeldPreview');
  return <SignedIn auth={sampleAuth(server.request, exit)} ready={ready} onReady={onReady} />;
}

// The real app lock and the real screens behind it, over sample data. The phone
// is not asked who you are: Unlock always opens.
function LockedPreview({ exit }: { exit: () => void }) {
  const [sample] = useState(() => {
    if (!__DEV__) return null;
    const server = (require('./src/attention/heldSample') as typeof import('./src/attention/heldSample')).workspacesRequest();
    const { sampleAuth } = require('./src/attention/HeldPreview') as typeof import('./src/attention/HeldPreview');
    const { userId } = sampleAuth(server.request, exit);
    const person = () => ({ id: userId!, email: 'casey@example.com', refresh: 'sample', access: 'sample', expiresAt: Date.now() + 3_600_000 });
    let saved: import('./src/auth/session').Saved | null = { id: userId!, refresh: 'sample', lock: true };
    const session = createSession({ authenticate: async () => person(), refresh: async () => person(), revoke: async () => {} }, {
      load: async () => saved, save: async value => { saved = value; }, remove: async () => { saved = null; }, verify: async () => true,
    });
    const request = ((path, options) => session.account(() => server.request(path, options))) as typeof server.request;
    return { server, session, base: sampleAuth(request, exit) };
  });
  const session = sample?.session;
  const state = useSyncExternalStore(session?.subscribe ?? (() => () => {}), () => session?.snapshot());
  useEffect(() => {
    if (!session) return;
    const listener = AppState.addEventListener('change', next => {
      if (next === 'background') session.background(Date.now(), performance.now());
      if (next === 'active') void session.foreground(Date.now(), performance.now());
    });
    void session.retry();
    return () => { listener.remove(); sample?.server.stop(); };
  }, [session, sample]);
  const reducedMotion = useReducedMotion();
  if (!sample || !session || !state) return null;
  const auth = { ...sample.base, ...state, unlock: session.unlock, retry: session.retry, clearError: session.clearError,
    returned: () => void session.foreground(Date.now(), performance.now()) } as Auth;
  return <Gate auth={auth} preview={false} mode="regular" play={() => () => {}} reducedMotion={reducedMotion} />;
}

// A cold preview has no authentication effects. A warm preview preserves
// the mounted session controller so its lock and expiry checks still run.
function EntryPoint() {
  const [mode, setMode] = useState<typeof defaultMode>(defaultMode);
  const [entry, setEntry] = useState<Entry | null>(__DEV__ ? null : normal);
  const open = useCallback((scenario: PreviewTarget) => {
    if (!__DEV__) return;
    setEntry(previous => ({
      startedAuth: previous?.startedAuth ?? false,
      preview: { scenario, sequence: (previous?.preview?.sequence ?? 0) + 1 },
    }));
  }, []);
  useEffect(() => {
    if (!__DEV__) return;
    let received = false;
    const subscription = Linking.addEventListener('url', ({ url }) => {
      const scenario = previewTarget(url ?? null, __DEV__);
      if (scenario) {
        received = true;
        open(scenario);
      }
    });
    void Linking.getInitialURL().catch(() => null).then(url => {
      if (received) return;
      const scenario = previewTarget(url ?? null, __DEV__);
      if (scenario) open(scenario);
      else setEntry(normal);
    });
    return () => { received = true; subscription.remove(); };
  }, [open]);
  const exit = useCallback(() => setEntry(normal), []);
  const wind = useBreeze(!entry, useReducedMotion());
  if (!entry) return <Breeze.Provider value={wind}><Launch /></Breeze.Provider>;
  if (!entry.startedAuth && entry.preview) {
    return <PreviewHome key={entry.preview.sequence} preview={entry.preview} exit={exit} />;
  }
  return <AppContent key={mode} mode={mode} preview={entry.preview} exit={exit}
    changeMode={defaultMode === 'regular' ? undefined :
      () => setMode(mode === 'regular' ? defaultMode : 'regular')} />;
}

const hintKey = 'mcpemails.assistant.v1';
const hints = assistantHints({
  getCompletion: scope => SecureStore.getItemAsync('mcpemails.assistant.completed.' + scope),
  setCompletion: (scope, value) => SecureStore.setItemAsync('mcpemails.assistant.completed.' + scope, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  digest: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
  get: () => SecureStore.getItemAsync(hintKey),
  set: value => SecureStore.setItemAsync(hintKey, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  remove: () => SecureStore.deleteItemAsync(hintKey),
});

const loadGuide = createGuideStore({
  digest: scope => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, scope),
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
});

const workspaces = workspaceChoice({
  digest: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  remove: key => SecureStore.deleteItemAsync(key),
});

const welcomeAssistant = FadeInDown.duration(200).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const settleAssistant = FadeOutDown.duration(240).easing(Easing.inOut(Easing.quad)).reduceMotion(ReduceMotion.System);

function AssistantNotice({ cache }: { cache: ReturnType<typeof createAssistantCache> }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const { bottom } = useSafeAreaInsets();
  const [label, show] = useState<string>();
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    function present() {
      const snapshot = cache.snapshot();
      const live = connectedAssistant(snapshot.status);
      // Drop even a visible label when the workspace or active proof clears.
      if (!snapshot.workspaceId || !live || !snapshot.milestone?.completed) {
        clearTimeout(timer);
        show(undefined);
        return;
      }
      show(previous => previous === connectionLabel(live) ? previous : undefined);
      // The native sheet begins dismissing before its promise resolves.
      // Wait until it clears and verify the app is actually foregrounded.
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!await decisionForeground(() => current).catch(() => false) || !current) return;
        const name = cache.takeSuccess();
        if (name) show(connectionLabel(name));
      }, 450);
    }
    const unsubscribe = cache.subscribe(present);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') present();
      if (state === 'background') { clearTimeout(timer); show(undefined); }
    });
    present();
    return () => { current = false; clearTimeout(timer); unsubscribe(); subscription.remove(); };
  }, [cache]);
  useEffect(() => {
    if (!label) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(label);
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      if (active) timer = setTimeout(() => show(undefined), Math.max(4000, ms));
    };
    if (Platform.OS === 'android') void AccessibilityInfo.getRecommendedTimeoutMillis(4000).then(schedule, () => schedule(4000));
    else void AccessibilityInfo.isScreenReaderEnabled().then(on => schedule(on ? 6500 : 4000), () => schedule(4000));
    return () => { active = false; clearTimeout(timer); };
  }, [label]);
  if (!label) return null;
  return <Animated.View pointerEvents="none" entering={reduced ? undefined : welcomeAssistant}
    exiting={reduced ? undefined : settleAssistant} style={{ position: 'absolute', alignSelf: 'center',
      flexDirection: 'row', alignItems: 'center', gap: 8, bottom: bottom + 76, maxWidth: '92%', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 24, backgroundColor: air.ink }}>
    <SymbolView name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} tintColor={air.paper} size={22} />
    <Text testID="assistant-connected" accessibilityLiveRegion="polite"
      style={{ flexShrink: 1, fontSize: 16, fontWeight: '600', color: air.paper, textAlign: 'center' }}>{label}</Text>
  </Animated.View>;
}

type Home = { auth: Auth; ready: boolean; consent?: ConsentLink; switchAccount?: () => void; onReady: () => void };

// One visit to one workspace. Choosing another mounts a new one, which drops
// every list, selection, count and unfinished read of the old one.
function WorkspaceHome({ auth: account, switchAccount, onReady, consent, ready, workspace, returning, lost, shown, joined, ...home }: Home & {
  workspace?: string; returning: boolean; lost: () => void; shown: (id: string) => void; joined: boolean; guide: Guide;
  chooseWorkspace: (id: string) => void; taps: ReturnType<typeof heldTaps>;
}) {
  const air = useAttention();
  const [visit] = useState(() => workspaceVisit(account.request, workspace, lost, shown));
  useEffect(() => { visit.open(); return visit.close; }, [visit]);
  const auth = { ...account, request: visit.request };
  const [assistant] = useState(() => (auth.environment === 'staging' || auth.environment === 'production') && !auth.automatic && auth.userId
    ? createAssistantCache({ userId: auth.userId, environment: auth.environment, request: auth.request }, hints) : null);
  useEffect(() => {
    if (!assistant) return;
    // Race guide selection and the initial Settings load. Neither awaits us.
    void assistant.hydrate();
    if (AppState.currentState === 'active') void assistant.refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') assistant.cancel();
    });
    return () => { subscription.remove(); assistant.reset(); };
  }, [assistant]);
  return <Account.Provider value={{ request: auth.request, signOut: auth.signOut }}>
    <AssistantCache.Provider value={assistant}>
      <Dashboard {...home} joined={joined} consent={consent} onReady={onReady} auth={auth} switchAccount={switchAccount}
        loading={returning && <View style={{ flex: 1, justifyContent: 'center', backgroundColor: air.page }}>
          <ActivityIndicator size="large" color={air.blue} accessibilityLabel={t('Opening workspace…')} />
        </View>} />
      {ready && assistant && <AssistantNotice cache={assistant} />}
    </AssistantCache.Provider>
  </Account.Provider>;
}

// Select the first route under the moving sky before starting the arrival.
// A lock, logout or user switch unmounts this scope and drops late reads.
function SignedIn(props: Home) {
  const { auth, onReady } = props;
  const [newAccount] = useState(auth.newAccount);
  const [taps] = useState(() => heldTaps());
  // A new number is a new visit, also to the same workspace.
  const owner = auth.environment + ':' + auth.userId;
  const [before] = useState(() => glance.take(owner, auth.resumed));
  const [place, setPlace] = useState<{ id?: string; visit: number }>({ id: before?.id, visit: 0 });
  const go = useCallback((id?: string) => {
    // Another workspace starts at Attention, also when a notification chose it.
    places.clear();
    glance.drop();
    void workspaces.save(auth.environment, auth.userId, id);
    setPlace(({ visit }) => ({ id, visit: visit + 1 }));
  }, [auth.environment, auth.userId]);
  const lost = useCallback(() => {
    go();
    showAlert(t('Workspace unavailable'), t('You can no longer open the workspace you selected. You’re back in your default workspace.'));
  }, [go]);
  // Not chosen, only shown: the same visit goes on, and the next one starts there.
  const shown = useCallback((id: string) => {
    void workspaces.settle(auth.environment, auth.userId, id);
    setPlace(({ visit }) => ({ id, visit }));
  }, [auth.environment, auth.userId]);
  const [guide, setGuide] = useState(before?.guide);
  useEffect(() => { if (guide) glance.keep({ owner, id: place.id, guide }); }, [owner, place, guide]);
  useEffect(() => {
    if (before) return;
    let current = true;
    const timeout = setTimeout(() => {
      current = false;
      setGuide(transientGuide());
    }, 1600);
    void Promise.all([loadGuide(auth.environment, auth.userId), workspaces.load(auth.environment, auth.userId)]).then(([result, id]) => {
      clearTimeout(timeout);
      if (!current) return;
      if (id) setPlace({ id, visit: 0 });
      const saved = afterAuthentication(result, newAccount);
      // Another workspace mounts with the progress made in this one.
      const kept: Guide = { ...saved, save(progress) { kept.progress = progress; return saved.save(progress); } };
      setGuide(kept);
    });
    return () => {
      current = false;
      clearTimeout(timeout);
    };
  }, [auth.environment, auth.userId, newAccount]);
  useEffect(() => {
    if (guide && localAttention(__DEV__, auth.environment)) onReady();
  }, [auth.environment, guide, onReady]);
  if (!guide) return null;
  if (__DEV__ && localAttention(__DEV__, auth.environment)) {
    const { AttentionNavigation } = require('./src/attention/Navigation') as typeof import('./src/attention/Navigation');
    return <AttentionNavigation auth={auth} guide={guide} />;
  }
  const returning = place.visit > 0;
  return <WorkspaceHome {...props} key={place.visit} workspace={place.id} returning={returning} lost={lost} shown={shown} taps={taps}
    chooseWorkspace={go} joined={newAccount && !returning} guide={returning ? { ...guide, firstVisit: false } : guide} />;
}

function useSystemMotionPreference() {
  const [reducedMotion, setReducedMotion] = useState(true);
  useEffect(() => {
    let initial = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      initial = false;
      setReducedMotion(reduced);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (initial) setReducedMotion(reduced);
    }, () => {});
    return () => { initial = false; subscription.remove(); };
  }, []);
  return reducedMotion;
}

function AppContent({ preview, exit, mode, changeMode }: {
  preview: Preview | null; exit: () => void; mode: typeof defaultMode; changeMode?: () => void;
}) {
  const auth = useAuth(mode);
  const hadAccount = useRef(false);
  useEffect(() => { if (auth.freshSignIn) rating.hold(); }, [auth.freshSignIn]);
  useEffect(() => {
    if (auth.status === 'signedIn') hadAccount.current = true;
    if (auth.status === 'signingOut' || (auth.status === 'signedOut' && hadAccount.current)) {
      hadAccount.current = false;
      clearJourney();
    }
  }, [auth.status]);
  useEffect(() => {
    if (auth.status === 'signingOut' || auth.status === 'signedOut') { void hints.clear(); typed.clear(); places.clear(); }
  }, [auth.status]);
  const consent = useConsentLink(auth, !!preview);
  const switching = useRef(false);
  const switchAccount = !changeMode ? undefined : async () => {
    if (switching.current || (auth.status !== 'signedIn' && auth.status !== 'signedOut')) return;
    switching.current = true;
    try {
      if (!auth.signedOut()) await auth.signOut();
      // Never leave an account mounted in memory if secure removal failed.
      if (auth.signedOut()) changeMode();
    } finally { switching.current = false; }
  };
  const play = useSuccessSounds();
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (auth.status === 'signedIn' || auth.status === 'locked' || auth.status === 'signingOut') {
      if (!auth.automatic) void entryStore.remember(auth.environment);
    }
  }, [auth.environment, auth.status, auth.automatic]);
  const screen = destination(auth.status, Boolean(preview), __DEV__);
  useEffect(() => {
    if (!preview) return;
    if (screen !== 'preview') {
      // Drop the request rather than deferring it until login completes.
      exit();
      return;
    }
    if (auth.freshSignIn) auth.consumeFreshSignIn();
    // A guest must not exit into a previously unlocked protected account.
    auth.lockForPreview();
  }, [preview, screen, exit, auth.status, auth.freshSignIn, auth.lockEnabled, auth.consumeFreshSignIn, auth.lockForPreview]);
  useEffect(() => {
    // AuthNotice announces sign-in errors only on the focused screen.
    if (!preview && auth.status === 'signedIn' && auth.error && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(auth.error);
    }
  }, [auth.status, auth.error, preview]);

  if (screen === 'preview' && preview) return <PreviewHome key={preview.sequence} preview={preview} exit={exit} />;
  return <Gate {...{ auth, mode, changeMode, consent, switchAccount, play, reducedMotion }} preview={!!preview} />;
}

type GateProps = {
  auth: Auth; preview: boolean; mode: typeof defaultMode; changeMode?: () => void; consent?: ConsentLink;
  switchAccount?: () => void; play: () => () => void; reducedMotion: boolean;
};

// What an account may see now: its screens, sign-in, or the lock.
function Gate({ auth, preview, mode, changeMode, consent, switchAccount, play, reducedMotion }: GateProps) {
  const air = useAttention();
  const screen = destination(auth.status, false, __DEV__);
  const signIn = screen === 'signIn';
  const providerOpen = auth.submittingMethod != null && auth.submittingMethod !== 'password' &&
    auth.submittingMethod !== 'development';
  // A single non-sensitive cover stays up through secure storage, Face ID,
  // guide selection and the first real render. It never contains stale data.
  const home = screen === 'home';
  const target = home ? auth.environment + ':' + auth.userId : signIn ? 'entry' : null;
  const [ready, setReady] = useState<string | null>(null);
  if (ready !== null && ready !== target) setReady(null);
  const onReady = useCallback(() => setReady(target), [target]);
  const [leaving, setLeaving] = useState(false);
  if (auth.status === 'signingOut' && !leaving) setLeaving(true);
  if (leaving && !signIn && auth.status !== 'signingOut') setLeaving(false);
  const covered = auth.status === 'restoring' || auth.status === 'signingOut' ||
    (!!target && target !== ready);
  // The unlock was needed after all: what was on screen is read again after it.
  useEffect(() => { if (!home && !auth.away) glance.drop(); }, [home, auth.away]);
  // What one account's screens asked goes with them.
  useEffect(() => alerts.clear, [target]);
  const wind = useBreeze(!preview && !auth.away && (covered || !home) && !providerOpen, reducedMotion);
  return (
    <Breeze.Provider value={wind}>
      <View style={{ flex: 1 }} pointerEvents={covered ? 'none' : 'auto'}
        accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
        {home ? <SignedIn ready={!covered} consent={consent} key={target} auth={auth} switchAccount={switchAccount} onReady={onReady} />
          : signIn ? <FirstRun onReady={onReady} auth={auth}
            realEntry={leaving || auth.automatic || changeMode ? 'existing' : undefined}
            backToTest={mode === 'regular' ? switchAccount : undefined} />
          // Out of the app, nobody knows yet whether an unlock is needed. This page says nothing.
          : auth.away ? <View testID="away" style={{ flex: 1, backgroundColor: air.page }} onTouchStart={auth.returned}><NoAlerts /></View>
            : !covered ? <><NoAlerts /><Session auth={auth} /></> : <NoAlerts />}
      </View>
      {covered && home && auth.resumed ? <View style={[StyleSheet.absoluteFill, { zIndex: 2, backgroundColor: air.page }]} /> : covered && <Launch leaving={leaving} flight={home && auth.freshSignIn} />}
      {home && !covered && <Arrival auth={auth} play={play} reducedMotion={reducedMotion} />}
    </Breeze.Provider>
  );
}

export default function App() {
  const behind = useCovered();
  const departure = useRef<SkyLayout | null>(null);
  const reducedMotion = useSystemMotionPreference();
  // Even a cold guest preview can display a file selected on this device.
  useEffect(() => {
    if (Platform.OS === 'ios') void Capture.enableAppSwitcherProtectionAsync(1);
    else if (Platform.OS === 'android' && Number(Platform.Version) < 33) void Capture.preventScreenCaptureAsync('app');
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <ReducedMotion.Provider value={reducedMotion}>
        <DepartingSky.Provider value={departure}>
          <View style={{ flex: 1 }} importantForAccessibility={behind ? 'no-hide-descendants' : 'auto'}><EntryPoint /></View>
          <AlertHost />
        </DepartingSky.Provider>
      </ReducedMotion.Provider>
    </SafeAreaProvider>
  );
}
