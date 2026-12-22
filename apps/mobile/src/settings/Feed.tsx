import { ResultToast } from '../attention/DecisionToast';
import { SelectionBar, useSelection, type BatchProps } from './Selection';
import { t } from '../i18n/index.ts';
import type { useAuth } from '../auth/useAuth';
import { useAssistantStatus } from '../onboarding/useAssistantStatus';
import Animated, { Easing, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useReducedMotion } from '../ui/Motion';
import { accountLabels } from './identity';
import { attentionSubject, emptyFeed, type inboxAccess } from './feedState';
import { usePullRefresh } from './usePullRefresh';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkyScrollView } from '../attention/SkyScrollView';
import { useAttention } from '../attention/theme';
import { Action, ActionFootprint } from '../ui/Air';
import { Touch, space } from '../ui/Touch';
import type { AppData, AttentionItem } from './contract';
import { Mark, Row, Section } from './Rows';
import { RatingMoment } from '../rating/RatingMoment';

export function ItemIcon({ kind, senderWarning }: Pick<AttentionItem, 'kind' | 'senderWarning'>) {
  return senderWarning ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" /> : kind === 'approval' ? <Mark name={{ ios: 'paperplane', android: 'send' }} />
    : kind === 'failed' ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="error" />
      : <Mark name={{ ios: 'link', android: 'link_off' }} tone="amber" />;
}

