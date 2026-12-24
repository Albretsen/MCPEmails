import { t } from '../i18n/index.ts';
import { isHosted } from '../auth/deployment.ts';
import { SkyScrollView } from './SkyScrollView';
import { Touch, space } from '../ui/Touch';
import type { Summary } from "./account";
import type { useAuth } from "../auth/useAuth";
import { openSetupPage } from "../onboarding/services";
import { Action } from "../ui/Air";
import { formatSchedule } from '../approval/scheduleUtils';
import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { useReducedMotion } from '../ui/Motion';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator, Image, RefreshControl,
  StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import Animated, { FadeInDown, LinearTransition, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBreeze } from '../ui/Breeze';
import { Stars } from '../ui/Stars';
import { Flight } from '../ui/Flight';
import type { AttentionItem, AttentionState } from './model';
import { feedback, panel, useAttention } from './theme';

const reflow = LinearTransition.duration(240);
const enter = FadeInDown.duration(320);

type Props = {
  state: AttentionState;
  openItem: (item: AttentionItem) => void;
  openRecent: () => void;
  openSettings: () => void;
  openScenarios: () => void;
  refresh: () => void;
  retry: () => void;
  /** Sits at the bottom of the all-caught-up page. */
  card?: ReactNode;
};

function press(action: () => void) {
  return () => { feedback(); action(); };
}

function AttentionRow({ item, first, onOpen }: {
  item: AttentionItem;
  first: boolean;
  onOpen: () => void;
}) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const review = item.kind === 'approval';
  const failed = item.kind === 'failed';
  const title = failed ? t('Send failed') : item.title;
  const detail = review ? t('To') + ' ' + item.recipient : failed ? item.title + ' · ' + item.recipient : item.mailbox;
  const color = review ? air.blue : failed ? air.error : air.amber;
  const backgroundColor = review ? air.wash : failed ? air.errorWash : air.amberWash;
  const icon = review ? { ios: 'paperplane', android: 'send' } as const
    : failed ? { ios: 'exclamationmark.circle', android: 'error' } as const
      : { ios: 'link.badge.plus', android: 'link_off' } as const;
  return (
    <Animated.View layout={reduced ? undefined : reflow}>
      <Touch
        testID={'attention-' + item.id}
        accessibilityRole="button"
        accessibilityLabel={review
          ? [item.title, t('Draft by {name}', { name: item.assistant }), detail, item.time].join('. ')
          : [title, detail, item.time].join('. ')}
        accessibilityHint={review ? t('Review the draft') : t('See how to fix this problem')}
        onPress={press(onOpen)}
        style={styles.row}
      >
        <View style={[styles.icon, { backgroundColor }]}>
          <SymbolView name={icon} size={22} tintColor={color} />
        </View>
        <View style={[styles.rowBody, { borderTopColor: air.line, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth }]}>
          <View style={styles.content}>
            <Text style={[styles.subject, { color: air.ink }]}>{title}</Text>
            <Text style={[styles.detail, { color: air.body }]}>{detail}</Text>
            {review && <Text style={[styles.meta, { color: air.muted }]}>{item.assistant} · {item.scheduled ? formatSchedule(item.scheduled) : item.time}</Text>}
          </View>
          <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={air.muted} />
        </View>
      </Touch>
    </Animated.View>
  );
}

function Group({ label, items, openItem }: { label: string; items: AttentionItem[]; openItem: Props['openItem'] }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  if (!items.length) return null;
  return (
    <Animated.View layout={reduced ? undefined : reflow} style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: air.body }]}>{label}</Text>
      <View style={[panel, { backgroundColor: air.paper }]}>
        {items.map((item, index) => (
          <AttentionRow key={item.eventId ?? item.id} item={item} first={!index} onOpen={() => openItem(item)} />
        ))}
      </View>
    </Animated.View>
  );
}

