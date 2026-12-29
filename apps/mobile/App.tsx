import { clearJourney } from './src/journey/events';
import { rating } from './src/rating/rating';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SystemUI from 'expo-system-ui';
import * as Capture from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, ActivityIndicator, AppState, Linking, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { alerts, showAlert } from './src/ui/alert';
import { AlertHost, NoAlerts } from './src/ui/AlertHost';
import { useCovered } from './src/ui/covered';
import Animated, { useAnimatedReaction, useAnimatedStyle, useReducedMotion as useMotionAtStart, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { createGuideStore, transientGuide, type Guide } from './src/onboarding/progress';
import { destination, type HeldSample, type Scenario } from './src/attention/model';
import { afterAuthentication, localAttention, previewTarget, type DraftScenario, type PreviewTarget } from './src/onboarding/entry';
import { entryStore, FirstRun } from './src/onboarding/FirstRun';
import { ArrivalCheck, useArrival } from './src/ui/Arrival';
import { arrival, fadeOut, skyPointerEvents } from './src/ui/arrivalTiming';
import { useAttention } from './src/attention/theme';
import { CloudSky, DepartingSky, type SkyLayout } from './src/ui/CloudSky';
import { PaperFlight } from './src/ui/FlightArt';
import { skyLayout } from './src/ui/skyLayout.ts';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SuccessSound, useSuccessSounds } from './src/audio/useSuccessSounds';
import { Account } from './src/auth/Account';
import { heldTaps, workspaceVisit } from './src/settings/workspace';
import { t } from './src/i18n';
import { useWebSetup } from './src/onboarding/useWebSetup';
import type { WebSetup } from './src/onboarding/webSetup';
import { useConsentLink, type ConsentLink } from './src/onboarding/useConsentLink';
import { decisionForeground } from './src/approval/foreground';
import { forgetChoices } from './src/approval/contacts';
import { forgetFiles } from './src/approval/photos';
import { glance, placeKey } from './src/navigation/place';
import { clearLaunch } from './src/launch/useLaunch';
import { createSession } from './src/auth/session';
import { connectedAssistant, connectionLabel } from './src/onboarding/assistantStatus';
import { assistantHints, createAssistantCache } from './src/onboarding/assistantCache';
import { AssistantCache } from './src/onboarding/useAssistantStatus';
import { createSettingsClient, within } from './src/settings/client';
import { Dashboard } from './src/settings/Dashboard';
import { forgetDone } from './src/settings/decisions';
import { settle } from './src/settings/signingOut';
import { workspaces } from './src/storage/kept';
import { leave, open, prepare, received } from './src/storage/start';
import { automaticOnLaunch, developmentAvailable, useAuth } from './src/auth/useAuth';
import { Breeze, useBreeze } from './src/ui/Breeze';
import { ReducedMotion, useReducedMotion } from './src/ui/Motion';
import { developmentEntry } from './src/ui/registration';
import { undo } from './src/ui/undo';
import { AccountProgress, Opening, OpeningBackdrop, OpeningClock } from './src/ui/Opening';
import { Session } from './src/ui/Session';
import { SwipeRoot } from './src/ui/SwipeRoot';

type Auth = ReturnType<typeof useAuth>;