function AssistantSkeleton() {
  const air = useAttention();
  const [visible, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={t('Checking assistant connection')}
    testID="assistant-loading" style={[StyleSheet.absoluteFill, { borderRadius: 100, backgroundColor: air.line, opacity: visible ? .65 : 0 }]} />;
}

const retireSetup = FadeOut.duration(230).easing(Easing.inOut(Easing.quad)).reduceMotion(ReduceMotion.System);

export function Feed({ data, settings, activity, open, refresh, refreshing, stale, connect, setup, opening, assistantAuth, practice, access, ...batch }: BatchProps & {
  access?: ReturnType<typeof inboxAccess>;
  practice?: () => void;
  opening?: boolean;
  assistantAuth?: ReturnType<typeof useAuth>;
  setup?: () => void;
  connect?: () => void;
  data: AppData; settings: () => void; activity: () => void; open: (item: AttentionItem) => void;
  refresh: () => void; refreshing: boolean; stale: boolean;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const empty = emptyFeed(data.mailboxes);
  const check = !stale && !data.attention.length && empty.connected && setup;
  const assistant = useAssistantStatus(check ? assistantAuth : undefined, data.workspaceId, 'home');
  const reduced = useReducedMotion();
  // Live access can be revoked. Only the onboarding milestone controls
  // this one-time suggestion, never a previous disconnected status.
  const showSetup = assistant.completed === false;
  const unknown = assistant.completed === undefined;
  const pull = usePullRefresh(() => { assistant.retry(); refresh(); }, refreshing);
  const selection = useSelection(data, stale);
  const blocks = [
    [t('For approval'), data.attention.filter(item => item.kind === 'approval')],
    [t('Needs a fix'), data.attention.filter(item => item.kind !== 'approval')],
  ] as const;
  return (
    <>
    <SkyScrollView testID="home"
      contentInsetAdjustmentBehavior="never" automaticallyAdjustContentInsets={false}
      refresh={{ ...pull, failed: stale }}
      backdrop={<LinearGradient pointerEvents="none" style={[StyleSheet.absoluteFill, { height: 340 }]}
        colors={[air.sky, air.page]} />}
      contentContainerStyle={{ paddingTop: inset.top + 12, paddingBottom: inset.bottom + 20 }}>
      <View style={[s.content, { paddingHorizontal: Math.max(space[20], inset.left, inset.right) }]}>
        <View style={s.head}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.caption, { color: air.body }]}>{accountLabels(data).workspace}{data.noDelivery ? ' · Staging' : ''}</Text>
            <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>{t('Attention')}</Text>
          </View>
          <Touch testID="open-settings" accessibilityLabel={t('Settings')} accessibilityRole="button"
            style={[s.gear, { backgroundColor: air.paper }]} onPress={settings}>
            <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
          </Touch>
        </View>
        {stale ? <Section label={t('Updates paused')}>
          <Row title={t('Try again')} tone="blue" detail={t('Couldn’t check for new requests.')} onPress={refresh} />
        </Section> : <>
          {blocks.map(([label, items], group) => items.length ? <Section label={label} key={label} action={!group && selection.control}>
            {items.map((item, index) => {
              const mailbox = data.mailboxes.find(box => box.id === item.mailboxId);
              const selectable = selection.available.includes(item);
              const choosing = selection.active && selectable;
              const checked = selection.selected.includes(item);
              const toggle = () => selection.toggle(item);
              return <Row key={item.id} icon={choosing
                ? <View style={{ width: 36, alignItems: 'center' }}>
                  <SymbolView name={checked ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
                    : { ios: 'circle', android: 'radio_button_unchecked' }} size={27} tintColor={checked ? air.blue : air.muted} />
                </View> : <ItemIcon {...item} />} title={attentionSubject(item)}
                onLongPress={selectable ? toggle : undefined} selected={choosing ? checked : undefined}
                end={choosing ? false : undefined}
                detail={(item.senderWarning ? t('Check the sender') + '\n' : '') +
                  (item.recipients.length ? t('To') + " " + item.recipients.join(', ') : mailbox?.email ?? '')}
                id={'attention-' + item.kind + '-' + index} onPress={choosing ? toggle : () => open(item)} />;
            })}
          </Section> : null)}
          {!data.attention.length && <View style={s.clear}>
            <RatingMoment data={data} live={!!assistantAuth} locks={!!assistantAuth?.lockEnabled} busy={!!opening || refreshing} />
            <SymbolView name={empty.icon} size={48} tintColor={air.blue} />
            <Text accessibilityRole="header" style={[s.title, { fontSize: 25, textAlign: 'center', color: air.ink }]}>
              {empty.title}
            </Text>
            {!empty.connected && access === 'restricted' &&
              <Text style={[s.help, { color: air.body }]}>{t('Ask a workspace owner to connect an inbox.')}</Text>}
            {!empty.connected && access === 'unknown' &&
              <Action secondary label={t('Check inbox access')} testID="retry-inbox-access" onPress={refresh} />}
            {!empty.connected && connect && <>
              <Text style={[s.help, { color: air.body }]}>{t('Review drafts from your assistant here before they’re sent.')}</Text>
              <Action label={t('Connect an inbox')} testID="connect-inbox" busy={opening} onPress={connect} />
            </>}
            {data.activity && (empty.connected || data.activity.length > 0) && <Touch testID="open-activity" accessibilityRole="button" onPress={activity}
              style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ color: air.blue, fontSize: 17, fontWeight: '600' }}>{t('Recent activity')}</Text>
            </Touch>}
            {empty.connected && setup && <View style={s.assistantSlot}>
              <ActionFootprint label={assistant.completed && practice ? t('Set up approvals') : t('Connect an assistant')} />
              {showSetup ? <Animated.View style={StyleSheet.absoluteFill} exiting={reduced ? undefined : retireSetup}>
                <Action label={t('Connect an assistant')} testID="connect-assistant" busy={opening} onPress={setup} />
              </Animated.View> : assistant.completed && practice ?
                <View style={StyleSheet.absoluteFill}>
                  <Action label={t('Set up approvals')} testID="first-approval" onPress={practice} />
                </View> : unknown && (assistant.unavailable ?
                <View style={StyleSheet.absoluteFill}>
                  <Action secondary testID="retry-assistant" label={t('Retry check')} onPress={assistant.retry} />
                </View> : <AssistantSkeleton />)}
            </View>}
          </View>}
          {!!data.attention.length && data.activity && <Section>
            <Row id="open-activity" title={t('Recent activity')} onPress={activity}
              icon={<Mark name={{ ios: 'clock.arrow.circlepath', android: 'history' }} />} />
          </Section>}
        </>}
      </View>
    </SkyScrollView>
    {selection.notice && !selection.active && <ResultToast {...selection.notice} dismiss={selection.dismiss} />}
    {selection.active && <SelectionBar {...batch} data={data} selection={selection} />}
    </>
  );
}

const s = StyleSheet.create({
  content: { flexGrow: 1, width: '100%', maxWidth: 600, alignSelf: 'center', gap: space[24] },
  head: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  caption: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
  help: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 296, marginBottom: 8 },
  clear: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[16], paddingBottom: 84 },
  // Keep the title and activity shortcut anchored. The last slot flows
  // into the bottom margin when an assistant is already connected.
  assistantSlot: { width: '100%', maxWidth: 320 },
  gear: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
