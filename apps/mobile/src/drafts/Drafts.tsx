import { useIsFocused } from '@react-navigation/native';
import { type ComponentRef, memo, type ReactElement, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Keyboard, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { notYou, useVerification } from '../approval/useVerification';
import { Loading } from '../ui/Loading';
import { TabList } from '../ui/TabList';
import { feedback, useAttention } from '../attention/theme';
import { startOfDay } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { ready } from '../message/native';
import { headingAction, Mark, Row, Section, SectionHeading, Unlinked } from '../settings/Rows';
import { Action, ErrorText } from '../ui/Air';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { Field } from '../ui/Field';
import { haptic } from '../ui/haptics';
import { WayBack } from '../ui/Header';
import { MailCard } from '../ui/JoinedCard';
import { MailRow } from '../ui/MailRow';
import { useReducedMotion } from '../ui/Motion';
import { RowActions, type RowAction } from '../ui/RowActions';
import { OVERLAY } from '../ui/scale.ts';
import { SelectionBar, TextLink } from '../ui/Selection';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { useFresh } from '../ui/useFresh';
import { useRetry } from '../ui/useRetry';
import { Sentence, Words } from '../ui/Words';
import type { Listed, Ref } from './contract.ts';
import { useKept } from '../navigation/place';
import { useDrafts, useDraftState } from './Provider';
import { hasOlder, keyOf, listOf } from './store.ts';
import { byDay, rowStatus, subjectOf } from './words.ts';

/** The keyboard is open during a search, so this is right under it. */
function NoMatch({ title, detail }: { title: string; detail?: string }) {
  const air = useAttention();
  return <View style={s.found}>
    <Words beside={64} accessibilityRole="header" style={[s.emptyTitle, { color: air.ink }]}>{title}</Words>
    {detail && <Sentence style={[s.detail, { color: air.body, textAlign: 'center' }]}>{detail}</Sentence>}
  </View>;
}

function Search() {
  const { store } = useDrafts();
  const air = useAttention();
  const [text, setText] = useKept('drafts-search', store.get().query);
  const input = useRef<ComponentRef<typeof Field>>(null);
  useEffect(() => {
    store.find(text);
    // The mailboxes are asked after a pause in the typing.
    const timer = setTimeout(() => store.search(text), text.trim() ? 500 : 0);
    return () => clearTimeout(timer);
  }, [store, text]);
  return <WayBack to="search" label={t('Search drafts')} press={() => input.current?.focus()}>
    <View style={[s.search, { backgroundColor: air.dark ? air.paper : '#0b244514' }]}>
      <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} size={18} tintColor={air.body} />
      <Field ref={input} testID="drafts-search" accessibilityLabel={t('Search drafts')} placeholder={t('Search drafts')} placeholderTextColor={air.body}
        value={text} onChangeText={setText} onSubmitEditing={() => store.search(text)} selectionColor={air.blue}
        autoCapitalize="none" autoCorrect={false} autoComplete="off" returnKeyType="search" maxLength={200} style={[s.input, { color: air.ink }]} />
      {!!text && <Touch testID="drafts-search-clear" accessibilityRole="button" accessibilityLabel={t('Clear search')} style={s.clear}
        onPress={() => { feedback(); setText(''); }}>
        <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel' }} size={18} tintColor={air.muted} />
      </Touch>}
    </View>
  </WayBack>;
}

/** What a row says. A swipe, a menu and a choice are about this, and end when somebody else changes it. */
const wording = ({ subject, to, preview }: Listed) => JSON.stringify([subject, to, preview]);

type Act = (what: 'send' | 'discard', rows: Listed[]) => Promise<boolean>;
/** Sends or discards what the rows say, after Face ID for whoever asked for that. False: nothing happened. */
function useAct() {
  const { store, outbox, verifyDecisions } = useDrafts();
  const { verify, busy, error } = useVerification({ id: 'drafts', revision: 0, simulation: false }, notYou());
  const act: Act = async (what, rows) => {
    const go = () => { outbox[what](rows.map(draft => ({ draft }))); return true; };
    if (!verifyDecisions) return go();
    let done = false;
    const count = rows.length;
    await verify(what === 'discard' ? count > 1 ? t('Discard {count}', { count }) : t('Discard')
      : store.sendable(rows[0]) === 'held' ? t('Ask for approval') : count > 1 ? t('Send {count}', { count }) : t('Send'), async () => done = go());
    return done;
  };
  return { act, busy, error };
}

