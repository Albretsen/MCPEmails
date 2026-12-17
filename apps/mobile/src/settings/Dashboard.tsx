import type { useAuth } from '../auth/useAuth';
import { groupedRules } from './presentation';
import { liveSetup } from '../onboarding/entry';
import { Setup } from '../onboarding/Setup';
import { initialSetup, liveInboxStatus, reduceSetup, setupRoutes, type SetupState } from '../onboarding/model';
import type { Guide } from '../onboarding/progress';
import { ActivityDetail, ActivityList } from '../activity/Activity';
import { activityEntry, type ActivityKey } from './recovery';
import { Reconnect } from './Reconnect';
import { useApprovalPush } from '../notifications/useApprovalPush';
import { SkyScrollView } from '../attention/SkyScrollView';
import { requireOptionalNativeModule } from 'expo';
import { ForegroundBanner } from '../notifications/foregroundBanner';
import { foregroundArrivals, type reviewRef } from '../notifications/foreground';
import { notificationDestination, resolveReview } from '../notifications/review';
import { StackActions, useNavigationContainerRef, DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { AppState, Platform, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Review } from '../approval/Review';
import { DecisionToast } from '../attention/DecisionToast';
import type { Activity, AttentionAction } from '../attention/model';
import { approvalEdit, reviewDraft } from './approval';
import { Action } from '../ui/Air';
import { useReducedMotion } from '../ui/Motion';
import { Touch, space } from '../ui/Touch';
import type { AppData, AttentionItem } from './contract';
import { Preferences } from './Preferences';
import { Finish, Mark, Page, Row, Section } from './Rows';
import type { PreferencePage } from './presentation';
import { useSettings } from './useSettings';

type Routes = { Setup: SetupState; Activity: undefined; History: ActivityKey; Attention: undefined; Settings: PreferencePage | undefined; Request: { fromNotification?: boolean; edited?: boolean; choice?: 'APPROVE' | 'REJECT'; sheet?: boolean; id: string; revision: number; createdAt: string; mailboxId: string } };
const alerts = requireOptionalNativeModule<{
  takeAsync(): Promise<unknown>;
  statusAsync?: () => Promise<string>;
  addListener?: (event: 'reviewReady', handler: () => void) => { remove(): void };
}>('ReviewResponse');
const Stack = createNativeStackNavigator<Routes>();

function ItemIcon({ kind }: Pick<AttentionItem, 'kind'>) {
  return kind === 'approval' ? <Mark name={{ ios: 'paperplane', android: 'send' }} />
    : kind === 'failed' ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="error" />
      : <Mark name={{ ios: 'link', android: 'link_off' }} tone="amber" />;
}

// Same geometry and colors as the live feed. Never mount actions or mailbox
// content from cached data, even while the server validates a restored session.
export function OpeningAttention({ preview }: Pick<ReturnType<typeof useAuth>, 'preview'>) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  return <SkyScrollView testID="opening-attention" contentContainerStyle={{ paddingTop: inset.top + 12 }}>
    <LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]} colors={[air.sky, air.page]} />
    <View style={[s.content, { paddingHorizontal: Math.max(space[20], inset.left, inset.right) }]}>
      <View style={{ gap: 4 }}>
        <Text style={[s.caption, { color: air.body }]}>{preview ? 'Last synced' : 'MCPEmails'}</Text>
        <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>Attention</Text>
      </View>
      {preview && <Section>
        <Row title="For approval" detail={String(preview.approvals)} icon={<ItemIcon kind="approval" />} />
        <Row title="Needs a fix" detail={String(preview.problems)} icon={<ItemIcon kind="failed" />} />
      </Section>}
    </View>
  </SkyScrollView>;
}

