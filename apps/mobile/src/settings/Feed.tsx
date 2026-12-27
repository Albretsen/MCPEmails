import { SelectionBar, useSelection } from './Selection';
import { t } from '../i18n/index.ts';
import { useUnsaved } from '../approval/unsaved';
import type { useAuth } from '../auth/useAuth';
import { useAssistantStatus } from '../onboarding/useAssistantStatus';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useReducedMotion } from '../ui/Motion';
import { attentionSubject, emptyFeed, type inboxAccess } from './feedState';
import { type Act, attentionGroups, closing, rowActs, rowSays } from './attentionRows.ts';
import { selectionKey } from './batch.ts';
import { useDecide } from './decisions';
import { LoadProblem } from '../ui/LoadProblem';
import { SymbolView } from '../ui/Symbol';
import { type ComponentProps, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, type ListViewToken, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { Action, ActionFootprint } from '../ui/Air';
import { isLow } from '../ui/bars.ts';
import { TabHeader } from '../navigation/TabHeader';
import { space } from '../ui/Touch';
import type { AppData, AttentionItem } from './contract';
import type { Store } from './presentation';
import { Mark, SectionHeading, Unlinked } from './Rows';
import { RatingMoment } from '../rating/RatingMoment';
import { AskCard, useAskFirst } from './AskFirst';
import { MailCard } from '../ui/JoinedCard';
import { MailRow } from '../ui/MailRow';
import { firstWords } from '../ui/recipients.ts';
import { RowActions, type RowAction } from '../ui/RowActions';
import { TabList } from '../ui/TabList';
import { useNow } from '../ui/useNow';
import { Sentence, Words } from '../ui/Words';

export function ItemIcon({ kind, subject, senderWarning }: Pick<AttentionItem, 'kind' | 'subject' | 'senderWarning'>) {
  return senderWarning ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" /> : kind === 'approval' ? <Mark name={{ ios: 'paperplane', android: 'send' }} />
    : kind === 'failed' ? <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone={subject === 'Check send status' ? 'amber' : 'error'} />
      : <Unlinked />;
}

function AssistantSkeleton() {
  const air = useAttention();
  const [visible, show] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => show(true), 200);
    return () => clearTimeout(timer);
  }, []);
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={t('Checking your assistants…')}
    testID="assistant-loading" style={[StyleSheet.absoluteFill, { borderRadius: 100, backgroundColor: air.line, opacity: visible ? .65 : 0 }]} />;
}

/** A row is in sight with half of it. */
const half = { itemVisiblePercentThreshold: 50 };
const retireSetup = FadeOut.duration(230).easing(Easing.inOut(Easing.quad)).reduceMotion(ReduceMotion.System);

type Open = (item: AttentionItem, edit?: boolean) => void;

type RowProps = {
  item: AttentionItem; id: string; index: number; last: boolean;
  says: ReturnType<typeof rowSays> & ReturnType<typeof rowActs>;
  selecting: boolean; checked: boolean; selectable: boolean; toggle: (item: AttentionItem) => void; open: Open;
};
const sameRow = ({ says: said, ...before }: RowProps, { says, ...now }: RowProps) =>
  (Object.keys(now) as (keyof typeof now)[]).every(key => before[key] === now[key]) && JSON.stringify(said) === JSON.stringify(says);