type RowProps = {
  row: Listed;
  /** Of `row` (store.ts). It changes with everything this shows. */
  face: string;
  index: number; last: boolean;
  /** Named when there is more than one. */
  mailbox: boolean;
  canWrite: boolean;
  /** Always the same ones. */
  on: { open: (row: Listed) => void; toggle: (row: Listed) => void; act: Act };
  /** While drafts are being selected. */
  checked?: boolean;
};
/** One draft. Drawn again when something about it changes, not whenever the list or another draft does. */
const DraftRow = memo(function DraftRow({ row, index, last, mailbox, canWrite, checked, on }: RowProps) {
  const { store } = useDrafts();
  const state = store.get();
  const { act } = on;
  const open = () => on.open(row), toggle = () => on.toggle(row);
  const copy = store.copy(row);
  const ready = canWrite && store.sendable(row);
  const look: RowAction = { id: 'open', label: t('Open'), icon: { ios: 'envelope.open', android: 'drafts' }, stays: true, press: open };
  // Without a recipient, or with a send that nobody could confirm, somebody has to open it first.
  const lead: RowAction = !ready ? look : { id: 'send', label: ready === 'held' ? t('Ask for approval') : t('Send'), icon: { ios: 'paperplane', android: 'send' },
    kind: 'main', press: () => act('send', [row]) };
  const trail: RowAction | undefined = canWrite && copy?.canDiscard !== false ? { id: 'discard', label: t('Discard'), icon: { ios: 'trash', android: 'delete' },
    kind: 'destructive', press: () => act('discard', [row]) } : undefined;
  const choose: RowAction = { id: 'select', label: t('Select'), icon: { ios: 'checkmark.circle', android: 'check_circle' }, stays: true, press: toggle };
  const menu = [lead, ...(ready ? [look] : []), ...(canWrite ? [choose] : []), ...(trail ? [trail] : [])];
  return <MailCard first={!index} last={last}>
    <RowActions key={wording(row)} id={'draft-row-' + row.id} off={checked !== undefined} lead={canWrite ? lead : undefined} trail={trail} menu={menu}>
      <MailRow index={index} id={'draft-row-' + row.id} subject={subjectOf(row)} time={row.writtenAt} to={copy ? [...copy.to, ...copy.cc, ...copy.bcc] : row.to}
        files={copy?.attachments.length} status={rowStatus(state.sends.get(keyOf(row))?.result, store.doubtful(row))} preview={row.preview || undefined}
        inbox={mailbox ? row.mailbox : undefined} checked={checked} press={checked === undefined ? open : toggle} />
    </RowActions>
  </MailCard>;
}, (before, now) => (Object.keys(now) as (keyof RowProps)[]).every(name => name === 'row' || before[name] === now[name]));

function useSelected(rows: Listed[]) {
  const { store } = useDrafts();
  const focused = useIsFocused();
  const [keys, setKeys] = useState<string[]>();
  const nameOf = (row: Listed) => store.nameOf(row) + wording(row);
  const selected = rows.filter(row => keys?.includes(nameOf(row)));
  const active = !!keys && focused && rows.length > 0;
  const reset = useCallback(() => setKeys(undefined), []);
  useLayoutEffect(() => { if (keys && !active) reset(); }, [keys, active, reset]);
  useLayoutEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { reset(); return true; });
    const listener = AppState.addEventListener('change', state => { if (state === 'background') reset(); });
    return () => { back.remove(); listener.remove(); };
  }, [active, reset]);
  function toggle(row: Listed) {
    const key = nameOf(row);
    setKeys(old => old?.includes(key) ? old.filter(k => k !== key) : [...old ?? [], key]);
  }
  return { active, selected, toggle, reset, start: () => setKeys([]), all: () => setKeys(rows.map(nameOf)), none: () => setKeys([]), count: rows.length };
}

