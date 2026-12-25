import { useIsFocused } from '@react-navigation/native';
import { type ReactElement, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Keyboard, Platform, RefreshControl, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { useVerification } from '../approval/useVerification';
import { SkyScrollView } from '../attention/SkyScrollView';
import { feedback, panel, useAttention } from '../attention/theme';
import { useFresh } from '../automations/Provider';
import { t } from '../i18n/index.ts';
import { Mark, Row, Section } from '../settings/Rows';
import { usePullRefresh } from '../settings/usePullRefresh';
import { Action, ErrorText } from '../ui/Air';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { useRetry, Waiting as NoConnection } from '../ui/Waiting';
import { Field } from '../ui/Field';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import type { Listed, Ref } from './contract.ts';
import { useKept } from '../navigation/place';
import { useDrafts } from './Provider';
import { keyOf, type Sent } from './store.ts';
import { byDay, clock, discardResult, discardWarning, rowStatus, subjectOf } from './words.ts';

export const discardWords = () => ({
  incomplete: t('Verification incomplete. Nothing was changed.'), interrupted: t('Verification interrupted. Nothing was changed.'),
  failed: t('Couldn’t discard the draft. Try again.'),
});

/** A mailbox can take a while to answer. */
export function Waiting() {
  const air = useAttention();
  const [slow, setSlow] = useState(false);
  // The tab is there before it is opened, and nothing is read until then.
  const visible = useIsFocused();
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [visible]);
  return <>
    <ActivityIndicator accessibilityLabel={t('Loading')} color={air.blue} />
    {slow && <Text accessibilityLiveRegion="polite" style={[s.detail, { color: air.body, textAlign: 'center', marginTop: 12 }]}>{t('Taking longer than usual…')}</Text>}
  </>;
}

/** The keyboard is open during a search, so this is right under it. */
function NoMatch({ title, detail }: { title: string; detail?: string }) {
  const air = useAttention();
  return <View style={s.found}>
    <Text accessibilityRole="header" style={[s.emptyTitle, { color: air.ink }]}>{title}</Text>
    {detail && <Text style={[s.detail, { color: air.body, textAlign: 'center' }]}>{detail}</Text>}
  </View>;
}

function Search() {
  const { store, state } = useDrafts();
  const air = useAttention();
  const [text, setText] = useKept('drafts-search', state.query);
  useEffect(() => {
    // Each search asks the mailboxes, so it waits for a pause in the typing.
    const timer = setTimeout(() => store.search(text), text.trim() ? 500 : 0);
    return () => clearTimeout(timer);
  }, [store, text]);
  return <View style={[s.search, { backgroundColor: air.dark ? air.paper : '#0b244514' }]}>
    <SymbolView name={{ ios: 'magnifyingglass', android: 'search' }} size={18} tintColor={air.body} />
    <Field testID="drafts-search" accessibilityLabel={t('Search drafts')} placeholder={t('Search drafts')} placeholderTextColor={air.body}
      value={text} onChangeText={setText} onSubmitEditing={() => store.search(text)} selectionColor={air.blue}
      autoCapitalize="none" autoCorrect={false} autoComplete="off" returnKeyType="search" maxLength={200} style={[s.input, { color: air.ink }]} />
    {!!text && <Touch testID="drafts-search-clear" accessibilityRole="button" accessibilityLabel={t('Clear search')} style={s.clear}
      onPress={() => { feedback(); setText(''); }}>
      <SymbolView name={{ ios: 'xmark.circle.fill', android: 'cancel' }} size={18} tintColor={air.muted} />
    </Touch>}
  </View>;
}

