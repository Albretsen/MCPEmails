import { ResultToast } from '../attention/DecisionToast';
import { SelectionBar, useSelection, type BatchProps } from './Selection';
import { t } from '../i18n/index.ts';
import type { useAuth } from '../auth/useAuth';
import { useAssistantStatus } from '../onboarding/useAssistantStatus';
import Animated, { Easing, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useReducedMotion } from '../ui/Motion';
import { attentionSubject, emptyFeed, type inboxAccess } from './feedState';
import { usePullRefresh } from './usePullRefresh';
import { LoadProblem } from '../ui/LoadProblem';
import { SymbolView } from '../ui/Symbol';
import { Waiting } from '../ui/Waiting';
import { useEffect, useLayoutEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SkyScrollView } from '../attention/SkyScrollView';
import { useAttention } from '../attention/theme';
import { Action, ActionFootprint } from '../ui/Air';
import { TabHeader } from '../navigation/TabHeader';
import { space } from '../ui/Touch';
import type { AppData, AttentionItem } from './contract';
import { Mark, Row, Section } from './Rows';
import { RatingMoment } from '../rating/RatingMoment';
import { CaughtUpSky } from '../attention/Home';
import { AskCard, useAskFirst, type AskStore } from './AskFirst';

export function ItemIcon({ kind, subject, senderWarning }: Pick<AttentionItem, 'kind' | 'subject' | 'senderWarning'>) {
  return senderWarning ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" /> : kind === 'approval' ? <Mark name={{ ios: 'paperplane', android: 'send' }} />
    : kind === 'failed' ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone={subject === 'Check send status' ? 'amber' : 'error'} />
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

export function Feed({ data, settings, selecting, open, refresh, refreshing, stale, connect, setup, opening, assistantAuth, practice, access, askFirst, ...batch }: BatchProps & {
  askFirst: { store: AskStore; environment: string; open: () => void };
  access?: ReturnType<typeof inboxAccess>;
  practice?: () => void;
  opening?: boolean;
  assistantAuth?: ReturnType<typeof useAuth>;
  setup?: () => void;
  connect?: () => void;
  data: AppData; settings: () => void; selecting: (active: boolean) => void; open: (item: AttentionItem) => void;
  refresh: () => void; refreshing: boolean; stale: boolean;
}) {
  const air = useAttention();
  const empty = emptyFeed(data.mailboxes);
  const check = !stale && !data.attention.length && empty.connected && setup;
  const assistant = useAssistantStatus(check ? assistantAuth : undefined, data.workspaceId, 'home');
  const reduced = useReducedMotion();
  // Live access can be revoked. Only the onboarding milestone controls
  // this one-time suggestion, never a previous disconnected status.
  const showSetup = assistant.completed === false;
  const unknown = assistant.completed === undefined;
  // Without an assistant nothing can be sent yet. Connecting one comes first.
  const ask = useAskFirst({ ...askFirst, ready: empty.connected && (!setup || assistant.completed === true) });
  const pull = usePullRefresh(() => { assistant.retry(); refresh(); }, refreshing);
  const selection = useSelection(data, stale);
  // The decision bar takes the place of the tab bar.
  useLayoutEffect(() => {
    if (!selection.active) return;
    selecting(true);
    return () => selecting(false);
  }, [selection.active, selecting]);
  const blocks = [
    [t('For approval'), data.attention.filter(item => item.kind === 'approval')],
    [t('Needs a fix'), data.attention.filter(item => item.kind !== 'approval')],
  ] as const;
  return (
    <>
    <SkyScrollView testID="home" page refresh={{ ...pull, failed: stale }}>
        <View style={{ gap: 8 }}>
          <TabHeader data={data} title={t('Attention')} settings={settings} />
          <Waiting start shown={stale && !!data.attention.length} />
        </View>
        {stale && !data.attention.length ? <LoadProblem id="retry-attention" title={t('Couldn’t check for new requests.')}
          busy={refreshing} retry={refresh} /> : <>
          {blocks.map(([label, items], group) => items.length ? <Section label={label} key={label} action={!group && selection.control}>
            {items.map((item, index) => {
              const mailbox = data.mailboxes.find(box => box.id === item.mailboxId);
              const selectable = selection.available.includes(item);
              const choosing = selection.active && selectable;
              const checked = selection.selected.includes(item);
              const toggle = () => selection.toggle(item);
              return <Row key={item.id} icon={choosing
                ? <View style={{ width: 28, alignItems: 'center' }}>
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
          {!data.attention.length && <View style={[s.clear, ask.card && { paddingBottom: 0 }]}>
            <RatingMoment data={data} live={!!assistantAuth} locks={!!assistantAuth?.lockEnabled} busy={!!opening || refreshing} />
            {empty.connected ? <CaughtUpSky /> : <SymbolView name={empty.icon} size={48} tintColor={air.blue} />}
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
            {empty.connected && setup && !ask.card && <View style={s.assistantSlot}>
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
          {ask.card && <AskCard store={askFirst.store} card={ask.card} hide={ask.hide} keep={ask.keep} open={askFirst.open} />}
        </>}
    </SkyScrollView>
    {selection.notice && !selection.active && <ResultToast {...selection.notice} dismiss={selection.dismiss} />}
    {selection.active && <SelectionBar {...batch} data={data} selection={selection} />}
    </>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
  help: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 296, marginBottom: 8 },
  clear: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[16], paddingBottom: 84 },
  // Keep the title anchored. The last slot flows
  // into the bottom margin when an assistant is already connected.
  assistantSlot: { width: '100%', maxWidth: 320 },
});
