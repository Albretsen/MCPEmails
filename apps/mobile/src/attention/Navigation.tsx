import { t } from '../i18n/index.ts';
import { DarkTheme, DefaultTheme, NavigationContainer, useIsFocused } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type Dispatch } from 'react';
import { AppState, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { showAlert } from '../ui/alert';
import { Notification } from '../approval/Notification';
import { Review } from '../approval/Review';
import { draftFor, senders, validateDraft, type Draft } from '../approval/fixture';
import { publishPreviewDecision, subscribeToPreviewRequests } from '../approval/transport';
import type { useAuth } from '../auth/useAuth';
import type { Summary } from './account';
import type { Guide } from '../onboarding/progress';
import { Setup } from '../onboarding/Setup';
import { Preferences, useSampleSettings } from '../settings/Preferences';
import { pageTitle, type PreferencePage } from '../settings/presentation';
import { inboxStatus, initialSetup, reduceSetup, setupPages, type SetupState } from '../onboarding/model';
import { Action } from '../ui/Air';
import { Home, AccountHome } from './Home';
import {
  currentItem, reduceAttention, sample, type AttentionAction, type AttentionItem, type AttentionState, type Scenario,
} from './model';
import { Detail, Recent, Scenarios, Settings } from './Secondary';
import { UndoCard } from './DecisionToast';
import { useAttention } from './theme';
import { haptic } from '../ui/haptics';
import { undo } from '../ui/undo.ts';
import { AskCard, AskSheet, askSheetOptions, useAskFirst, type AskStore } from '../settings/AskFirst';
import { askSample, type AskSample } from '../settings/askSample';

type Routes = {
  Home: undefined;
  Detail: { item: AttentionItem };
  Recent: undefined;
  Settings: PreferencePage | undefined;
  Scenarios: undefined;
  Ask: undefined;
  Setup: SetupState;
};
const Stack = createNativeStackNavigator<Routes>();

function setupStack(progress: SetupState) {
  const steps = setupPages(progress);
  return {
    index: steps.length,
    routes: [{ name: 'Home' as const }, ...steps.map(params => ({ name: 'Setup' as const, params }))],
  };
}

type Props =
  | { auth: null; startMailbox: true; onTestComplete?: () => void; guide?: never; scenario?: never; exitPreview: () => void }
  | { auth: null; startMailbox?: false; onTestComplete?: never; guide?: never; scenario: Scenario; exitPreview: () => void }
  | { auth: ReturnType<typeof useAuth>; guide: Guide; startMailbox?: never; onTestComplete?: never; scenario?: never; exitPreview?: never };

type Decide = (item: AttentionItem, decision: 'approved' | 'rejected', draft?: Draft) => boolean;

// Answers after a moment, like the account does. `ask-fail` never confirms.
function useAskStore(sample: AskSample | undefined, generation: number): AskStore | undefined {
  const [data, setData] = useState(() => sample && askSample(sample));
  const [pendingRule, setPending] = useState<AskStore['pendingRule']>();
  useEffect(() => { setPending(undefined); setData(sample && askSample(sample)); }, [sample, generation]);
  return data && { data, preview: true, stale: false, saving: !!pendingRule, pendingRule, async save(id, update) {
    if (!('policy' in update) || typeof id !== 'string') return false;
    const { policy } = update;
    setPending({ id, policy, inFlight: policy });
    await new Promise(done => setTimeout(done, 900));
    setPending(undefined);
    if (sample === 'ask-fail') return false;
    setData(now => now && { ...now, mailboxes: now.mailboxes.map(box => box.id === id ? { ...box, policy } : box) });
    return true;
  } };
}

function SampleAsk({ store, open }: { store: AskStore; open: () => void }) {
  const ask = useAskFirst({ store, environment: 'preview', ready: true });
  return ask.card ? <AskCard store={store} card={ask.card} hide={ask.hide} keep={ask.keep} open={open} /> : null;
}

function Inbox({ state, navigation, dispatch, decide, simulation, ask }: {
  ask?: AskStore;
  state: AttentionState;
  navigation: NativeStackNavigationProp<Routes, 'Home'>;
  dispatch: Dispatch<AttentionAction>;
  decide: Decide;
  simulation: boolean;
}) {
  const focused = useIsFocused();
  const notice = state.items.find(row => row.revision === state.notification);
  function openItem(item: AttentionItem) {
    if (!navigation.isFocused()) return;
    dispatch({ type: 'dismiss', revision: item.revision });
    navigation.navigate('Detail', { item });
  }
  return (
    <>
      <Home state={state} openItem={openItem} decide={async (item, decision) => decide(item, decision)}
        openRecent={() => navigation.navigate('Recent')}
        openSettings={() => navigation.navigate('Settings')}
        openScenarios={() => navigation.navigate('Scenarios')}
        refresh={() => dispatch({ type: 'refresh' })}
        retry={() => dispatch({ type: 'retry' })}
        card={ask && <SampleAsk key={state.generation} store={ask} open={() => navigation.navigate('Ask')} />} />
      {focused && notice && (
        <Notification key={notice.revision} item={notice} simulation={simulation}
          onDismiss={() => dispatch({ type: 'dismiss', revision: notice.revision })}
          onReview={() => openItem(notice)}
          onDecision={async decision => navigation.isFocused() && decide(notice, decision)} />
      )}
      <UndoCard />
    </>
  );
}

function Handled({ close }: { close: () => void }) {
  const air = useAttention();
  return (
    <View style={{ flex: 1, paddingHorizontal: 24, justifyContent: 'center', gap: 12 }}>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite"
        style={{ color: air.ink, textAlign: 'center', fontSize: 22, fontWeight: '600' }}>{t('This request was already handled')}</Text>
      <Action label={t('Back to Attention')} testID="close-handled" secondary onPress={close} />
    </View>
  );
}

export function AttentionNavigation({ auth, scenario, exitPreview, guide, startMailbox, onTestComplete }: Props) {
  const air = useAttention();
  const base = air.dark ? DarkTheme : DefaultTheme;
  if (!auth && !startMailbox && __DEV__) return <FixtureNavigation scenario={scenario} exitPreview={exitPreview} />;
  return <AccountNavigation {...{ auth, guide, exitPreview, air, base, onTestComplete }} />;
}

function FixtureNavigation({ scenario, exitPreview }: { scenario: Scenario; exitPreview: () => void }) {
  const air = useAttention();
  const base = air.dark ? DarkTheme : DefaultTheme;
  const [state, dispatch] = useReducer(reduceAttention, scenario ?? 'populated', value => sample(value));
  const sampleStore = useSampleSettings();
  const waiting = state.items.filter(item => item.kind === 'disconnected').flatMap(item =>
    sampleStore.data.mailboxes.filter(box => box.email === item.mailbox));
  // Settings says about an inbox what Attention lists.
  const settings = { ...sampleStore, data: { ...sampleStore.data,
    mailboxes: sampleStore.data.mailboxes.map(box => ({ ...box, status: waiting.includes(box) ? 'disconnected' : 'active' })),
    attention: waiting.map(({ id }) => ({ id, mailboxId: id, kind: 'disconnected' as const, createdAt: '', revision: 0,
      subject: 'Mailbox disconnected', recipients: [] })),
  } };
  const { generation, walkthrough, desktop } = state;
  const ask = useAskStore(state.ask, generation);
  const window = useWindowDimensions();
  const simulation = true;
  const latest = useRef(state);
  const card = useRef(0);
  useLayoutEffect(() => { latest.current = state; }, [state]);
  // It belongs to the examples, so it leaves with them.
  useEffect(() => () => { undo.dismiss(card.current); }, []);
  useEffect(() => {
    if (!state.refreshing && state.scenario !== 'loading') return;
    const timer = setTimeout(() => dispatch({ type: 'ready' }), state.refreshing ? 650 : 2100);
    return () => clearTimeout(timer);
  }, [state.refreshing, state.scenario, generation]);
  useEffect(() => {
    if (!walkthrough) return;
    const timer = setTimeout(() => dispatch({ type: 'incoming', generation }), 3500);
    return () => clearTimeout(timer);
  }, [walkthrough, generation]);
  useEffect(() => {
    if (!simulation || !desktop) return;
    return subscribeToPreviewRequests(
      eventId => dispatch({ type: 'incoming', eventId, generation }),
      (eventId, decision) => dispatch({ type: 'peer', eventId, decision, generation }),
    );
  }, [simulation, desktop, generation]);
  const { receipt } = state;
  useEffect(() => { if (receipt) card.current = undo.tell(receipt); }, [receipt]);

  // As with a real request: it leaves at once and can be taken back, and the sample computer is told after that.
  // Only opaque fixture IDs and outcomes leave here.
  const decide: Decide = (target, choice, edited) => {
    const before = latest.current, item = currentItem(before, target);
    if (item?.kind !== 'approval') return false;
    const draft = choice === 'approved' ? edited ?? draftFor(item) : undefined;
    if (draft) {
      const issue = senders.includes(draft.mailbox) ? validateDraft(draft) : t('Choose an available sender.');
      if (issue) {
        showAlert(t('Check the sample draft'), issue);
        return false;
      }
    }
    const decision = draft?.scheduled ? 'scheduled' : choice;
    const done: AttentionAction = { type: 'decide', target: item, decision, edited: draft };
    latest.current = reduceAttention(before, done);
    dispatch(done);
    const back = () => dispatch({ type: 'undo', item, before });
    card.current = undo.offer({
      title: draft?.title ?? item.title, message: choice === 'approved' ? t('Approved') : t('Rejected'), undo: back,
      async commit() {
        if (!item.eventId || await publishPreviewDecision(item.eventId, decision).catch(() => false)) {
          if (choice === 'approved') haptic.success();
          return { message: t('Preview only · No email will be sent') };
        }
        back();
        haptic.error();
        return { failed: true, message: t('Decision not confirmed') + '\n' + t('Check the connection to the sample computer and try again.') };
      },
    });
    return true;
  };

  return (
    <NavigationContainer theme={{
      ...base, colors: { ...base.colors, background: air.page, primary: air.blue,
        text: air.ink, card: air.page, border: air.line },
    }}>
      <Stack.Navigator screenOptions={{
        headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false,
        headerTintColor: air.blue, headerTitleStyle: { color: air.ink },
      }}>
        <Stack.Screen name="Home" options={{ headerShown: false }}>
          {({ navigation }) => <Inbox {...{ navigation, state, dispatch, decide, simulation, ask }} />}
        </Stack.Screen>
        <Stack.Screen name="Detail" options={({ route }) => ({
          title: route.params.item.kind === 'approval' ? t('Review draft')
            : route.params.item.kind === 'failed' ? t('Failed send') : t('Mailbox connection'),
        })}>
          {({ navigation, route }) => {
            const item = currentItem(state, route.params.item);
            if (!item) return <Handled close={navigation.goBack} />;
            if (item.kind === 'approval') return (
              <Review item={item} onDecision={async (decision, draft) => {
                if (!navigation.isFocused() || !decide(item, decision, draft)) return false;
                navigation.goBack();
                return true;
              }} />
            );
            return <Detail item={item} resolve={() => {
              if (!navigation.isFocused()) return;
              dispatch({ type: 'resolve', target: item });
              navigation.goBack();
            }} />;
          }}
        </Stack.Screen>
        <Stack.Screen name="Recent" options={{ title: t('Recent activity') }}>
          {() => <><Recent recent={state.recent} /><UndoCard /></>}
        </Stack.Screen>
        <Stack.Screen name="Settings" options={({ route }) => ({ title: pageTitle(route.params?.name) })}>
          {({ navigation, route }) => (
            <Preferences page={route.params} store={ask ?? settings} open={page => navigation.push('Settings', page)}
              reconnect={id => {
                const box = settings.data.mailboxes.find(row => row.id === id);
                const item = state.items.find(row => row.kind === 'disconnected' && row.mailbox === box?.email);
                if (item && navigation.isFocused()) navigation.push('Detail', { item });
              }}
              onExit={exitPreview} scenarios={() => navigation.navigate('Scenarios')} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Ask" options={askSheetOptions(window)}>
          {({ navigation }) => ask && <AskSheet store={ask} close={navigation.goBack} />}
        </Stack.Screen>
        <Stack.Screen name="Scenarios" options={{
          title: t('Preview'), presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
          sheetGrabberVisible: true, sheetAllowedDetents: [.8, 1],
        }}>
          {({ navigation }) => (
            <Scenarios scenario={state.walkthrough ? 'walkthrough' : state.ask ?? state.scenario} close={() => navigation.goBack()}
              select={next => {
                dispatch({ type: 'select', scenario: next });
                navigation.popToTop();
              }}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}

// This stack has no routes to fictional items, preview activity, or timed
// notifications. Even a restored app or an unavailable server stays here.
function AccountNavigation({ auth, guide, exitPreview, air, base, onTestComplete }: {
  auth: ReturnType<typeof useAuth> | null;
  guide?: Guide;
  onTestComplete?: () => void;
  exitPreview?: () => void;
  air: ReturnType<typeof useAttention>;
  base: typeof DefaultTheme;
}) {
  const [setup, setSetup] = useState(() => guide?.progress.setup ?? initialSetup());
  const [completed, setCompleted] = useState(guide?.progress.completed ?? false);
  useEffect(() => {
    if (!guide) return;
    if (!guide.firstVisit && setup === guide.progress.setup && completed === guide.progress.completed) return;
    void guide.save({ setup, completed });
  }, [setup, completed, guide]);
  const completeTest = __DEV__ && !auth ? onTestComplete : undefined;
  function leaveSetup(navigation: NativeStackNavigationProp<Routes, 'Setup'>, finish: boolean) {
    if (!navigation.isFocused()) return;
    if (completeTest) return completeTest();
    if (finish) {
      if (guide) setCompleted(true);
      else setSetup(initialSetup());
    }
    navigation.popToTop();
  }

  const [snapshot, setSnapshot] = useState<Summary | 'loading' | 'error' | 'unknown'>('unknown');
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt(n => n + 1);
  const read = auth?.attention;
  useEffect(() => {
    if (!read) return;
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(() => {
      controller.abort();
      if (active) setSnapshot('error');
    }, 10000);
    setSnapshot('loading');
    void read(controller.signal).then(result => {
      if (active && !controller.signal.aborted) setSnapshot(result ?? 'unknown');
    }, () => {
      if (active) setSnapshot('error');
    }).finally(() => clearTimeout(timer));
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') setAttempt(n => n + 1);
      else if (state === 'background') {
        controller.abort();
        clearTimeout(timer);
        setSnapshot('unknown');
      }
    });
    return () => { active = false; clearTimeout(timer); controller.abort(); sub.remove(); };
  }, [attempt, read]);

  function openSetup(navigation: NativeStackNavigationProp<Routes>, mailbox = false) {
    if (!navigation.isFocused()) return;
    const progress = mailbox || completed ? initialSetup(!!auth) : setup;
    setSetup(progress);
    setCompleted(false);
    navigation.reset(setupStack(progress));
  }

  return (
    <NavigationContainer initialState={!auth || guide?.firstVisit ? setupStack(setup) : undefined} theme={{
      ...base, colors: { ...base.colors, background: air.page, primary: air.blue, text: air.ink, card: air.page, border: air.line },
    }}>
      <Stack.Navigator screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false,
        headerTintColor: air.blue, headerTitleStyle: { color: air.ink } }}>
        <Stack.Screen name="Home" options={{ headerShown: false }} listeners={completeTest ? { focus: completeTest } : undefined}>
          {({ navigation }) => <AccountHome auth={auth} snapshot={snapshot} retry={refresh}
            openMailbox={() => openSetup(navigation, true)}
            resumeSetup={!completed && setup.step !== 'mailbox' ? () => openSetup(navigation) : undefined}
            openSettings={() => navigation.navigate('Settings')} exitPreview={exitPreview} />}
        </Stack.Screen>
        <Stack.Screen name="Settings" options={{ title: t('Settings') }}>
          {({ navigation }) => (
            <Settings auth={auth} setup={guide ? {
              label: completed ? t('Revisit setup') : setup.step === 'mailbox' ? t('Set up your account') : t('Resume setup'),
              open: () => openSetup(navigation),
            } : undefined} exitPreview={exitPreview ?? navigation.goBack} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Setup"
          listeners={({ route }) => ({
            focus: () => setSetup(route.params),
          })}
          options={({ navigation, route }) => ({
            title: '', headerStyle: { backgroundColor: air.page },
            headerBackVisible: route.params.step !== 'mailbox',
            headerRight: () => route.params.step === 'approvals' ? null : (
              <Pressable testID="setup-skip" accessibilityRole="button"
                style={{ minHeight: Platform.OS === 'ios' ? 44 : 48, paddingHorizontal: Platform.OS === 'ios' ? 12 : 8, justifyContent: 'center' }}
                onPress={() => leaveSetup(navigation, false)}>
                <Text style={{ color: air.blue, fontSize: 17 }}>{guide ? t('Finish later') : t('Exit setup')}</Text>
              </Pressable>
            ),
          })}>
          {({ navigation, route }) => (
            <Setup auth={auth} testMode={!!completeTest} state={route.params}
              send={event => {
                if (!navigation.isFocused()) return;
                const next = reduceSetup(route.params, event);
                if (next !== route.params) navigation.push('Setup', next);
              }}
              finish={() => leaveSetup(navigation, true)}
              status={inboxStatus(snapshot)} retry={refresh}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