// Mount the destination immediately. The opaque sky consumes a touch to
// dismiss it, so the same tap cannot trigger an unseen action underneath.
function Arrival({ auth, play, reducedMotion }: {
  auth: Auth; play: () => () => void; reducedMotion: boolean;
}) {
  const air = useAttention();
  const departure = useContext(DepartingSky);
  const [source] = useState(() => departure?.current);
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const [dismissed, setDismissed] = useState(false);
  const clock = useArrival(auth, reducedMotion, play, dismissed);
  const offset = useSharedValue(0);
  const [finished, setFinished] = useState(false);
  const fade = useAnimatedStyle(() => ({
    opacity: fadeOut(clock.value, arrival.reveal, arrival.end),
    pointerEvents: skyPointerEvents(clock.value),
  }));
  const check = useAnimatedStyle(() => ({
    opacity: fadeOut(clock.value, 950, arrival.clearCheck),
  }));
  useAnimatedReaction(
    () => clock.value >= arrival.end,
    done => { if (done) scheduleOnRN(setFinished, true); },
  );
  if (dismissed || finished || reducedMotion) return null;
  const artHeight = source?.height ?? skyLayout({ width, height, ...inset }, [.31, .36]).art;
  const provider = source?.provider;
  return (
    <Animated.View
      onTouchStart={auth.exchanging ? undefined : () => setDismissed(true)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, {
        backgroundColor: air.page, justifyContent: 'center', overflow: 'hidden', zIndex: 2,
      }, fade]}
    >
      <OpeningBackdrop />
      {provider ? <View pointerEvents="none" style={{ position: 'absolute', top: provider.y, left: provider.x }}>
        <PaperFlight width={provider.width} registration={provider.registration} clock={clock} distance={width} />
      </View> : <CloudSky width={width} height={artHeight} clock={clock}
        dark={air.dark} offset={offset} insetFlight={source?.inset} />}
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
  const wind = useBreeze(welcome, useReducedMotion());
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
  return <Breeze.Provider value={wind}>
    {sample ? <AttentionNavigation startMailbox auth={null} exitPreview={exit} />
      : <FirstRun auth={null} onExit={exit} onSample={() => setSample(true)}
        onTestSignIn={defaultMode === 'regular' ? undefined : exit} />}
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
    const request = ((path, options) => session.account(() => server.request(path, options), options?.decidedBy)) as typeof server.request;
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
  const play = useSuccessSounds();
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
  if (!entry) return <Opening shown />;
  return <SuccessSound.Provider value={play}>
    {!entry.startedAuth && entry.preview
      ? <PreviewHome key={entry.preview.sequence} preview={entry.preview} exit={exit} />
      : <AppContent key={mode} mode={mode} preview={entry.preview} exit={exit}
        changeMode={defaultMode === 'regular' ? undefined :
          () => setMode(mode === 'regular' ? defaultMode : 'regular')} />}
  </SuccessSound.Provider>;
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

function AssistantNotice({ cache }: { cache: ReturnType<typeof createAssistantCache> }) {
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    let said: { card: number; label: string } | undefined;
    const drop = () => { if (said) undo.dismiss(said.card); said = undefined; };
    function present() {
      const snapshot = cache.snapshot();
      const live = connectedAssistant(snapshot.status);
      // Drop even a visible label when the workspace or active proof clears.
      if (!snapshot.workspaceId || !live || !snapshot.milestone?.completed) {
        clearTimeout(timer);
        drop();
        return;
      }
      if (said?.label !== connectionLabel(live)) drop();
      // The native sheet begins dismissing before its promise resolves.
      // Wait until it clears and verify the app is actually foregrounded.
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!await decisionForeground(() => current).catch(() => false) || !current) return;
        const name = cache.takeSuccess();
        if (name) said = { label: connectionLabel(name), card: undo.tell({ message: connectionLabel(name) }) };
      }, 450);
    }
    const unsubscribe = cache.subscribe(present);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') present();
      if (state === 'background') { clearTimeout(timer); drop(); }
    });
    present();
    return () => { current = false; clearTimeout(timer); drop(); unsubscribe(); subscription.remove(); };
  }, [cache]);
  return null;
}

type Home = { webSetup?: WebSetup; auth: Auth; ready: boolean; consent?: ConsentLink; switchAccount?: () => void; onReady: () => void };

// One visit to one workspace. Choosing another mounts a new one, which drops
// every list, selection, count and unfinished read of the old one.
function WorkspaceHome({ auth: account, owner, switchAccount, onReady, consent, ready, workspace, returning, lost, shown, joined, ...home }: Home & {
  owner: string; workspace?: string; returning: boolean; lost: (id: string) => void; shown: (id: string) => void; joined: boolean; guide: Guide;
  chooseWorkspace: (id: string) => void; readWorkspace: (id: string) => Promise<boolean>; taps: ReturnType<typeof heldTaps>;
}) {
  const air = useAttention();
  const [visit] = useState(() => workspaceVisit(account.request, workspace, lost, shown, data => received(account.kept, owner, data)));
  useEffect(() => { visit.open(); return visit.close; }, [visit]);
  // First what the phone has of it, so it opens with something in it, also when the server doesn't answer.
  const [shelf] = useState(() => workspace ? account.kept.shelf(owner, workspace) : undefined);
  const [read, setRead] = useState(!shelf || shelf.loaded());
  useEffect(() => { if (!read) void shelf?.ready.then(() => setRead(true)); }, [shelf, read]);
  const auth = { ...account, request: visit.request };
  const [assistant] = useState(() => (auth.environment === 'staging' || auth.environment === 'production') && !auth.automatic && auth.userId
    ? createAssistantCache({ userId: auth.userId, environment: auth.environment, request: auth.request }, hints,
      id => account.kept.shelf(owner, id)) : null);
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
  const loading = returning && <View style={{ flex: 1, justifyContent: 'center', backgroundColor: air.page }}>
    <OpeningBackdrop />
    <ActivityIndicator size="large" color={air.blue} accessibilityLabel={t('Opening workspace…')} />
  </View>;
  return <Account.Provider value={{ request: auth.request, signOut: auth.signOut, locks: auth.lockEnabled }}>
    <AssistantCache.Provider value={assistant}>
      {!read ? loading : <Dashboard {...home} {...{ workspace, joined, consent, onReady, auth, switchAccount, loading }} />}
      {ready && assistant && <AssistantNotice cache={assistant} />}
    </AssistantCache.Provider>
  </Account.Provider>;
}

