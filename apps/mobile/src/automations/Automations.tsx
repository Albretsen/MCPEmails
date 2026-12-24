import { t } from '../i18n/index.ts';
import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, RefreshControl, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { showAlert } from '../ui/alert';
import { Switch } from '../ui/Switch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkyScrollView } from '../attention/SkyScrollView';
import { ResultToast } from '../attention/DecisionToast';
import { feedback, panel, useAttention } from '../attention/theme';
import { Mark, Page, Row, Section } from '../settings/Rows';
import { usePullRefresh } from '../settings/usePullRefresh';
import { Action } from '../ui/Air';
import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import type { Automation, Detail, Item, Run } from './contract.ts';
import { AutomationsProvider, useAutomations, useFresh, useStoppedAutomations, useWeb } from './Provider';
import { needsFix, type Opened } from './store.ts';
import { beforeTurningOn, catchUp, checks, explain, explainCause, finds, groupRuns, itemState, moment, problemText, remedy, rowLine, runTitle,
  stateDetail, then } from './words.ts';

export { AutomationsProvider, useStoppedAutomations };

const icons: Record<Automation['action'], SymbolViewProps['name']> = {
  move: { ios: 'folder', android: 'folder' }, label: { ios: 'tag', android: 'label' },
  mark_read: { ios: 'envelope.open', android: 'drafts' }, forward: { ios: 'arrowshape.turn.up.right', android: 'forward' },
  draft_reply: { ios: 'square.and.pencil', android: 'edit_note' }, unknown: { ios: 'bolt', android: 'bolt' },
};
const warning = { ios: 'exclamationmark.triangle', android: 'warning' } as const;

/** The switch every screen shares: its position is the tap until the server answers. */
function useSwitch(row: Automation, onList: boolean) {
  const { store, state } = useAutomations();
  const value = state.pending[row.id] ?? row.state === 'on';
  function change(enabled: boolean) {
    feedback();
    const ask = enabled ? beforeTurningOn(row, onList) : null;
    // The version shown here, even if a newer one arrives while the question is open.
    const turn = () => void store.turn(row.id, enabled, row.version);
    if (!ask) return turn();
    showAlert(t('Turn on “{name}”?', { name: row.name }), ask, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Turn on'), onPress: turn },
    ]);
  }
  return { value, change };
}

// At the largest text sizes nothing is cut off, and a label gets its own line.
const useLarge = () => useWindowDimensions().fontScale > 1.55;

function Toggle({ row, onList = false, disabled }: { row: Automation; onList?: boolean; disabled?: boolean }) {
  const { value, change } = useSwitch(row, onList);
  return <Switch testID={'automation-switch-' + row.id} accessibilityLabel={row.name} value={value} disabled={disabled} onValueChange={change} />;
}

function Problem() {
  const { store, state } = useAutomations();
  const { problem } = state;
  const dismiss = useCallback(() => { if (problem) store.dismiss(problem); }, [store, problem]);
  return problem ? <ResultToast message={problemText(problem)} dismiss={dismiss} /> : null;
}

function Stale({ retry }: { retry: () => void }) {
  return <Section>
    <Row id="automations-stale" title={t('This may be out of date')} detail={t('Couldn’t check for changes. Tap to try again.')} tone="blue" end={false}
      icon={<Mark name={{ ios: 'wifi.slash', android: 'wifi_off' }} tone="amber" />} onPress={retry} />
  </Section>;
}

function Centered({ children }: { children: ReactNode }) {
  return <View style={s.empty}>{children}</View>;
}

function Loading() {
  const air = useAttention();
  return <Centered><ActivityIndicator accessibilityLabel={t('Loading')} color={air.blue} /></Centered>;
}