function ActionBar({ selected, all, close }: { selected: Listed[]; all: ReactNode; close: () => void }) {
  const { store } = useDrafts();
  const air = useAttention();
  const { act, busy, error } = useAct();
  const ready = selected.filter(store.sendable);
  const unread = selected.length - ready.length;
  const removable = selected.filter(row => store.copy(row)?.canDiscard !== false);
  const go = (what: 'send' | 'discard', rows: Listed[]) => {
    haptic.press();
    void act(what, rows).then(done => { if (done) close(); });
  };
  // How many it is about is on the button, before the tap.
  const several = selected.length > 1;
  return <SelectionBar id="drafts-cancel" count={selected.length} cancel={close} busy={busy} more={!busy && all}
    buttons={[
      { kind: 'softDanger', testID: 'drafts-discard', disabled: busy || !removable.length, onPress: () => go('discard', removable),
        label: several && removable.length ? t('Discard {count}', { count: removable.length }) : t('Discard') },
      { testID: 'drafts-send', disabled: busy || !ready.length, onPress: () => go('send', ready),
        label: ready.length && ready.every(row => store.sendable(row) === 'held') ? t('Ask for approval')
          : several && ready.length ? t('Send {count}', { count: ready.length }) : t('Send') },
    ]}
    above={!!error && <ErrorText message={error} />}>
    {unread > 0 && <Text testID="drafts-unread" accessibilityLiveRegion="polite" maxFontSizeMultiplier={OVERLAY} style={[s.detail, { color: air.amber }]}>
      {t('{count} must be opened before sending.', { count: unread })}
    </Text>}
  </SelectionBar>;
}