function Recent({ onPress }: { onPress: () => void }) {
  const air = useAttention();
  return (
    <Touch accessibilityRole="button" testID="open-recent" onPress={press(onPress)}
      style={styles.recent}>
      <SymbolView name={{ ios: 'clock.arrow.circlepath', android: 'history' }} size={18} tintColor={air.blue} />
      <Text style={[styles.link, { color: air.blue }]}>{t('Recent activity')}</Text>
    </Touch>
  );
}

/** The plane and clouds above "You're all caught up". As wide as the window. */
export function CaughtUpSky() {
  const air = useAttention();
  const { width, height } = useWindowDimensions();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const wind = useBreeze(focused, reduced);
  const cloud = useAnimatedStyle(() => ({
    transform: [{ translateX: 9 * Math.sin(wind.value / 4100) }, { translateY: 4 * Math.cos(wind.value / 3200) }],
  }));
  const bank = useAnimatedStyle(() => ({
    transform: [{ translateX: -7 * Math.sin(wind.value / 3200) }, { translateY: -4 * Math.cos(wind.value / 3700) }],
  }));
  const span = Math.min(520, width);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height: Math.min(215, height * .25) }}>
      {air.dark && <Stars width={width} height={300} breeze={wind} />}
      <Animated.Image source={air.dark ? require('../ui/wisp-night.png') : require('../ui/wisp-day.png')}
        style={[{ position: 'absolute', right: -span * .14, bottom: 4, width: span * .66, height: span * .298 }, cloud]} />
      <Animated.Image source={air.dark ? require('../ui/bank-night.png') : require('../ui/bank-day.png')}
        style={[{ position: 'absolute', left: -span * .17, bottom: -4, width: span * .8, height: span * .375 }, bank]} />
      <View style={{ position: 'absolute', top: '39%', width: span, height: 340, marginTop: -145, left: (width - span) / 2 }}>
        <Flight width={span * 2.44} height={340} wind={wind} dark={air.dark} />
      </View>
    </View>
  );
}

function Status({ scenario, retry, openRecent, card }: { scenario: AttentionState['scenario']; retry: () => void; openRecent?: () => void; card?: boolean }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const clear = scenario === 'clear';
  const loading = scenario === 'loading';
  const offline = scenario === 'offline';
  const title = clear ? t('You’re all caught up') : loading ? t('Checking for updates…')
    : offline ? t('You’re offline') : t('Couldn’t load your items');
  return (
    <Animated.View key={scenario} entering={reduced ? undefined : enter} style={[styles.status, card && { paddingBottom: space[24] }]}>
      {clear ? (
        <CaughtUpSky />
      ) : loading ? (
        <ActivityIndicator size="large" color={air.blue} />
      ) : (
        <SymbolView name={offline ? { ios: 'wifi.slash', android: 'wifi_off' }
          : { ios: 'arrow.clockwise.circle', android: 'refresh' }} size={42} tintColor={air.muted} />
      )}
      <Text accessibilityRole="header" accessibilityLiveRegion="polite"
        style={[styles.statusTitle, { color: air.ink }]}>{title}</Text>
      {clear ? openRecent && <Recent onPress={openRecent} /> : !loading && (
        <>
          <Text style={[styles.explain, { color: air.body }]}>
            {offline ? t('Check your connection and try again.') : t('There was a problem checking for updates.')}
          </Text>
          <Touch testID="retry-attention" accessibilityRole="button" onPress={press(retry)}
            style={[styles.retry, { backgroundColor: air.blue }]}>
            <Text style={[styles.link, { color: air.paper }]}>{t('Try again')}</Text>
          </Touch>
        </>
      )}
    </Animated.View>
  );
}