function DraftRow({ row, first, last, checked, press, hold, mailbox, sent, doubt }: {
  /** Named when there is more than one. */
  mailbox: boolean; sent?: Sent; doubt: boolean | null; row: Listed; first: boolean; last: boolean; checked?: boolean; press: () => void; hold?: () => void;
}) {
  const air = useAttention();
  // At the largest text sizes nothing is cut off, and the time gets its own line.
  const large = useWindowDimensions().fontScale > 1.55;
  const lines = large ? undefined : 1;
  const running = !!sent && !sent.result;
  const status = rowStatus(sent, doubt);
  // Amber as in Activity: it may have gone out. Red is for an email that certainly didn’t.
  const unsure = !!doubt || sent?.result?.status === 'uncertain';
  const time = <Text style={[s.time, { color: air.muted }]}>{clock(row.writtenAt)}</Text>;
  return <View style={[panel, { backgroundColor: air.paper }, !first && s.joinTop, !last && s.joinBottom]}>
    {!first && <View style={[s.divider, { backgroundColor: air.line }]} />}
    <Touch testID={'draft-row-' + row.id} accessibilityRole={checked === undefined ? 'button' : 'checkbox'} accessibilityState={checked === undefined ? {} : { checked, disabled: running }} disabled={checked !== undefined && running}
      delayLongPress={400} onLongPress={hold && (() => { feedback(); hold(); })} onPress={() => { feedback(); press(); }} style={s.row}>
      {checked !== undefined && <SymbolView name={checked ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
        : { ios: 'circle', android: 'radio_button_unchecked' }} size={25} tintColor={checked ? air.blue : air.muted} />}
      <View style={s.copy}>
        <View style={s.line}>
          <Text numberOfLines={lines} style={[s.subject, { color: air.ink }]}>{subjectOf(row)}</Text>
          {!large && time}
        </View>
        <Text numberOfLines={lines} style={[s.detail, { color: air.body }]}>
          {row.to.length ? t('To') + ' ' + row.to.join(', ') : t('No recipients yet')}</Text>
        {status && <Text testID={'draft-status-' + row.id} style={[s.detail, { color: running ? air.blue : unsure ? air.amber : air.error, fontWeight: '600' }]}>
          {status}</Text>}
        {!!row.preview && <Text numberOfLines={large ? 3 : 1} style={[s.detail, { color: air.muted }]}>{row.preview}</Text>}
        {mailbox && <Text numberOfLines={lines} style={[s.time, { color: air.muted }]}>{row.mailbox}</Text>}
        {large && time}
      </View>
    </Touch>
  </View>;
}

function useSelected(rows: Listed[]) {
  const focused = useIsFocused();
  const [keys, setKeys] = useState<string[]>();
  const selected = rows.filter(row => keys?.includes(keyOf(row)));
  const active = !!keys && focused && rows.length > 0;
  const reset = useCallback(() => setKeys(undefined), []);
  useLayoutEffect(() => { if (keys && !active) reset(); }, [keys, active, reset]);
  useLayoutEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { reset(); return true; });
    const listener = AppState.addEventListener('change', state => { if (state === 'background') reset(); });
    return () => { back.remove(); listener.remove(); };
  }, [active, reset]);
  function toggle(row: Ref) {
    const key = keyOf(row);
    setKeys(old => old?.includes(key) ? old.filter(k => k !== key) : [...old ?? [], key]);
  }
  return { active, selected, toggle, reset, start: () => setKeys([]), all: () => setKeys(rows.map(keyOf)), none: () => setKeys([]), only: setKeys, count: rows.length };
}