function Message({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  const air = useAttention();
  return <Centered>
    <Mark name={icons.unknown} />
    <Text accessibilityRole="header" style={[s.emptyTitle, { color: air.ink }]}>{title}</Text>
    {detail && <Text style={[s.note, { color: air.body, textAlign: 'center' }]}>{detail}</Text>}
    {children}
  </Centered>;
}

function AutomationRow({ row, first, last, canManage, open }: {
  row: Automation; first: boolean; last: boolean; canManage: boolean; open: () => void;
}) {
  const air = useAttention();
  const broken = needsFix(row);
  const line = rowLine(row);
  const lines = useLarge() ? undefined : 2;
  // Two controls side by side, not one inside the other: a screen reader
  // reaches the page and the switch separately.
  return <View style={[panel, s.row, { backgroundColor: air.paper }, !first && s.joinTop, !last && s.joinBottom]}>
    {!first && <View style={[s.divider, { backgroundColor: air.line }]} />}
    <Touch testID={'automation-' + row.id} accessibilityRole="button" style={s.main} onPress={() => { feedback(); open(); }}>
      <Mark name={icons[row.action]} tone={broken ? 'amber' : 'blue'} />
      <View style={s.copy}>
        <Text numberOfLines={lines} style={[s.name, { color: air.ink }]}>{row.name}</Text>
        <Text numberOfLines={lines} style={[s.line, { color: air[line.tone] }]}>{line.text}</Text>
      </View>
      {!broken && !canManage && row.state === 'on' && <Text style={[s.line, { color: air.muted }]}>{t('On')}</Text>}
      {(broken || !canManage) && <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={air.muted} />}
    </Touch>
    {!broken && canManage && <View style={s.switch}><Toggle row={row} onList /></View>}
  </View>;
}

export function Automations({ open, header }: {
  open: (id: string) => void;
  header: ReactElement; // Workspace, title and Settings, as on the other tabs.
}) {
  const { store, state } = useAutomations();
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const refresh = useCallback(() => { void store.refresh(); }, [store]);
  useFresh(refresh);
  const pull = usePullRefresh(refresh, state.refreshing);
  const web = useWeb(refresh);
  const { automations, canManage, stale } = state;
  const sections = useMemo(() => [
    { key: 'fix', title: t('Needs a fix'), data: automations?.filter(needsFix) ?? [] },
    { key: 'all', title: t('Your automations'), data: automations?.filter(row => !needsFix(row)) ?? [] },
  ].filter(group => group.data.length), [automations]);
  const failed = web.failed && <Text accessibilityRole="alert" style={[s.note, { color: air.error, marginTop: 12 }]}>
    {t('Couldn’t open this page. Check your connection and retry.')}</Text>;
  return <View style={{ flex: 1, backgroundColor: air.page }}>
    <SectionList testID="automations" sections={sections} stickySectionHeadersEnabled={false}
      refreshControl={<RefreshControl {...pull} tintColor={air.blue} progressViewOffset={inset.top} />}
      renderScrollComponent={props => <SkyScrollView {...props} page />} contentContainerStyle={{ gap: 0 }}
      keyExtractor={row => row.id} extraData={state}
      ListHeaderComponent={<View style={{ gap: 24, marginBottom: 6 }}>{header}{automations && stale && <Stale retry={refresh} />}</View>}
      ListEmptyComponent={!automations ? stale
        ? <Message title={t('Couldn’t load your automations')} detail={t('Check your connection and try again.')}>
          <Action secondary testID="automations-retry" label={t('Try again')} busy={state.refreshing} onPress={refresh} />
        </Message> : <Loading />
        : <Message title={t('No automations yet')}
          detail={t('An automation checks an inbox for the mail you choose, then moves, labels or forwards it, marks it read, or drafts a reply.') + ' ' + (canManage
            ? t('Ask your assistant to set one up, or create one on the web.') : t('Ask a workspace owner or admin to create one.'))}>
          {canManage && <Action testID="automations-create" label={t('Create on the web')} busy={web.opening} onPress={() => void web.open()} />}
          {failed}
        </Message>}
      ListFooterComponent={automations?.length ? <Text style={[s.note, { color: air.muted, marginTop: 9, marginLeft: 4 }]}>
        {canManage ? t('Create and edit in your assistant or on the web.') : t('Only workspace owners and admins can turn automations on or off.')}
      </Text> : undefined}
      renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={[s.header, { color: air.body }]}>{section.title}</Text>}
      renderItem={({ item, index, section }) => <AutomationRow row={item} first={!index} last={index === section.data.length - 1}
        canManage={canManage} open={() => open(item.id)} />} />
    <Problem />
  </View>;
}