export function Home({ state, openItem, openRecent, openSettings, openScenarios, refresh, retry, card }: Props) {
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const clear = state.scenario === 'clear';
  const toolbar = { backgroundColor: air.dark ? '#253f60' : '#ffffffb8' };
  const populated = state.scenario === 'populated';
  const approvals = state.items.filter(row => row.kind === 'approval');
  const problems = state.items.filter(row => row.kind !== 'approval');
  return (
    <SkyScrollView testID="home" clock contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + space[20],
        paddingHorizontal: Math.max(space[20], insets.left, insets.right) }}
      refresh={{ refreshing: state.refreshing, onRefresh: refresh }}
      backdrop={<View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
        <LinearGradient colors={[air.sky, clear ? air.dark ? '#182e50' : '#a6dbff' : air.page, air.page]}
          locations={[0, clear ? .33 : .95, 1]} style={{ height: clear ? '84%' : 360 }} />
        {!clear && <Image accessible={false} source={air.dark ? require('../ui/wisp-night.png') : require('../ui/wisp-day.png')}
          style={{ position: 'absolute', right: -18, top: insets.top + 52, width: width * .58, height: width * .262, opacity: .82 }} />}
      </View>}>
      <View style={styles.column}>
        <View style={styles.bar}>
          <Touch accessibilityRole="button" testID="open-scenarios" onPress={press(openScenarios)}
            style={[styles.preview, toolbar]}>
            <Text style={[styles.previewLabel, { color: air.ink }]}>{t('Preview')}</Text>
            <SymbolView name={{ ios: 'chevron.up.chevron.down', android: 'unfold_more' }} size={13} tintColor={air.ink} />
          </Touch>
          <Touch accessibilityLabel={t('Settings')} accessibilityRole="button" testID="open-settings"
            style={[styles.settings, toolbar]} onPress={press(openSettings)}>
            <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
          </Touch>
        </View>
        {populated ? (
          <>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { marginTop: space[20], color: air.ink }]}>{t('Attention')}</Text>
            <Group label={t('For approval')} items={approvals} openItem={openItem} />
            <Group label={t('Needs a fix')} items={problems} openItem={openItem} />
            <View style={styles.history}><Recent onPress={openRecent} /></View>
          </>
        ) : <><Status scenario={state.scenario} retry={retry} openRecent={openRecent} card={!!card} />{clear && card}</>}
      </View>
    </SkyScrollView>
  );
}

const styles = StyleSheet.create({
  column: { width: '100%', maxWidth: 560, alignSelf: 'center', flexGrow: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[12] },
  preview: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6, paddingHorizontal: space[16], borderRadius: 22, flexShrink: 1 },
  previewLabel: { flexShrink: 1, fontWeight: '600', fontSize: 15 },
  settings: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 22 },
  title: { fontSize: 36, fontWeight: '700', flexShrink: 1, letterSpacing: -1.15 },
  section: { marginTop: space[24], gap: space[8] },
  sectionTitle: { fontSize: 17, fontWeight: '600', marginHorizontal: space[4], letterSpacing: -.3 },
  countRow: { flexDirection: 'row', alignItems: 'center', padding: space[16], gap: space[12], marginTop: space[12] },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: space[16], gap: space[12] },
  icon: { width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
  rowBody: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingVertical: space[16], paddingRight: space[16], gap: space[8] },
  content: { flex: 1, gap: space[4] },
  subject: { fontSize: 17, letterSpacing: -.3, fontWeight: '600' },
  detail: { fontSize: 15, lineHeight: 20 },
  meta: { fontSize: 14, lineHeight: 18 },
  recent: { minHeight: space[48], flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  history: { marginTop: space[20] },
  accountStatus: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[12], paddingVertical: space[32] },
  status: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[12], paddingBottom: 115 },
  statusTitle: { fontSize: 26, fontWeight: '700', textAlign: 'center', letterSpacing: -.75 },
  explain: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 300 },
  retry: { minHeight: space[48], borderRadius: 24, paddingHorizontal: space[24], justifyContent: 'center', marginTop: space[8] },
});