/** A request, or something that needs a fix. Drawn again when something about it changes, not every time the clock is looked at. */
const AttentionRow = memo(function AttentionRow({ item, id, says, index, last, selecting, checked, selectable, toggle, open }: RowProps) {
  const decide = useDecide();
  const { draft, kind } = item;
  const { files, check, expires, inbox, about, lead, trail, menu } = says;
  const request = kind === 'approval';
  const everyone = [...item.recipients, ...draft?.cc ?? [], ...draft?.bcc ?? []];
  // What they are about is the item in this row, so a newer version is never decided unseen.
  const actions: Record<Act, RowAction> = {
    approve: { id: 'approve', label: draft?.sendAt ? t('Approve schedule') : t('Approve & send'), icon: { ios: 'checkmark', android: 'check' }, kind: 'main', press: () => decide([item], 'approve') },
    reject: { id: 'reject', label: t('Reject'), icon: { ios: 'xmark', android: 'close' }, kind: 'destructive', press: () => decide([item], 'reject') },
    edit: { id: 'edit', label: t('Edit'), icon: { ios: 'pencil', android: 'edit' }, stays: true, press: () => open(item, true) },
    select: { id: 'select', label: t('Select'), icon: { ios: 'checkmark.circle', android: 'check_circle' }, stays: true, press: () => toggle(item) },
    open: { id: 'open', label: t('Open'), icon: { ios: 'envelope.open', android: 'drafts' }, stays: true, press: () => open(item) },
    reconnect: { id: 'reconnect', label: t('Reconnect'), icon: { ios: 'link', android: 'link' }, stays: true, press: () => open(item) },
  };
  const mail: Partial<ComponentProps<typeof MailRow>> = request ? {
    dated: true, time: item.createdAt, to: everyone.length ? everyone : undefined, files, scheduled: draft?.sendAt, expires, source: item.assistant,
    ...(check ? { status: { text: check, tone: 'amber' } } : { preview: firstWords(item.edit?.body ?? draft?.body) }),
  } : { icon: <ItemIcon {...item} />, preview: about };
  return <MailCard first={!index} last={last}>
    <RowActions key={selectionKey(item)} id={id} off={selecting} menu={menu.map(act => actions[act])} trail={trail && actions[trail]}
      lead={lead === 'approve' ? { ...actions.approve, label: t('Approve') } : lead && actions[lead]}>
      <MailRow {...mail} index={index} id={id} subject={attentionSubject(item).trim() || t('No subject')} inbox={inbox}
        checked={selecting && request ? checked : undefined} disabled={selecting && !selectable} press={selecting ? () => toggle(item) : () => open(item)} />
    </RowActions>
  </MailCard>;
}, sameRow);