export function Drafts({ open, header, canWrite, selecting, reconnect, mailboxes }: {
  /** How many this person has. */
  mailboxes: number;
  open: (ref: Ref) => void;
  header: ReactElement; // Workspace, title and Settings, as on the other tabs.
  canWrite: boolean;
  selecting: (active: boolean) => void;
  /** Null when this person has nothing to reconnect it with. */
  reconnect: (mailboxId: string) => boolean;
}) {
  const { store } = useDrafts();
  const state = useDraftState();
  const air = useAttention();
  useFresh(useCallback(() => store.visit(), [store]));
  const refresh = useCallback(() => { void store.refresh(); }, [store]);
  // Older pages that are open stay.
  useRetry(!!state.drafts && state.stale, useCallback(() => { void store.refresh(false); }, [store]));
  const { drafts, away, unsaved, failed, query, stale, loadingMore, moreFailed } = state;
  const older = hasOlder(state);
  const rows = useMemo(() => listOf(state) ?? [], [drafts, away, unsaved]);
  // The next morning there may be nothing new to read, and what was Today is Yesterday.
  const today = startOfDay(Date.now());
  const sections = useMemo(() => byDay(rows), [rows, today]);
  const selection = useSelected(rows);
  const { active, selected } = selection;
  const { act } = useAct();
  const latest = useRef({ open, act, toggle: selection.toggle });
  useLayoutEffect(() => { latest.current = { open, act, toggle: selection.toggle }; });
  const [on] = useState((): RowProps['on'] => ({
    open({ id, mailboxId }) {
      // iOS would bring it back over what was found, when somebody returns from the draft.
      Keyboard.dismiss();
      latest.current.open({ id, mailboxId });
    },
    toggle: row => latest.current.toggle(row),
    act: (what, rows) => latest.current.act(what, rows),
  }));
  const some = !!rows.length;
  useEffect(() => { if (some) ready(); }, [some]);
  const reduced = useReducedMotion();
  // The empty page comes in once the last draft has left. Not when there was none to begin with.
  const had = useRef(false);
  had.current ||= !!rows.length;
  // The bar with the choice takes the place of the tab bar.
  useLayoutEffect(() => {
    if (!active) return;
    selecting(true);
    // The bar is at the bottom, where the keyboard of a search is.
    Keyboard.dismiss();
    return () => selecting(false);
  }, [active, selecting]);
  const everything = selected.length === selection.count;
  const control = canWrite && !active && <TextLink id="drafts-select" style={headingAction} label={t('Select')} onPress={() => { feedback(); selection.start(); }} />;
  // In the bar, not beside a day: it takes the loaded drafts of every day.
  const all = <TextLink bar id="drafts-select-all" label={everything ? t('Clear all') : t('Select all {count}', { count: selection.count })}
    onPress={() => { feedback(); if (everything) selection.none(); else selection.all(); }} />;
  const top = <View style={s.top}>
    {header}
    <Search />
    {!!failed.length && <Section>
      {failed.map(row => <Row key={row.mailboxId} id={'drafts-failed-' + row.mailboxId} title={row.mailbox} end={false}
        icon={row.reason === 'reconnect' ? <Unlinked /> : <Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" />}
        detail={row.reason === 'reconnect' ? t('Disconnected. Reconnect this inbox to see its drafts.') : t('Couldn’t check this inbox for drafts. Tap to try again.')}
        onPress={() => { if (row.reason !== 'reconnect' || !reconnect(row.mailboxId)) refresh(); }} />)}
    </Section>}
  </View>;
  const nothing = !drafts ? stale
    ? <LoadProblem id="drafts-retry" title={t('Couldn’t load your drafts')} busy={state.refreshing} retry={refresh} />
    : <Loading />
    : query ? <NoMatch title={t('No matching drafts')} detail={older ? t('Only your newest drafts were searched.') : undefined} />
      : older ? undefined
        // Not known while a mailbox could not be asked. The rows above say so.
        : failed.length ? undefined
          : <Animated.View entering={had.current && !reduced ? FadeIn.duration(300).delay(160) : undefined} style={{ flexGrow: 1 }}>
            <Centered icon={{ ios: 'square.and.pencil', android: 'edit_note' }} title={t('No drafts')} detail={t('Emails your assistant saves as drafts show up here until they’re sent.')} />
          </Animated.View>;
  const footer = loadingMore ? <ActivityIndicator style={s.more} accessibilityLabel={t('Loading')} color={air.blue} />
    : moreFailed ? <Touch testID="drafts-more-retry" accessibilityRole="button" style={[s.press, s.more]} onPress={() => void store.more()}>
      <Text style={[s.detail, { color: air.blue, textAlign: 'center' }]}>{t('Couldn’t load more. Tap to try again.')}</Text>
    </Touch>
      : drafts && older ? <View style={s.more}>
        <Action secondary testID="drafts-more" label={query ? t('Search older drafts') : t('Show older drafts')} onPress={() => void store.more()} />
      </View> : undefined;
  // Not collapsable: the tab bar looks for the list in here, to scroll it up when the open tab is tapped.
  return <View collapsable={false} style={{ flex: 1, backgroundColor: air.page }}>
    <TabList testID="drafts" sections={sections} style={{ flex: 1 }} refresh={refresh} refreshing={state.refreshing} failed={stale} paused={active}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      keyExtractor={store.nameOf} ListHeaderComponent={top} ListEmptyComponent={nothing} ListFooterComponent={footer}
      // A search asks for more only when told to: it may have to read many drafts to find one.
      onEndReachedThreshold={.6} onEndReached={() => { if (drafts?.length && !query && !moreFailed) void store.more(); }}
      renderSectionHeader={({ section }) => <SectionHeading apart title={section.title} action={section.key === sections[0]?.key && control} />}
      renderItem={({ item, index, section }) => <DraftRow row={item} face={store.face(item)} index={index} last={index === section.data.length - 1}
        mailbox={mailboxes > 1} canWrite={canWrite} checked={active ? selected.includes(item) : undefined} on={on} />} />
    {active && <ActionBar selected={selected} all={all} close={selection.reset} />}
  </View>;
}

const s = StyleSheet.create({
  top: { gap: space[16] },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[8], borderRadius: 24, borderCurve: 'continuous', paddingLeft: 14, minHeight: 46 },
  input: { flex: 1, fontSize: 17, paddingVertical: 10, paddingHorizontal: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  press: { minHeight: 44, justifyContent: 'center' },
  detail: { fontSize: 15, lineHeight: 21 },
  found: { alignItems: 'center', gap: space[12], paddingHorizontal: space[12], paddingTop: space[24] },
  emptyTitle: { fontSize: 21, fontWeight: '700', textAlign: 'center' },
  more: { marginTop: space[20] },
});