// Select the first route while the sign-in animation is already running.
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
    auth.kept.shelf(owner, '').set(placeKey, undefined);
    glance.drop();
    void workspaces.save(auth.environment, auth.userId, id);
    setPlace(({ visit }) => ({ id, visit: visit + 1 }));
  }, [auth.environment, auth.userId, auth.kept, owner]);
  const read = async (id: string) => !!auth.userId && prepare(auth.kept.shelf(owner, id), auth.userId, id, () => within(12_000, signal =>
    createSettingsClient((path, options) => auth.request(path, { ...options, workspaceId: id })).load(signal)));
  const lost = useCallback((id: string) => {
    void auth.kept.drop(owner, id);
    go();
    showAlert(t('Workspace unavailable'), t('You can no longer open the workspace you were in. You’re back in your default workspace.'));
  }, [go, auth.kept, owner]);
  // Not chosen, only shown: the same visit goes on, and the next one starts there.
  const shown = useCallback((id: string) => {
    void workspaces.settle(auth.environment, auth.userId, id);
    setPlace(({ visit }) => ({ id, visit }));
  }, [auth.environment, auth.userId]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') leave(auth.kept.shelf(owner, '')); });
    return () => listener.remove();
  }, [auth.kept, owner]);
  const [guide, setGuide] = useState(before?.guide);
  useEffect(() => { if (guide) glance.keep({ owner, id: place.id, guide }); }, [owner, place, guide]);
  useEffect(() => {
    if (before) return;
    let current = true;
    const timeout = setTimeout(() => {
      current = false;
      setGuide(transientGuide());
    }, 1600);
    const chosen = workspaces.load(auth.environment, auth.userId).then(async id => {
      if (id && auth.userId) await open(auth.kept, owner, auth.userId, id);
      return id;
    });
    void Promise.all([loadGuide(auth.environment, auth.userId), chosen]).then(([result, id]) => {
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
  }, [auth.environment, auth.userId, auth.kept, owner, newAccount]);
  useEffect(() => {
    if (guide && localAttention(__DEV__, auth.environment)) onReady();
  }, [auth.environment, guide, onReady]);
  if (!guide) return null;
  if (__DEV__ && localAttention(__DEV__, auth.environment)) {
    const { AttentionNavigation } = require('./src/attention/Navigation') as typeof import('./src/attention/Navigation');
    return <AttentionNavigation auth={auth} guide={guide} />;
  }
  const returning = place.visit > 0;
  return <WorkspaceHome {...props} key={place.visit} owner={owner} workspace={place.id} returning={returning} lost={lost} shown={shown} taps={taps}
    chooseWorkspace={go} readWorkspace={read} joined={newAccount && !returning} guide={returning ? { ...guide, firstVisit: false } : guide} />;
}

function useSystemMotionPreference() {
  // Known at once, so the first frame of the opening screen is already right.
  const atStart = useMotionAtStart();
  const [reducedMotion, setReducedMotion] = useState(atStart);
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
    if (auth.status === 'signingOut' || auth.status === 'signedOut') { void hints.clear(); void auth.kept.wipe(); forgetFiles(); forgetChoices(); clearLaunch(); }
  }, [auth.status, auth.kept]);
  // Nothing of the account that was left is said or decided any more. What was done just before is told first (settings/signingOut.ts).
  useEffect(() => {
    if (auth.status === 'signedOut') forgetDone();
  }, [auth.status]);
  const consent = useConsentLink(auth, !!preview);
  const webSetup = useWebSetup(auth, !!preview || !!consent);
  const switching = useRef(false);
  const switchAccount = !changeMode ? undefined : async () => {
    if (switching.current || (auth.status !== 'signedIn' && auth.status !== 'signedOut')) return;
    switching.current = true;
    try {
      if (auth.status === 'signedIn' && !await settle(undo)) return;
      if (!auth.signedOut()) await auth.signOut();
      // Never leave an account mounted in memory if secure removal failed.
      if (auth.signedOut()) changeMode();
    } finally { switching.current = false; }
  };
  const play = useContext(SuccessSound)!;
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
    // The sign-in screen announces sign-in errors only on the focused screen.
    if (!preview && auth.status === 'signedIn' && auth.error && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(auth.error);
    }
  }, [auth.status, auth.error, preview]);

  if (screen === 'preview' && preview) return <PreviewHome key={preview.sequence} preview={preview} exit={exit} />;
  return <Gate {...{ auth, mode, changeMode, consent, webSetup, switchAccount, play, reducedMotion }} preview={!!preview} />;
}