export function Feed({ data, settings, selecting, open, refresh, refreshing, stale, unsure, sees, connect, setup, opening, assistantAuth, practice, access, askFirst }: {
  askFirst: { store: Store; environment: string; open: () => void };
  access?: ReturnType<typeof inboxAccess>;
  practice?: () => void;
  opening?: boolean;
  assistantAuth?: ReturnType<typeof useAuth>;
  setup?: () => void;
  connect?: () => void;
  data: AppData; settings: () => void; selecting: (active: boolean) => void;
  /** `edit`: with the text field open. */
  open: Open;
  refresh: () => void; refreshing: boolean; stale: boolean;
  /** Nobody could look for a while. An empty list then says nothing. */
  unsure: boolean;
  /** Whether a request that comes now is in sight: the list is at its first row, or empty. */
  sees: (top: boolean) => void;
}) {
  const air = useAttention();
  // Every second while one is about to run out, so that it says so when it does.
  const now = useNow(closing(data.attention) ? 1000 : undefined);
  const empty = emptyFeed(data.mailboxes);
  const check = !unsure && !data.attention.length && empty.connected && setup;
  const assistant = useAssistantStatus(check ? assistantAuth : undefined, data.workspaceId, 'home');
  const reduced = useReducedMotion();
  const low = isLow(useWindowDimensions().height);
  // Live access can be revoked. Only the onboarding milestone controls
  // this one-time suggestion, never a previous disconnected status.
  const showSetup = assistant.completed === false;
  const unknown = assistant.completed === undefined;
  // Without an assistant nothing can be sent yet. Connecting one comes first.
  const ask = useAskFirst({ ...askFirst, ready: empty.connected && (!setup || assistant.completed === true) });
  const typed = useUnsaved();
  const selection = useSelection(data, stale);
  const latest = useRef(open);
  useLayoutEffect(() => { latest.current = open; });
  const press = useCallback<Open>((...asked) => latest.current(...asked), []);
  // The decision bar takes the place of the tab bar.
  useLayoutEffect(() => {
    if (!selection.active) return;
    selecting(true);
    return () => selecting(false);
  }, [selection.active, selecting]);
  const sections = useMemo(() => attentionGroups(data.attention), [data.attention]);
  const top = useRef({ sees, key: sections[0]?.key });
  useLayoutEffect(() => { top.current = { sees, key: sections[0]?.key }; });
  // The list wants the same function every time.
  const [look] = useState(() => ({ viewableItems }: { viewableItems: ListViewToken[] }) =>
    top.current.sees(viewableItems.some(({ index, section }) => index === 0 && section.key === top.current.key)));
  const nothing = !sections.length;
  useEffect(() => { if (nothing) top.current.sees(true); }, [nothing]);
  // The sky comes in once the last request has left. Not when there was none to begin with.
  const had = useRef(false);
  had.current ||= !!data.attention.length;
  const clear = <View style={{ flexGrow: 1, gap: space[24], paddingTop: space[24] }}>
    <Animated.View entering={had.current && !reduced ? FadeIn.duration(300).delay(160) : undefined} style={[s.clear, low && { paddingBottom: space[20] }, ask.card && { paddingBottom: 0 }]}>
      <RatingMoment data={data} live={!!assistantAuth} locks={!!assistantAuth?.lockEnabled} busy={!!opening || refreshing} />
      {!empty.connected && <SymbolView name={empty.icon} size={48} tintColor={air.blue} />}
      <Words beside={40} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{empty.title}</Words>
      {!empty.connected && access === 'restricted' &&
        <Sentence style={[s.help, { color: air.body }]}>{t('Ask a workspace owner or admin to connect an inbox.')}</Sentence>}
      {!empty.connected && access === 'unknown' &&
        <Action secondary label={t('Check again')} testID="retry-inbox-access" onPress={refresh} />}
      {!empty.connected && connect && <>
        <Sentence style={[s.help, { color: air.body }]}>{t('Review emails from your assistant here before they’re sent.')}</Sentence>
        <Action label={t('Connect an inbox')} testID="connect-inbox" busy={opening} onPress={connect} />
      </>}
      {empty.connected && setup && !ask.card && <View style={s.assistantSlot}>
        <ActionFootprint label={assistant.completed && practice ? t('Set up approvals') : t('Connect an assistant')} />
        {showSetup ? <Animated.View style={StyleSheet.absoluteFill} exiting={reduced ? undefined : retireSetup}>
          <Action label={t('Connect an assistant')} testID="connect-assistant" busy={opening} onPress={setup} />
        </Animated.View> : assistant.completed && practice ?
          <View style={StyleSheet.absoluteFill}>
            <Action label={t('Set up approvals')} testID="first-approval" onPress={practice} />
          </View> : unknown && !assistant.unavailable && <AssistantSkeleton />}
      </View>}
    </Animated.View>
    {ask.card && <AskCard store={askFirst.store} card={ask.card} hide={ask.hide} keep={ask.keep} open={askFirst.open} />}
  </View>;
  // Not collapsable: the tab bar looks for the list in here, to scroll it up when the open tab is tapped.
  return <View collapsable={false} style={{ flex: 1, backgroundColor: air.page }}>
    <TabList testID="home" style={{ flex: 1 }} sections={sections} keyExtractor={item => item.id} extraData={[now, data, selection.active, selection.selected]}
      refresh={() => { assistant.retry(); refresh(); }} refreshing={refreshing} failed={stale} paused={selection.active}
      onViewableItemsChanged={look} viewabilityConfig={half}
      ListHeaderComponent={<TabHeader data={data} title={t('Attention')} settings={settings} />}
      ListEmptyComponent={unsure ? <LoadProblem id="retry-attention" title={t('Couldn’t check for new requests.')} busy={refreshing} retry={refresh} /> : clear}
      renderSectionHeader={({ section }) => section.key === 'approval' ? <SectionHeading apart title={t('Waiting for approval')} action={selection.control} />
        : <SectionHeading apart title={t('Needs a fix')} />}
      renderItem={({ item, index, section }) => <AttentionRow item={item} id={'attention-' + item.kind + '-' + index}
        says={{ ...rowSays(item, data, now), ...rowActs(item, data, typed, now) }} index={index} last={index === section.data.length - 1}
        selecting={selection.active} checked={selection.selected.includes(item)} selectable={selection.available.includes(item)}
        toggle={selection.toggle} open={press} />} />
    {selection.active && <SelectionBar selection={selection} />}
  </View>;
}

const s = StyleSheet.create({
  title: { fontSize: 25, fontWeight: '700', letterSpacing: -1.1, textAlign: 'center' },
  help: { fontSize: 17, lineHeight: 24, textAlign: 'center', maxWidth: 296, marginBottom: 8 },
  clear: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: space[16], paddingBottom: 12 },
  // Keep the title anchored. The last slot flows
  // into the bottom margin when an assistant is already connected.
  assistantSlot: { width: '100%', maxWidth: 320 },
});
