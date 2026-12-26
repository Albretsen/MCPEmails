import { t } from '../i18n/index.ts';
import { isHosted } from '../auth/deployment.ts';
import { Loading } from '../ui/Loading';
import { Sky, SkyScrollView } from './SkyScrollView';
import { Touch, space } from '../ui/Touch';
import type { Summary } from "./account";
import type { useAuth } from "../auth/useAuth";
import { openSetupPage } from "../onboarding/services";
import { Action, ErrorText } from "../ui/Air";
import { margin } from '../ui/bars.ts';
import { LoadProblem } from '../ui/LoadProblem';
import { SettingsButton } from '../ui/Sliders';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { ItemIcon } from '../settings/Feed';
import { glide, JoinedCard } from '../ui/JoinedCard';
import { MailRow } from '../ui/MailRow';
import { closeRow, RowActions, type RowAction } from '../ui/RowActions';
import { useReducedMotion } from '../ui/Motion';
import { type ReactNode, useState } from 'react';
import {
  Image, RefreshControl,
  StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CaughtUpSky } from '../ui/CaughtUpSky';
import { Words } from '../ui/Words';
import type { AttentionItem, AttentionState } from './model';
import { feedback, panel, useAttention } from './theme';

const enter = FadeInDown.duration(320);

type Props = {
  state: AttentionState;
  openItem: (item: AttentionItem) => void;
  decide: (item: AttentionItem, decision: 'approved' | 'rejected') => Promise<boolean>;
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

function AttentionRow({ item, first, last, openItem, decide }: Pick<Props, 'openItem' | 'decide'> & { item: AttentionItem; first: boolean; last: boolean }) {
  const id = 'attention-' + item.id;
  const review = item.kind === 'approval';
  const failed = item.kind === 'failed';
  const [approve, reject]: RowAction[] = [
    { id: 'approve', label: t('Approve'), icon: { ios: 'checkmark', android: 'check' }, kind: 'main', press: () => decide(item, 'approved') },
    { id: 'reject', label: t('Reject'), icon: { ios: 'xmark', android: 'close' }, kind: 'destructive', press: () => decide(item, 'rejected') },
  ];
  return <JoinedCard first={first} last={last}>
    <RowActions id={id} {...review && { lead: approve, trail: reject, menu: [approve, reject] }}>
      <MailRow id={id} subject={failed ? t('Send failed') : item.title} to={review ? [item.recipient] : undefined} inbox={review ? undefined : item.mailbox}
        icon={!review && <ItemIcon kind={item.kind} subject={item.title} />} preview={review ? item.summary : failed ? item.title + ' · ' + item.recipient : undefined}
        scheduled={item.scheduled} source={review ? item.assistant + ' · ' + item.time : item.time} press={() => openItem(item)} />
    </RowActions>
  </JoinedCard>;
}

function Group({ label, items, ...row }: { label: string; items: AttentionItem[] } & Pick<Props, 'openItem' | 'decide'>) {
  const air = useAttention();
  const reduced = useReducedMotion();
  if (!items.length) return null;
  return (
    <Animated.View layout={reduced ? undefined : glide} style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: air.body }]}>{label}</Text>
      <View>{items.map((item, index) => <AttentionRow key={item.eventId ?? item.id} {...row} item={item} first={!index} last={index === items.length - 1} />)}</View>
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

function Status({ scenario, retry, openRecent, card }: { scenario: AttentionState['scenario']; retry: () => void; openRecent?: () => void; card?: boolean }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const clear = scenario === 'clear';
  if (scenario === 'offline' || scenario === 'error') return <LoadProblem id="retry-attention" retry={press(retry)}
    title={t('Couldn’t load your requests')} offline={scenario === 'offline'} />;
  return (
    <Animated.View key={scenario} entering={reduced ? undefined : enter} style={[styles.status, card && { paddingBottom: space[24] }]}>
      {clear ? (
        <CaughtUpSky />
      ) : <Loading />}
      <Words beside={40} accessibilityRole="header" accessibilityLiveRegion="polite"
        style={[styles.statusTitle, { color: air.ink }]}>{clear ? t('You’re all caught up') : t('Checking for updates…')}</Words>
      {clear && openRecent && <Recent onPress={openRecent} />}
    </Animated.View>
  );
}

