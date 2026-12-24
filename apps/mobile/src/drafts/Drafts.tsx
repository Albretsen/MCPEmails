import { useIsFocused } from '@react-navigation/native';
import { type ReactElement, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, RefreshControl, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { useVerification } from '../approval/useVerification';
import { ResultToast } from '../attention/DecisionToast';
import { SkyScrollView } from '../attention/SkyScrollView';
import { feedback, panel, useAttention } from '../attention/theme';
import { useFresh } from '../automations/Provider';
import { t } from '../i18n/index.ts';
import { Mark, Row, Section } from '../settings/Rows';
import { usePullRefresh } from '../settings/usePullRefresh';
import { Action, ErrorText } from '../ui/Air';
import { Field } from '../ui/Field';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import type { Listed, Ref } from './contract.ts';
import { useDrafts } from './Provider';
import { keyOf } from './store.ts';
import { byDay, clock, discardResult, subjectOf } from './words.ts';

export const discardWords = () => ({
  incomplete: t('Verification incomplete. Nothing was changed.'), interrupted: t('Verification interrupted. Nothing was changed.'),
  uncertain: t('Interrupted. Check your drafts for what was changed.'), failed: t('Couldn’t discard the draft. Try again.'),
});

function Message({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  const air = useAttention();
  return <View style={s.empty}>
    <Mark name={{ ios: 'square.and.pencil', android: 'edit_note' }} />
    <Text accessibilityRole="header" style={[s.emptyTitle, { color: air.ink }]}>{title}</Text>
    {detail && <Text style={[s.detail, { color: air.body, textAlign: 'center' }]}>{detail}</Text>}
    {children}
  </View>;
}

function Search() {
  const { store } = useDrafts();
  const air = useAttention();
  const [text, setText] = useState('');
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

function DraftRow({ row, first, last, checked, press, hold }: {
  row: Listed; first: boolean; last: boolean; checked?: boolean; press: () => void; hold?: () => void;
}) {
  const air = useAttention();
  // At the largest text sizes nothing is cut off, and the time gets its own line.
  const large = useWindowDimensions().fontScale > 1.55;
  const lines = large ? undefined : 1;
  const time = <Text style={[s.time, { color: air.muted }]}>{clock(row.writtenAt)}</Text>;
  return <View style={[panel, { backgroundColor: air.paper }, !first && s.joinTop, !last && s.joinBottom]}>
    {!first && <View style={[s.divider, { backgroundColor: air.line }]} />}
    <Touch testID={'draft-row-' + row.id} accessibilityRole={checked === undefined ? 'button' : 'checkbox'} accessibilityState={checked === undefined ? {} : { checked }}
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
        {!!row.preview && <Text numberOfLines={large ? 3 : 1} style={[s.detail, { color: air.muted }]}>{row.preview}</Text>}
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
  return { active, selected, toggle, reset, start: () => setKeys([]), all: () => setKeys(rows.map(keyOf)), none: () => setKeys([]) };
}

function DiscardBar({ selected, cancel, done }: { selected: Listed[]; cancel: () => void; done: (result: ReturnType<typeof discardResult>) => void }) {
  const { store, verifyDecisions } = useDrafts();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const [asking, ask] = useState(false);
  const count = selected.length;
  const { verify, busy, error } = useVerification({ id: 'drafts' + selected.map(keyOf).join(), revision: 0, simulation: false }, discardWords());
  const close = useCallback(() => ask(false), []);
  const title = count === 1 ? t('Discard this draft?') : t('Discard {count} drafts?', { count });
  const label = count === 1 ? t('Discard draft') : t('Discard {count} drafts', { count });
  function discard() {
    ask(false);
    const refs = selected;
    void verify(label, async () => { done(discardResult(await store.discard(refs))); return true; }, verifyDecisions, true);
  }
  return <View style={{ backgroundColor: air.paper, borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line,
    paddingTop: 4, paddingBottom: Math.max(inset.bottom, 12), paddingHorizontal: Math.max(inset.left, inset.right, 20) }}>
    <View style={s.width}>
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" style={[s.link, { color: air.ink }]}>{t('{count} selected', { count })}</Text>
        <Touch testID="drafts-cancel" accessibilityRole="button" disabled={busy} style={s.press} onPress={cancel}>
          <Text style={[s.link, { color: air.blue }]}>{t('Cancel')}</Text>
        </Touch>
      </View>
      {error && <ErrorText message={error} />}
      <Touch testID="drafts-discard" accessibilityRole="button" accessibilityState={{ busy, disabled: !count || busy }} disabled={!count || busy}
        onPress={() => { feedback(); ask(true); }} style={[s.button, { backgroundColor: air.errorWash, opacity: !count || busy ? .5 : 1 }]}>
        {busy && <ActivityIndicator color={air.error} />}
        <Text style={[s.buttonText, { color: air.error }]}>{busy ? t('Discarding…') : count > 1 ? label : t('Discard draft')}</Text>
      </Touch>
    </View>
    {asking && !!count && <DecisionPrompt destructive title={title} action={label} cancel={close} confirm={discard}
      details={[...selected.slice(0, 5).map(subjectOf), ...(count > 5 ? [t('and {count} more', { count: count - 5 })] : [])].join('\n') +
        '\n\n' + t('Discarded drafts move to Trash in your mailbox.')} />}
  </View>;
}

export function Drafts({ open, header, canWrite, selecting, reconnect }: {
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
  const pull = usePullRefresh(refresh, state.refreshing);
  const { drafts, failed, query, stale, cursor, loadingMore, moreFailed } = state;
  const sections = useMemo(() => byDay(drafts ?? []), [drafts]);
  const [notice, report] = useState<{ message: string; ok: boolean }>();
  const dismiss = useCallback(() => report(undefined), []);
  const selection = useSelected(drafts ?? []);
  const { active, selected } = selection;
  // The bar with the choice takes the place of the tab bar.
  useLayoutEffect(() => {
    if (!active) return;
    selecting(true);
    return () => selecting(false);
  }, [active, selecting]);
  const all = selected.length === drafts?.length;
  const control = canWrite && <Touch testID="drafts-select" accessibilityRole="button" style={s.press} onPress={() => {
    feedback();
    dismiss();
    if (!active) selection.start(); else if (all) selection.none(); else selection.all();
  }}>
    <Text style={[s.link, { color: air.blue }]}>{!active ? t('Select') : all ? t('Clear all') : t('Select all')}</Text>
  </Touch>;
  const top = <View style={s.top}>
    {header}
    <Search />
    {drafts && stale && <Section>
      <Row id="drafts-stale" title={t('This may be out of date')} detail={t('Couldn’t check for changes. Tap to try again.')} tone="blue" end={false}
        icon={<Mark name={{ ios: 'wifi.slash', android: 'wifi_off' }} tone="amber" />} onPress={refresh} />
    </Section>}
    {!!failed.length && <Section>
      {failed.map(row => <Row key={row.mailboxId} id={'drafts-failed-' + row.mailboxId} title={row.mailbox} end={false}
        icon={<Mark name={{ ios: 'exclamationmark.triangle', android: 'warning' }} tone="amber" />}
        detail={row.reason === 'reconnect' ? t('Disconnected. Reconnect this inbox to see its drafts.') : t('Couldn’t check this inbox for drafts. Tap to try again.')}
        onPress={() => { if (row.reason !== 'reconnect' || !reconnect(row.mailboxId)) refresh(); }} />)}
    </Section>}
  </View>;
  const nothing = !drafts ? stale
    ? <Message title={t('Couldn’t load your drafts')} detail={t('Check your connection and try again.')}>
      <Action secondary testID="drafts-retry" label={t('Try again')} busy={state.refreshing} onPress={refresh} />
    </Message>
    : <View style={s.empty}><ActivityIndicator accessibilityLabel={t('Loading')} color={air.blue} /></View>
    : query ? <Message title={t('No matching drafts')} detail={cursor ? t('Only your newest drafts were searched.') : undefined} />
      : cursor ? undefined
        // Not known while a mailbox could not be asked. The rows above say so.
        : failed.length ? undefined
          : <Message title={t('No drafts waiting')} detail={t('Emails your assistant saves as drafts show up here until they’re sent.')} />;
  const footer = loadingMore ? <ActivityIndicator style={s.more} accessibilityLabel={t('Loading')} color={air.blue} />
    : moreFailed ? <Touch testID="drafts-more-retry" accessibilityRole="button" style={[s.press, s.more]} onPress={() => void store.more()}>
      <Text style={[s.detail, { color: air.blue, textAlign: 'center' }]}>{t('Couldn’t load more. Tap to try again.')}</Text>
    </Touch>
      : drafts && cursor ? <View style={s.more}>
        <Action secondary testID="drafts-more" label={query ? t('Search older drafts') : t('Show older drafts')} onPress={() => void store.more()} />
      </View> : undefined;
  return <View style={{ flex: 1, backgroundColor: air.page }}>
    <SectionList testID="drafts" sections={sections} stickySectionHeadersEnabled={false} style={{ flex: 1 }}
      refreshControl={active ? undefined : <RefreshControl {...pull} tintColor={air.blue} progressViewOffset={inset.top} />}
      renderScrollComponent={props => <SkyScrollView {...props} page />} contentContainerStyle={{ gap: 0 }}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      keyExtractor={keyOf} extraData={[active, selected]} ListHeaderComponent={top} ListEmptyComponent={nothing} ListFooterComponent={footer}
      // A search asks for more only when told to: it may have to read many drafts to find one.
      onEndReachedThreshold={.6} onEndReached={() => { if (drafts?.length && !query && !moreFailed) void store.more(); }}
      renderSectionHeader={({ section }) => <View style={s.sectionHead}>
        <Text accessibilityRole="header" style={[s.header, { color: air.body }]}>{section.title}</Text>
        {section.key === sections[0]?.key && control}
      </View>}
      renderItem={({ item, index, section }) => <DraftRow row={item} first={!index} last={index === section.data.length - 1}
        checked={active ? selected.includes(item) : undefined} hold={canWrite && !active ? () => { dismiss(); selection.toggle(item); } : undefined}
        press={active ? () => selection.toggle(item) : () => open({ id: item.id, mailboxId: item.mailboxId })} />} />
    {active && <DiscardBar selected={selected} cancel={selection.reset}
      done={result => { report(result); selection.reset(); }} />}
    {notice && !active && <ResultToast message={notice.message} persistent={!notice.ok} dismiss={dismiss} />}
  </View>;
}

const s = StyleSheet.create({
  top: { gap: space[16], marginBottom: 2 },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[8], borderRadius: 24, borderCurve: 'continuous', paddingLeft: 14, minHeight: 46 },
  input: { flex: 1, fontSize: 17, paddingVertical: 10, paddingHorizontal: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 6, marginHorizontal: 4 },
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
  emptyTitle: { fontSize: 21, fontWeight: '700', textAlign: 'center' },
  more: { marginTop: space[20] },
  width: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 4 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  button: { flexDirection: 'row', gap: space[8], alignItems: 'center', justifyContent: 'center', borderRadius: 28, minHeight: 52, padding: 12 },
  buttonText: { fontSize: 17, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
});