function DiscardBar({ selected, all, cancel, left }: {
  selected: Listed[]; cancel: () => void; all: ReactNode;
  /** These stay selected: they were not discarded. */
  left: (keys: string[]) => void;
}) {
  const { store, verifyDecisions } = useDrafts();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const [asking, ask] = useState(false);
  const count = selected.length;
  const warning = discardWarning(selected.map(store.doubtful));
  const { verify, busy, error } = useVerification({ id: 'drafts', revision: 0, simulation: false }, discardWords());
  const [problem, setProblem] = useState<string>();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const close = useCallback(() => ask(false), []);
  const title = count === 1 ? t('Discard this draft?') : t('Discard {count} drafts?', { count });
  const label = count === 1 ? t('Discard draft') : t('Discard {count} drafts', { count });
  function discard() {
    ask(false);
    const refs = selected;
    setProblem(undefined);
    void verify(label, async () => {
      const results = await store.discard(refs);
      const { ok, message } = discardResult(results);
      const failed = results.filter(row => row.status === 'failed' || row.status === 'refused' || row.status === 'changed');
      if (failed.length && alive.current) {
        setProblem(message);
        left(failed.map(keyOf));
      } else {
        store.notify({ ...(refs.length === 1 ? { subject: refs[0].subject } : {}), message, keep: !ok });
        if (alive.current) cancel();
      }
      return true;
    }, verifyDecisions, true);
  }
  return <View style={{ backgroundColor: air.paper, borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line,
    paddingTop: 4, paddingBottom: Platform.OS === 'android' ? inset.bottom + 12 : Math.max(inset.bottom, 12), paddingHorizontal: Math.max(inset.left, inset.right, 20) }}>
    <View style={s.width}>
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" style={[s.link, { color: air.ink }]}>{t('{count} selected', { count })}</Text>
        {!busy && all}
        <Touch testID="drafts-cancel" accessibilityRole="button" disabled={busy} style={s.press} onPress={cancel}>
          <Text style={[s.link, { color: air.blue, opacity: busy ? .45 : 1 }]}>{t('Cancel')}</Text>
        </Touch>
      </View>
      {(problem ?? error) && <ErrorText message={problem ?? error} />}
      <Touch testID="drafts-discard" accessibilityRole="button" accessibilityState={{ busy, disabled: !count || busy }} disabled={!count || busy}
        onPress={() => { feedback(); ask(true); }} style={[s.button, { backgroundColor: air.errorWash, opacity: !count || busy ? .5 : 1 }]}>
        {busy && <ActivityIndicator color={air.error} />}
        <Text style={[s.buttonText, { color: air.error }]}>{busy ? t('Discarding…') : count > 1 ? label : t('Discard draft')}</Text>
      </Touch>
    </View>
    {asking && !!count && <DecisionPrompt destructive title={title} action={label} cancel={close} confirm={discard}
      email={{ icon: 'bin', subject: subjectOf(selected[0]), detail: [...selected.slice(1, 5).map(subjectOf), ...(count > 5 ? [t('and {count} more', { count: count - 5 })] : []),
        ...(count === 1 && selected[0].to.length ? [t('To') + ' ' + selected[0].to.join(', ')] : [])].join('\n') || undefined }}
      details={(warning ? warning + '\n\n' : '') + t('Discarded drafts move to Trash in your mailbox.')} />}
  </View>;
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
  const { store, state } = useDrafts();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  useFresh(useCallback(() => store.visit(), [store]));
  const refresh = useCallback(() => { void store.refresh(); }, [store]);
  // Older pages that are open stay.
  useRetry(!!state.drafts && state.stale, useCallback(() => { void store.refresh(false); }, [store]));
  const pull = usePullRefresh(refresh, state.refreshing);
  const { drafts, failed, query, stale, cursor, loadingMore, moreFailed } = state;
  const sections = useMemo(() => byDay(drafts ?? []), [drafts]);
  const { sends } = state;
  const selection = useSelected(useMemo(() => (drafts ?? []).filter(row => { const sent = sends.get(keyOf(row)); return !sent || sent.result; }), [drafts, sends]));
  const { active, selected } = selection;
  // The bar with the choice takes the place of the tab bar.
  useLayoutEffect(() => {
    if (!active) return;
    selecting(true);
    // The bar is at the bottom, where the keyboard of a search is.
    Keyboard.dismiss();
    return () => selecting(false);
  }, [active, selecting]);
  const everything = selected.length === selection.count;
  const control = canWrite && !active && <Touch testID="drafts-select" accessibilityRole="button" style={s.press}
    onPress={() => { feedback(); selection.start(); }}>
    <Text style={[s.link, { color: air.blue }]}>{t('Select')}</Text>
  </Touch>;
  // In the bar, not beside a day: it takes the loaded drafts of every day.
  const all = <Touch testID="drafts-select-all" accessibilityRole="button" style={s.press}
    onPress={() => { feedback(); if (everything) selection.none(); else selection.all(); }}>
    <Text style={[s.link, { color: air.blue }]}>{everything ? t('Clear all') : t('Select all {count}', { count: selection.count })}</Text>
  </Touch>;
  const top = <View style={s.top}>
    {header}
    <NoConnection start shown={!!drafts && stale} />
    <Search />
    {!!failed.length && <Section>
      {failed.map(row => <Row key={row.mailboxId} id={'drafts-failed-' + row.mailboxId} title={row.mailbox} end={false}
        icon={<Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" />}
        detail={row.reason === 'reconnect' ? t('Disconnected. Reconnect this mailbox to see its drafts.') : t('Couldn’t check this mailbox for drafts. Tap to try again.')}
        onPress={() => { if (row.reason !== 'reconnect' || !reconnect(row.mailboxId)) refresh(); }} />)}
    </Section>}
  </View>;
  const nothing = !drafts ? stale
    ? <LoadProblem id="drafts-retry" title={t('Couldn’t load your drafts')} busy={state.refreshing} retry={refresh} />
    : <View style={s.empty}><Waiting /></View>
    : query ? <NoMatch title={t('No matching drafts')} detail={cursor ? t('Only your newest drafts were searched.') : undefined} />
      : cursor ? undefined
        // Not known while a mailbox could not be asked. The rows above say so.
        : failed.length ? undefined
          : <Centered icon={{ ios: 'square.and.pencil', android: 'edit_note' }} title={t('No drafts waiting')} detail={t('Emails your assistant saves as drafts show up here until they’re sent.')} />;
  const footer = loadingMore ? <ActivityIndicator style={s.more} accessibilityLabel={t('Loading')} color={air.blue} />
    : moreFailed ? <Touch testID="drafts-more-retry" accessibilityRole="button" style={[s.press, s.more]} onPress={() => void store.more()}>
      <Text style={[s.detail, { color: air.blue, textAlign: 'center' }]}>{t('Couldn’t load more. Tap to try again.')}</Text>
    </Touch>
      : drafts && cursor ? <View style={s.more}>
        <Action secondary testID="drafts-more" label={query ? t('Search older drafts') : t('Show older drafts')} onPress={() => void store.more()} />
      </View> : undefined;
  return <View style={{ flex: 1, backgroundColor: air.page }}>
    <SectionList testID="drafts" sections={sections} stickySectionHeadersEnabled={false} style={{ flex: 1 }}
      // Always there: without it the scroll view starts over, and so do the search and its results.
      refreshControl={<RefreshControl {...pull} enabled={!active} tintColor={air.blue} progressViewOffset={inset.top} />}
      renderScrollComponent={props => <SkyScrollView {...props} page />} contentContainerStyle={{ gap: 0 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      keyExtractor={keyOf} extraData={[active, selected, sends]} ListHeaderComponent={top} ListEmptyComponent={nothing} ListFooterComponent={footer}
      // A search asks for more only when told to: it may have to read many drafts to find one.
      onEndReachedThreshold={.6} onEndReached={() => { if (drafts?.length && !query && !moreFailed) void store.more(); }}
      renderSectionHeader={({ section }) => <View style={s.sectionHead}>
        <Text accessibilityRole="header" style={[s.header, { color: air.body }]}>{section.title}</Text>
        {section.key === sections[0]?.key && control}
      </View>}
      renderItem={({ item, index, section }) => <DraftRow row={item} mailbox={mailboxes > 1} sent={sends.get(keyOf(item))} doubt={store.doubtful(item)} first={!index} last={index === section.data.length - 1}
        checked={active ? selected.includes(item) : undefined} hold={canWrite && !active && (!sends.has(keyOf(item)) || sends.get(keyOf(item))!.result) ? () => selection.toggle(item) : undefined}
        press={active ? () => selection.toggle(item) : () => open({ id: item.id, mailboxId: item.mailboxId })} />} />
    {active && <DiscardBar selected={selected} all={all} cancel={selection.reset} left={selection.only} />}
  </View>;
}

const s = StyleSheet.create({
  top: { gap: space[16], marginBottom: 2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[8], borderRadius: 24, borderCurve: 'continuous', paddingLeft: 14, minHeight: 46 },
  input: { flex: 1, fontSize: 17, paddingVertical: 10, paddingHorizontal: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 6, marginHorizontal: 4 },
  header: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  link: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  press: { minHeight: 44, justifyContent: 'center' },
  joinTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  joinBottom: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: space[16] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12], paddingHorizontal: space[16], paddingVertical: 12 },
  copy: { flex: 1, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  subject: { flex: 1, fontSize: 17, fontWeight: '600', letterSpacing: -.25 },
  time: { fontSize: 14 },
  detail: { fontSize: 15, lineHeight: 21 },
  empty: { flexGrow: 1, minHeight: 280, justifyContent: 'center', alignItems: 'center', gap: space[12], paddingHorizontal: space[12] },
  found: { alignItems: 'center', gap: space[12], paddingHorizontal: space[12], paddingTop: space[24] },
  emptyTitle: { fontSize: 21, fontWeight: '700', textAlign: 'center' },
  more: { marginTop: space[20] },
  width: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 4 },
  bar: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, justifyContent: 'space-between', alignItems: 'center' },
  button: { flexDirection: 'row', gap: space[8], alignItems: 'center', justifyContent: 'center', borderRadius: 28, minHeight: 52, padding: 12 },
  buttonText: { fontSize: 17, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
});