export function Home({ state, openItem, decide, openRecent, openSettings, openScenarios, refresh, retry, card }: Props) {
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
        paddingHorizontal: margin(width, insets) }}
      refresh={{ refreshing: state.refreshing, onRefresh: refresh }} onScrollBeginDrag={() => closeRow()}
      backdrop={<Sky>
        <LinearGradient colors={[air.sky, clear ? air.dark ? '#182e50' : '#a6dbff' : air.page, air.page]}
          locations={[0, clear ? .33 : .95, 1]} style={{ height: clear ? '84%' : 360 }} />
        {!clear && <Image accessible={false} source={air.dark ? require('../ui/wisp-night.png') : require('../ui/wisp-day.png')}
          style={{ position: 'absolute', right: -18, top: insets.top + 52, width: width * .58, height: width * .262, opacity: .82 }} />}
      </Sky>}>
      <View style={styles.column}>
        <View style={styles.bar}>
          <Touch accessibilityRole="button" testID="open-scenarios" onPress={press(openScenarios)}
            style={[styles.preview, toolbar]}>
            <Text style={[styles.previewLabel, { color: air.ink }]}>{t('Preview')}</Text>
            <SymbolView name={{ ios: 'chevron.up.chevron.down', android: 'unfold_more' }} size={13} tintColor={air.ink} />
          </Touch>
          <SettingsButton onPress={press(openSettings)} />
        </View>
        {populated ? (
          <>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { marginTop: space[20], color: air.ink }]}>{t('Attention')}</Text>
            <Group label={t('Waiting for approval')} items={approvals} {...{ openItem, decide }} />
            <Group label={t('Needs a fix')} items={problems} {...{ openItem, decide }} />
            <View style={styles.history}><Recent onPress={openRecent} /></View>
          </>
        ) : <><Status scenario={state.scenario} retry={retry} openRecent={openRecent} card={!!card} />{clear && card}</>}
      </View>
    </SkyScrollView>
  );
}

const styles = StyleSheet.create({
  column: { flexGrow: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[12] },
  preview: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6, paddingHorizontal: space[16], borderRadius: 22, flexShrink: 1 },
  previewLabel: { flexShrink: 1, fontWeight: '600', fontSize: 15 },
  title: { fontSize: 36, fontWeight: '700', flexShrink: 1, letterSpacing: -1.15 },
  section: { marginTop: space[24], gap: space[8] },
  sectionTitle: { fontSize: 17, fontWeight: '600', marginHorizontal: space[4], letterSpacing: -.3 },
  countRow: { flexDirection: 'row', alignItems: 'center', padding: space[16], gap: space[12], marginTop: space[12] },
  subject: { fontSize: 17, letterSpacing: -.3, fontWeight: '600' },
  recent: { minHeight: space[48], flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  history: { marginTop: space[20] },
  accountStatus: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[12], paddingVertical: space[32] },
  status: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[12], paddingBottom: 115 },
  statusTitle: { fontSize: 26, fontWeight: '700', textAlign: 'center', letterSpacing: -.75 },
  explain: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 300 },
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
  const { width } = useWindowDimensions();
  const [openFailed, setOpenFailed] = useState(false);
  const summary = typeof snapshot === 'object' ? snapshot : null;
  const staging = !!auth && isHosted(auth.environment);
  const counts = summary ? [
    [summary.pendingCount, t('Waiting for approval')],
    [summary.failedCount, t('Failed sends')],
    [summary.disconnectedCount, t('Disconnected inboxes')],
  ] as const : [];
  const clear = summary?.mailboxConnected && counts.every(([count]) => count === 0);
  return (
    <SkyScrollView testID="home" clock backdrop={<Sky />}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: insets.bottom + space[20],
        paddingHorizontal: margin(width, insets) }}
      refreshControl={auth ? <RefreshControl refreshing={snapshot === 'loading'} onRefresh={retry} /> : undefined}>
      <View style={styles.column}>
        <View style={styles.bar}>
          <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[styles.title, { color: air.ink }]}>{t('Attention')}</Text>
          <SettingsButton onPress={press(openSettings)} />
        </View>
        {counts.map(([count, title]) => count > 0 && (
          <View key={title} accessible style={[panel, styles.countRow, { backgroundColor: air.paper }]}>
            <Text style={[styles.subject, { flex: 1, color: air.ink }]}>{title}</Text>
            <Text style={[styles.subject, { color: air.blue, fontVariant: ['tabular-nums'] }]}>{count}</Text>
          </View>
        ))}
        {summary && !summary.mailboxConnected && <View style={{ marginVertical: space[16] }}>
          <Action testID="connect-mailbox" label={t('Connect an inbox')} onPress={openMailbox} />
        </View>}
        {staging && summary && resumeSetup && <Action testID="account-resume" secondary={!summary.mailboxConnected}
          label={t('Resume setup')} onPress={resumeSetup} />}
        {clear && <Status scenario="clear" retry={retry} />}
        {!summary && (
          <View style={styles.accountStatus}>
            {snapshot === 'loading' ? <Loading /> : <>
              <Words beside={40} style={[styles.statusTitle, { color: air.ink }]}>
                {!auth ? t('Preview complete') : snapshot === 'error' ? t('Couldn’t load your requests') : t('Check your account')}
              </Words>
              <Text style={[styles.explain, { color: air.body }]}>
                {!auth ? t('Sign in to see your own requests.') : staging
                  ? t('Couldn’t check your inboxes and requests. You can keep setting up your account or check again.')
                  : t('This local test account has no live inboxes.')}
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
          <ErrorText message={openFailed ? t('Couldn’t open your browser.') : null} />
          <Action testID="account-dashboard" secondary label={t('Review items in browser')} onPress={async () => {
            setOpenFailed(!await openSetupPage(auth, 'attention'));
          }} />
        </>}
      </View>
    </SkyScrollView>
  );
}