function Step({ value, done }: { value: number; done?: boolean }) {
  const air = useAttention();
  if (done) return <Mark name={{ ios: 'checkmark', android: 'check' }} tone="green" />;
  return <View style={[s.number, { backgroundColor: air.wash }]}><Text style={[s.line, { color: air.blue, fontWeight: '600' }]}>{value}</Text></View>;
}

function Facts({ row, canManage }: { row: Detail; canManage: boolean }) {
  const air = useAttention();
  const large = useLarge();
  const facts = [
    [t('Inbox'), row.mailbox.email], [t('Finds'), finds(row.filter)], [t('Then'), then(row)],
    [t('Approval'), row.action !== 'forward' || row.withoutApproval === null ? '' : row.withoutApproval
      ? t('Sends without approval') : canManage ? t('You approve each forward') : t('An owner or admin approves each forward')],
    [t('Checks'), checks(row.intervalMinutes)],
  ];
  return <View style={s.facts}>
    {facts.map(([label, value]) => !!value && <View key={label} accessible style={large ? s.stacked : s.fact}>
      <Text style={[s.line, !large && s.factLabel, { color: air.muted }]}>{label}</Text>
      {/* A long address breaks before the @, not in the middle of a word. */}
      <Text style={[s.line, { color: air.ink }, !large && { flex: 1 }]}>{value.replaceAll('@', '\u200b@')}</Text>
    </View>)}
  </View>;
}

function Fix({ row, canManage, reconnect, web }: { row: Detail; canManage: boolean; reconnect: () => void; web: ReturnType<typeof useWeb> }) {
  const need = remedy(row);
  const blocked = need === 'reconnect' || need === 'ask' || row.mailbox.state === 'unavailable';
  const { email } = row.mailbox;
  const first = need === 'reconnect' ? <Row id="automation-reconnect" title={t('Reconnect the inbox')} tone="blue" onPress={reconnect}
    detail={t('Sign in to {email} again', { email })} icon={<Step value={1} />} />
    : need === 'ask' ? <Row title={t('Reconnect the inbox')} detail={t('Ask a workspace owner to reconnect this mailbox.')} icon={<Step value={1} />} />
      : need === 'reconnected' ? <Row title={t('Inbox connected again')} detail={email} icon={<Step value={1} done />} />
        : need === 'web' ? <Row id="automation-fix-web" title={t('Edit on the web')} tone="blue" disabled={web.opening} onPress={() => void web.open()}
          detail={canManage ? t('Change it, then come back here') : t('Ask a workspace owner or admin to change it.')} icon={<Step value={1} />} /> : null;
  const second = row.state === 'stopped' && <Row id="automation-turn-on" title={t('Turn the automation on')} icon={<Step value={first ? 2 : 1} />}
    disabled={blocked || !canManage}
    detail={!canManage ? t('Ask a workspace owner or admin to do this.') : blocked ? t('Available once the inbox is connected') : undefined}
    end={canManage ? <Toggle row={row} disabled={blocked} /> : undefined} />;
  return <>
    <Section>
      <Row title={row.state === 'stopped' ? row.stoppedAt ? t('Stopped') + ' · ' + moment(row.stoppedAt) : t('Stopped') : t('Not running')}
        detail={explain(row)} icon={<Mark name={warning} tone="amber" />} />
    </Section>
    <Section label={t('How to fix it')} note={row.state === 'stopped' ? canManage ? catchUp(row) : undefined
      : t('It’s still on. If you reconnect before it stops, it carries on by itself.')}>
      {first}{second}
    </Section>
  </>;
}