function Feed({ data, settings, activity, open, refresh, refreshing, stale, connect }: {
  connect?: () => void;
  data: AppData; settings: () => void; activity: () => void; open: (item: AttentionItem) => void;
  refresh: () => void; refreshing: boolean; stale: boolean;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const blocks = [
    ['For approval', data.attention.filter(item => item.kind === 'approval')],
    ['Needs a fix', data.attention.filter(item => item.kind !== 'approval')],
  ] as const;
  return (
    <SkyScrollView testID="home"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      contentContainerStyle={{ paddingTop: inset.top + 12, paddingBottom: inset.bottom + 20 }}>
      <LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]}
        colors={[air.sky, air.page]} />
      <View style={[s.content, { paddingHorizontal: Math.max(space[20], inset.left, inset.right) }]}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.caption, { color: air.body }]}>{data.workspaceName ?? data.user.email}{data.noDelivery ? ' · Staging' : ''}</Text>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>Attention</Text>
          </View>
          <Touch testID="open-settings" accessibilityLabel="Settings" accessibilityRole="button"
            style={[s.gear, { backgroundColor: air.paper }]} onPress={settings}>
            <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
          </Touch>
        </View>
        {stale ? <Section label="Updates paused">
          <Row title="Try again" tone="blue" detail="Couldn’t check for new requests." onPress={refresh} />
        </Section> : <>
          {blocks.map(([label, items]) => items.length ? <Section label={label} key={label}>
            {items.map((item, index) => {
              const mailbox = data.mailboxes.find(box => box.id === item.mailboxId);
              return <Row key={item.id} icon={<ItemIcon kind={item.kind} />} title={item.subject}
                detail={item.recipients.length ? 'To ' + item.recipients.join(', ') : mailbox?.email}
                id={'attention-' + item.kind + '-' + index} onPress={() => open(item)} />;
            })}
          </Section> : null)}
          {!data.attention.length && <View style={s.clear}>
            <SymbolView name={{ ios: 'checkmark.circle', android: 'check_circle' }} size={48} tintColor={air.blue} />
            <Text accessibilityRole="header" style={[s.title, { fontSize: 25, color: air.ink }]}>
              {data.mailboxes.length ? 'You’re all caught up' : 'No connected inbox'}
            </Text>
            {!data.mailboxes.length && connect && <Action label="Connect an inbox" testID="connect-inbox" onPress={connect} />}
            {data.activity && <Touch testID="open-activity" accessibilityRole="button" onPress={activity}
              style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: air.blue, fontSize: 17, fontWeight: '600' }}>Recent activity</Text>
            </Touch>}
          </View>}
          {!!data.attention.length && data.activity && <Section>
            <Row id="open-activity" title="Recent activity" onPress={activity}
              icon={<Mark name={{ ios: 'clock.arrow.circlepath', android: 'history' }} />} />
          </Section>}
        </>}
      </View>
    </SkyScrollView>
  );
}