export function AccountHome({ auth, snapshot, retry, openSettings, openMailbox, resumeSetup, exitPreview }: {
  auth: ReturnType<typeof useAuth> | null;
  snapshot: Summary | 'unknown' | 'loading' | 'error';
  retry: () => void;
  openSettings: () => void;
  openMailbox: () => void;
  resumeSetup?: () => void;
  exitPreview?: () => void;
}) {
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const [openFailed, setOpenFailed] = useState(false);
  const summary = typeof snapshot === 'object' ? snapshot : null;
  const staging = !!auth && isHosted(auth.environment);
  const counts = summary ? [
    [summary.pendingCount, t('For approval')],
    [summary.failedCount, t('Failed sends')],
    [summary.disconnectedCount, t('Disconnected mailboxes')],
  ] as const : [];
  const clear = summary?.mailboxConnected && counts.every(([count]) => count === 0);
  return (
    <SkyScrollView testID="home" clock
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + space[20],
        paddingHorizontal: Math.max(space[20], insets.left, insets.right) }}
      refreshControl={auth ? <RefreshControl refreshing={snapshot === 'loading'} onRefresh={retry} /> : undefined}>
      <LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]}
        colors={[air.sky, air.page]} />
      <View style={styles.column}>
        <View style={styles.bar}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { color: air.ink }]}>{t('Attention')}</Text>
          <Touch accessibilityLabel={t('Settings')} accessibilityRole="button" testID="open-settings"
            style={[styles.settings, { backgroundColor: air.paper }]} onPress={press(openSettings)}>
            <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
          </Touch>
        </View>
        {counts.map(([count, title]) => count > 0 && (
          <View key={title} accessible style={[panel, styles.countRow, { backgroundColor: air.paper }]}>
            <Text style={[styles.subject, { flex: 1, color: air.ink }]}>{title}</Text>
            <Text style={[styles.subject, { color: air.blue, fontVariant: ['tabular-nums'] }]}>{count}</Text>
          </View>
        ))}
        {summary && !summary.mailboxConnected && <View style={{ marginVertical: space[16] }}>
          <Action testID="connect-mailbox" label={t('Connect your inbox')} onPress={openMailbox} />
        </View>}
        {staging && summary && resumeSetup && <Action testID="account-resume" secondary={!summary.mailboxConnected}
          label={t('Resume setup')} onPress={resumeSetup} />}
        {clear && <Status scenario="clear" retry={retry} />}
        {!summary && (
          <View style={styles.accountStatus}>
            {snapshot === 'loading' ? <ActivityIndicator color={air.blue} /> : <>
              <Text style={[styles.statusTitle, { color: air.ink }]}>
                {!auth ? t('Preview complete') : snapshot === 'error' ? t('Couldn’t load your items') : t('Check your account')}
              </Text>
              <Text style={[styles.explain, { color: air.body }]}>
                {!auth ? t('Sign in to see your own requests.') : staging
                  ? t('Inbox status and pending requests are unavailable. You can keep setting up your account or check again.')
                  : t('This local test account has no live mailbox feed.')}
              </Text>
              {exitPreview && <Action testID="account-start" label={t('Exit preview')} onPress={exitPreview} />}
              {staging && <>
                <Action testID="account-resume" label={resumeSetup ? t('Resume setup') : t('Check inbox setup')} onPress={resumeSetup ?? openMailbox} />
                <Action testID="account-retry" secondary label={t('Check again')} onPress={retry} />
              </>}
            </>}
          </View>
        )}
        {staging && snapshot !== 'loading' && (!summary || counts.some(([count]) => count > 0)) && <>
          <Action testID="account-dashboard" secondary label={t('Review items in browser')} onPress={async () => {
            setOpenFailed(!await openSetupPage(auth, 'attention'));
          }} />
          {openFailed && <Text accessibilityRole="alert" style={{ color: air.error }}>{t('Couldn’t open your browser.')}</Text>}
        </>}
      </View>
    </SkyScrollView>
  );
}