function History({ id, page, openRun }: { id: string; page: Opened; openRun: (runId: string) => void }) {
  const { store } = useAutomations();
  const { runs, next, loadingMore, moreFailed } = page;
  const groups = useMemo(() => groupRuns(runs), [runs]);
  return <Section label={t('Run history')} note={groups.length ? t('Checks that found no mail aren’t listed.') : undefined}>
    {groups.length ? groups.map(group => <Row key={group.id} id={'automation-run-' + group.id} title={group.title} detail={group.time}
      onPress={() => openRun(group.id)} />) : <Row title={t('No runs yet')} detail={t('Runs appear here once it finds mail.')} />}
    {next && <Row id="automation-runs-more" tone="blue" title={t('Show older runs')} disabled={loadingMore} end={false}
      detail={loadingMore ? t('Loading') : moreFailed ? t('Couldn’t load more. Tap to try again.') : undefined} onPress={() => void store.more(id)} />}
  </Section>;
}

export function AutomationDetail({ id, openRun, openAttention, reconnect, back }: {
  id: string; openRun: (runId: string) => void; openAttention: () => void; back: () => void;
  /** Open the app's reconnect page for this mailbox. False when it can't, and the browser page opens instead. */
  reconnect: (mailboxId: string) => boolean;
}) {
  const { store, state } = useAutomations();
  const air = useAttention();
  const read = useCallback(() => { void store.open(id); }, [store, id]);
  useFresh(read);
  const web = useWeb(read);
  const [pulling, setPulling] = useState(false);
  const refresh = () => {
    setPulling(true);
    void store.open(id).finally(() => setPulling(false));
  };
  const page = state.opened[id];
  if (!page) return <Page><Loading /></Page>;
  if (typeof page !== 'object') return <Page refresh={refresh} refreshing={pulling}>
    {page === 'gone' ? <Message title={t('This automation is no longer available.')} detail={t('It was deleted, or you no longer have access to its inbox.')}>
      <Action secondary label={t('Go back')} testID="automation-back" onPress={back} />
    </Message> : <Message title={t('Couldn’t load this automation')} detail={t('Check your connection and try again.')}>
      <Action secondary label={t('Try again')} testID="automation-retry" busy={pulling} onPress={refresh} />
    </Message>}
  </Page>;
  const row = page.automation;
  const { canManage } = state;
  const on = state.pending[id] ?? row.state === 'on';
  const broken = needsFix(row);
  return <View style={{ flex: 1, backgroundColor: air.page }}>
    <Page id="automation-detail" refresh={refresh} refreshing={pulling}>
      <Text accessibilityRole="header" selectable maxFontSizeMultiplier={1.6} style={[s.title, { color: air.ink }]}>{row.name}</Text>
      {state.stale && <Stale retry={read} />}
      {broken && <Fix row={row} canManage={canManage} web={web}
        reconnect={() => { if (!reconnect(row.mailbox.id)) void web.open(row.mailbox.id); }} />}
      {row.state !== 'stopped' && <Section note={!canManage ? t('Only workspace owners and admins can turn automations on or off.')
        : row.paused ? row.paused.reason === 'parked' ? t('Your plan doesn’t include this inbox right now. It starts again by itself when the inbox is back.')
          : t('It starts again by itself.') : !on ? catchUp(row) : undefined}>
        <Row title={on ? t('On') : t('Paused')} detail={broken ? undefined : stateDetail(row)}
          end={canManage ? <Toggle row={row} /> : undefined} />
      </Section>}
      {row.failing && !broken && <Section>
        <Row title={t('Last run failed')} detail={explainCause(row.cause, row.mailbox.email)} icon={<Mark name={warning} tone="amber" />} />
      </Section>}
      {row.waiting > 0 && <Section>
        <Row id="automation-approvals" title={t('{count} waiting for approval', { count: row.waiting })} detail={t('Review in Attention')}
          icon={<Mark name={{ ios: 'paperplane', android: 'send' }} />} onPress={openAttention} />
      </Section>}
      <Section label={t('What it does')}>
        <Facts row={row} canManage={canManage} />
        <Row id="automation-web" title={canManage ? t('Edit on the web') : t('See it on the web')} tone="blue" disabled={web.opening}
          end={<SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new' }} size={17} tintColor={air.blue} />} onPress={() => void web.open()} />
      </Section>
      {web.failed && <Text accessibilityRole="alert" style={[s.note, { color: air.error }]}>{t('Couldn’t open this page. Check your connection and retry.')}</Text>}
      <History id={id} page={page} openRun={openRun} />
    </Page>
    <Problem />
  </View>;
}

export function AutomationRun({ id, runId, openAttention }: { id: string; runId: string; openAttention: () => void }) {
  const { store, state } = useAutomations();
  const air = useAttention();
  const [result, setResult] = useState<{ run: Run; items: Item[] } | 'gone' | 'failed'>();
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (current: () => boolean) => {
    setBusy(true);
    const next = await store.run(id, runId).then(value => value ?? 'gone' as const, () => 'failed' as const);
    if (!current()) return;
    // A failed refresh leaves what is already shown.
    setResult(old => next === 'failed' && typeof old === 'object' ? old : next);
    setBusy(false);
  }, [store, id, runId]);
  useEffect(() => {
    let mounted = true;
    void load(() => mounted);
    return () => { mounted = false; };
  }, [load]);
  const refresh = () => void load(() => true);
  const row = store.known(id);
  const page = state.opened[id];
  if (!result) return <Page><Loading /></Page>;
  if (typeof result !== 'object' || !row || page === 'gone') return <Page refresh={refresh} refreshing={busy}>
    {result === 'failed' ? <Message title={t('Couldn’t load this run')} detail={t('Check your connection and try again.')}>
      <Action secondary label={t('Try again')} testID="run-retry" busy={busy} onPress={refresh} />
    </Message> : <Message title={t('This run is no longer available.')} />}
  </Page>;
  const { run, items } = result;
  return <Page id="automation-run" refresh={refresh} refreshing={busy}>
    <View style={{ gap: 6, paddingHorizontal: 4 }}>
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={[s.title, { color: air.ink, marginHorizontal: 0 }]}>{runTitle(run)}</Text>
      <Text style={[s.note, { color: air.muted }]}>{row.name + ' · ' + moment(run.at)}</Text>
    </View>
    {run.status === 'failed' && <Section>
      <Row title={t('This run failed')} detail={explainCause(run.cause, row.mailbox.email)} icon={<Mark name={warning} tone="amber" />} />
    </Section>}
    {!!run.forwards?.waiting && <Section>
      <Row id="run-approvals" title={t('Review in Attention')} tone="blue" onPress={openAttention} />
    </Section>}
    {items.length ? <Section label={t('Emails')}>
      {items.map(item => {
        const outcome = itemState(item);
        return <View key={item.id} accessible style={s.item}>
          <Text style={[s.name, { color: air.ink }]}>{item.subject || t('No subject')}</Text>
          {item.sender && <Text style={[s.line, { color: air.muted }]}>{item.sender}</Text>}
          <Text style={[s.line, { color: air[outcome.tone], fontWeight: '600' }]}>{outcome.text}</Text>
        </View>;
      })}
    </Section> : run.status !== 'running' && <Section><Row title={t('No emails were handled in this run.')} /></Section>}
  </Page>;
}

const s = StyleSheet.create({
  header: { marginLeft: 4, marginTop: 18, marginBottom: 9, fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, minHeight: 64 },
  switch: { paddingRight: 16 },
  joinTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  joinBottom: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  divider: { position: 'absolute', top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth },
  copy: { flex: 1, gap: 3 },
  name: { fontSize: 17, fontWeight: '500', letterSpacing: -.25 },
  line: { fontSize: 15, lineHeight: 20 },
  note: { fontSize: 15, lineHeight: 21 },
  title: { fontWeight: '700', fontSize: 28, letterSpacing: -.8, marginHorizontal: 4 },
  number: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  facts: { paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  fact: { flexDirection: 'row', gap: 12 },
  stacked: { gap: 2 },
  factLabel: { width: 104 },
  item: { paddingHorizontal: 16, paddingVertical: 14, gap: 3 },
  empty: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 12, gap: 14 },
  emptyTitle: { fontSize: 22, fontWeight: '700', letterSpacing: -.5, textAlign: 'center' },
});