export function Dashboard({ auth, guide, switchAccount }: {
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
  const reduced = useReducedMotion();
  const navigationRef = useNavigationContainerRef<Routes>();
  const [arrivals] = useState(foregroundArrivals);
  const [notice, setNotice] = useState<ReturnType<typeof reviewRef>>();
  const dismissNotice = useCallback(() => setNotice(undefined), []);
  const pendingReview = useRef<{ target: Routes['Request']; signal: AbortSignal } | null>(null);
  const openPending = useCallback(() => {
    const pending = pendingReview.current;
    if (!pending || !navigationRef.isReady()) return;
    pendingReview.current = null;
    if (pending.signal.aborted || AppState.currentState !== 'active') return;
    const route = navigationRef.getCurrentRoute();
    const same = route?.name === 'Request' && route.params.id === pending.target.id &&
      route.params.createdAt === pending.target.createdAt && route.params.revision === pending.target.revision;
    // Also protect a request that was already open before the notification tap.
    const params = { ...pending.target, fromNotification: true };
    navigationRef.dispatch(same ? StackActions.replace('Request', params) : StackActions.push('Request', params));
  }, [navigationRef]);
  const onResume = useCallback(async (snapshot: AppData, signal: AbortSignal) => {
    arrivals(snapshot, true);
    dismissNotice();
    if (!alerts) return;
    const reference = await alerts.takeAsync().catch(() => null);
    if (!reference || signal.aborted) return;
    const target = notificationDestination(reference, snapshot);
    if (!target) return;
    pendingReview.current = { target, signal };
    openPending();
  }, [arrivals, dismissNotice, openPending]);
  const state = useSettings(request, onResume);
  useEffect(() => {
    if (!alerts?.statusAsync) return;
    const listener = alerts.addListener?.('reviewReady', state.checkReview);
    return () => listener?.remove();
  }, [state.checkReview]);
  const [receipt, setReceipt] = useState<Activity>();
  const dismiss = useCallback((event: AttentionAction) => {
    if (event.type === 'clearReceipt') setReceipt(prev => prev === event.activity ? undefined : prev);
  }, []);
  const { data, refresh, refreshing, stale } = state;
  useApprovalPush(request, data);
  const rememberAttention = auth.rememberAttention;
  useEffect(() => {
    if (!data || stale || data.noDelivery !== false) return;
    const approvals = data.attention.filter(row => row.kind === 'approval').length;
    rememberAttention(data.user.id, approvals, data.attention.length - approvals);
  }, [data, stale, rememberAttention]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', status => {
      if (status !== 'active') dismissNotice();
    });
    return () => subscription.remove();
  }, [dismissNotice]);
  useEffect(() => {
    if (!data || stale || AppState.currentState !== 'active') return dismissNotice();
    const next = arrivals(data);
    setNotice(old => next ?? (old && resolveReview(old, data) ? old : undefined));
  }, [data, stale, arrivals, dismissNotice]);
  const theme = air.dark ? DarkTheme : DefaultTheme;
  if (!data && !stale) return <OpeningAttention preview={auth.preview} />;
  if (!data) return <Page>
    <Section label="Can’t load this account"><Row title="Try again" onPress={refresh} /></Section>
    <Finish id="sign-out" label="Sign out" action={signOut} danger />
  </Page>;

  const target = !stale && resolveReview(notice, data);
  const row = target && data.attention.find(item => item.id === target.id);
  const rich = row && data.mailboxes.find(box => box.id === row.mailboxId)?.notifications.payloadMode === 'rich';
  const live = liveSetup(auth, data);
  const start = live && guide.firstVisit && !guide.progress.completed;
  return <NavigationContainer initialState={start ? {
    routes: [{ name: 'Attention' }, ...setupRoutes(guide.progress.setup)],
    index: setupRoutes(guide.progress.setup).length,
  } : undefined} ref={navigationRef} onReady={openPending}
    onStateChange={nav => state.setAttentionVisible(nav?.routes[nav.index]?.name !== 'Settings')}
    theme={{ ...theme, colors: { ...theme.colors, background: air.page, card: air.page, primary: air.blue } }}>
    <Stack.Navigator screenOptions={{ headerTintColor: air.blue, headerBackButtonDisplayMode: 'minimal',
      headerShadowVisible: false, headerTitleStyle: { color: air.ink }, animation: reduced ? 'none' : 'default' }}>
      <Stack.Screen name="Attention" options={{ headerShown: false }}>
        {({ navigation }) => <><Feed {...{ data, refresh, refreshing, stale }}
          settings={() => navigation.navigate('Settings')}
          connect={live ? () => navigation.push('Setup', initialSetup(true)) : undefined}
          activity={() => navigation.navigate('Activity')}
          open={({ id, revision, createdAt, mailboxId, kind }) => {
            const key = { id, createdAt, mailboxId, kind: 'send' as const };
            if (kind === 'failed' && activityEntry(data, key)) navigation.navigate('History', key);
            else navigation.navigate('Request', { id, revision, createdAt, mailboxId });
          }} />
          {receipt && <DecisionToast message={receipt.outcome} activity={receipt} dispatch={dismiss} />}</>}
      </Stack.Screen>
      <Stack.Screen name="Activity" options={{ title: 'Recent activity' }}>
        {({ navigation }) => <ActivityList {...{ data, refreshing, refresh, stale }}
          open={({ id, mailboxId, createdAt, kind }) => navigation.navigate('History', { id, mailboxId, createdAt, kind })} />}
      </Stack.Screen>
      <Stack.Screen name="History" options={{ title: 'Details' }}>
        {({ route, navigation }) => <ActivityDetail data={data} entry={activityEntry(data, route.params)}
          stale={stale} saving={state.saving} back={navigation.goBack}
          reconnect={() => {
            const problem = data.attention.find(item => item.kind === 'disconnected' && item.mailboxId === route.params.mailboxId);
            if (problem) {
              const { id, revision, createdAt, mailboxId } = problem;
              navigation.push('Request', { id, revision, createdAt, mailboxId });
            }
          }}
          act={command => navigation.isFocused() ? state.recover(command) : Promise.resolve(false)} />}
      </Stack.Screen>
      <Stack.Screen name="Setup" listeners={({ route }) => ({
        focus: () => remember(route.params),
      })} options={({ navigation }) => ({
        title: '', headerStyle: { backgroundColor: air.page },
        headerRight: () => <Touch testID="setup-skip" accessibilityRole="button"
          style={{ minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' }}
          onPress={() => navigation.popToTop()}>
          <Text style={{ color: air.blue, fontSize: 17 }}>Finish later</Text>
        </Touch>,
      })}>
        {({ navigation, route }) => live ? <Setup auth={auth} workspaceId={data.workspaceId} state={route.params} grouped={groupedRules({ data, stale }, Platform.OS)}
          status={liveInboxStatus(data.mailboxes, stale, refreshing)} retry={refresh}
          changeAssistant={() => navigation.goBack()}
          openSettings={name => navigation.push('Settings', { name })}
          send={event => {
            if (!navigation.isFocused()) return;
            const next = reduceSetup(route.params, event);
            if (next !== route.params) navigation.push('Setup', next);
          }}
          finish={() => {
            if (!navigation.isFocused()) return;
            remember(route.params, true);
            navigation.popToTop();
          }} /> : null}
      </Stack.Screen>
      <Stack.Screen name="Settings" options={({ route }) => ({ title: route.params?.name ?? 'Settings' })}>
        {({ navigation, route }) => <Preferences store={{ ...state, data }} page={route.params} retry={refresh}
          auth={auth} switchAccount={switchAccount}
          setup={live ? {
            resumed: !progress.completed && progress.setup.step !== 'mailbox',
            saveFailed,
            open: () => {
              if (!navigation.isFocused()) return;
              const routes = [...navigation.getState().routes, ...setupRoutes(progress.completed ? initialSetup(true) : progress.setup)];
              navigation.reset({ routes, index: routes.length - 1 });
            },
            connect: () => navigation.push('Setup', initialSetup(true)),
          } : undefined}
          onExit={signOut} open={page => navigation.push('Settings', page)} />}
      </Stack.Screen>
      <Stack.Screen name="Request" options={({ route, navigation }) => route.params.sheet ? {
        title: 'Approval request', presentation: 'modal', headerBackVisible: false,
        headerLeft: () => <Touch testID="close-approval-sheet" accessibilityLabel="Close" accessibilityRole="button"
          onPress={navigation.goBack} style={{ minHeight: 44, minWidth: 44, justifyContent: 'center' }}>
          <SymbolView name={{ ios: 'xmark', android: 'close' }} size={20} tintColor={air.ink} />
        </Touch>,
      } : { title: 'Details' }}>
        {({ navigation, route }) => {
          const item = data.attention.find(row => row.id === route.params.id && row.revision === route.params.revision &&
            row.createdAt === route.params.createdAt && row.mailboxId === route.params.mailboxId);
          const box = data.mailboxes.find(row => row.id === item?.mailboxId);
          if (item?.kind === 'approval' && item.draft && box && typeof data.noDelivery === 'boolean') {
            const { id, revision, createdAt, mailboxId } = item;
            const time = new Date(createdAt).toLocaleString();
            return <Review item={{ id, revision, time, assistant: 'Review' }} simulation={false} choice={route.params.choice}
              live={{
                verifyDecisions: auth.verifyDecisions,
                fromNotification: !!route.params.fromNotification,
                edited: !!route.params.edited,
                revalidating: state.revalidating,
                readOnly: !data.canWrite || !(item.canDecide ?? data.noDelivery),
                editable: data.canWrite && (item.canDecide ?? data.noDelivery) && (item.draft.editable ?? data.noDelivery),
                remote: item.draft.attachments && {
                  attachments: item.draft.attachments,
                  fetch: (attachmentId, signal) => request('/settings/attachment', {
                    method: 'POST', signal, body: { id, mailboxId, createdAt, revision, attachmentId },
                  }),
                },
                draft: reviewDraft(item.draft, box.email), saving: state.saving, stale,
                noDelivery: data.noDelivery, recipientDomain: data.recipientDomain,
                save: async (draft, files) => {
                  if (!navigation.isFocused() || !await state.act(approvalEdit(item, draft, files))) return false;
                  if (navigation.isFocused()) navigation.setParams({ revision: revision + 1, edited: true, choice: undefined });
                  return true;
                },
              }}
              onDecision={async decision => {
                const action = decision === 'approved' ? 'approve' : 'reject';
                if (!navigation.isFocused() || !await state.act({ id, mailboxId, createdAt, revision, action })) return false;
                if (navigation.isFocused()) {
                  const outcome = action === 'reject' ? 'Draft rejected' : item.draft?.sendAt ? 'Schedule approved' : 'Draft approved';
                  setReceipt({ id, title: item.subject, mailbox: box.email, time, outcome });
                  navigation.goBack();
                }
                return true;
              }} />;
          }
          if (!item && !stale && route.params.id === route.params.mailboxId &&
              data.mailboxes.some(m => m.id === route.params.mailboxId && m.status === 'active')) {
            return <Page>
              <Section><Row title="Mailbox reconnected" icon={<Mark name={{ ios: 'checkmark.circle', android: 'check_circle' }} tone="green" />} /></Section>
              <Action testID="request-close" label="Done" onPress={navigation.goBack} />
            </Page>;
          }
          if (item?.kind === 'disconnected' && box) return <Reconnect auth={auth}
            box={box} item={item} data={data} stale={stale} saving={state.saving} refresh={refresh}
            back={navigation.goBack} recover={state.recover} />;
          return <Page>
            {!stale && item && box ? <>
              <Section label={item.kind === 'approval' ? 'Awaiting approval' : 'Needs a fix'}>
                <Row title={item.subject} icon={<ItemIcon kind={item.kind} />} detail={new Date(item.createdAt).toLocaleString()} />
                <Row title="Mailbox" detail={box.email} />
                {!!item.recipients.length && <Row title="To" detail={item.recipients.join(', ')} />}
              </Section>
              {item.kind === 'approval' ? <Text style={[s.caption, { color: air.body }]}>This request is read-only.</Text>
                : <Action label="Mailbox settings" testID="request-mailbox"
                  onPress={() => navigation.navigate('Settings', { name: 'Mailbox', mailboxId: box.id })} />}
            </> : <Text accessibilityRole="alert" style={{ color: air.body }}>
              {stale ? 'This request couldn’t be verified.' : 'This request changed or is no longer pending.'}
            </Text>}
            <Action secondary label="Back to Attention" testID="request-close" onPress={navigation.goBack} />
          </Page>;
        }}
      </Stack.Screen>
    </Stack.Navigator>
    {target && row && row.draft && data.canWrite && (row.canDecide ?? data.noDelivery) &&
      <ForegroundBanner key={row.id + row.createdAt} subject={rich ? row.subject : undefined}
        dismiss={dismissNotice} review={(sheet) => {
          dismissNotice();
          if (navigationRef.isReady() && AppState.currentState === 'active')
            navigationRef.dispatch(StackActions.push('Request', { ...target, sheet }));
        }} />}
  </NavigationContainer>;
}

const s = StyleSheet.create({
  content: { flexGrow: 1, width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[24] },
  head: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  caption: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
  clear: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: space[16], paddingBottom: 110 },
  gear: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