type GateProps = {
  webSetup?: WebSetup; auth: Auth; preview: boolean; mode: typeof defaultMode; changeMode?: () => void; consent?: ConsentLink;
  switchAccount?: () => void; play: () => () => void; reducedMotion: boolean;
};

// What an account may see now: its screens, sign-in, or the lock.
function Gate({ auth, preview, mode, changeMode, consent, webSetup, switchAccount, play, reducedMotion }: GateProps) {
  const air = useAttention();
  const screen = destination(auth.status, false, __DEV__);
  const signIn = screen === 'signIn';
  const providerOpen = auth.submittingMethod != null && auth.submittingMethod !== 'password' &&
    auth.submittingMethod !== 'development';
  // A single non-sensitive cover stays up through secure storage, Face ID,
  // reading what the phone has, guide selection and the first real render.
  const home = screen === 'home';
  const target = home ? auth.environment + ':' + auth.userId : signIn ? 'entry' : null;
  const [ready, setReady] = useState<string | null>(null);
  if (ready !== null && ready !== target) setReady(null);
  const onReady = useCallback(() => setReady(target), [target]);
  const [leaving, setLeaving] = useState(false);
  if (auth.status === 'signingOut' && !leaving) setLeaving(true);
  if (leaving && !signIn && auth.status !== 'signingOut') setLeaving(false);
  // Keep the flight mounted when its one-shot success event is consumed.
  // Cancellation and lock immediately discard it, as does changing accounts.
  const [arrivalFor, setArrivalFor] = useState<string | null>(null);
  const arriving = home && (auth.freshSignIn || arrivalFor === target);
  if (arriving && arrivalFor !== target) setArrivalFor(target);
  if (!arriving && arrivalFor !== null) setArrivalFor(null);
  const covered = auth.exchanging || auth.status === 'restoring' || auth.status === 'signingOut' ||
    (!!target && target !== ready);
  // The unlock was needed after all: what was on screen is read again after it.
  useEffect(() => { if (!home && !auth.away) glance.drop(); }, [home, auth.away]);
  // What one account's screens asked goes with them.
  useEffect(() => alerts.clear, [target]);
  // Android opens with a sky behind everything (plugins/withLaunchScreen.js). From here on that is the page's own color.
  useEffect(() => {
    if (Platform.OS === 'android' && !covered) void SystemUI.setBackgroundColorAsync(air.page).catch(() => {});
  }, [covered, air.page]);
  // The flight has its own native clock. Stop advancing the idle breeze as
  // soon as it starts, even if the first dashboard is still loading.
  const wind = useBreeze(!preview && !auth.away && !arriving && (covered || !home) &&
    (!providerOpen || !!auth.exchanging), reducedMotion);
  return (
    <Breeze.Provider value={wind}>
      <View style={{ flex: 1 }} pointerEvents={covered ? 'none' : 'auto'}
        accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
        {home ? <SignedIn ready={!covered} consent={consent} webSetup={webSetup} key={target} auth={auth} switchAccount={switchAccount} onReady={onReady} />
          : signIn ? <FirstRun onReady={onReady} auth={auth}
            continueSetup={!!webSetup} realEntry={leaving || auth.automatic || changeMode ? 'existing' : undefined}
            backToTest={mode === 'regular' ? switchAccount : undefined} />
          // Out of the app, nobody knows yet whether an unlock is needed. This page says nothing.
          : auth.away ? <View testID="away" style={{ flex: 1, backgroundColor: air.page }} onTouchStart={auth.returned}><NoAlerts /></View>
            : !covered ? <><NoAlerts /><Session auth={auth} /></> : <NoAlerts />}
      </View>
      {covered && home && auth.resumed && <View style={[StyleSheet.absoluteFill, { zIndex: 2, backgroundColor: air.page }]}>
        <OpeningBackdrop />
      </View>}
      {auth.exchanging || arriving ? <>
        {covered && <AccountProgress exchanging={!!auth.exchanging} />}
        <Arrival auth={auth} play={play} reducedMotion={reducedMotion} />
      </> : <Opening shown={covered && !(home && auth.resumed)} fly={home} leaving={leaving} />}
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
    <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider>
      <StatusBar style="auto" />
      <SwipeRoot />
      <ReducedMotion.Provider value={reducedMotion}>
        <DepartingSky.Provider value={departure}>
          <View style={{ flex: 1 }} importantForAccessibility={behind ? 'no-hide-descendants' : 'auto'}><OpeningClock><EntryPoint /></OpeningClock></View>
          <AlertHost />
        </DepartingSky.Provider>
      </ReducedMotion.Provider>
    </SafeAreaProvider></GestureHandlerRootView>
  );
}
