import { t } from '../i18n/index.ts';
import { moment } from '../i18n/dates.ts';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { showAlert } from '../ui/alert';
import { Switch } from '../ui/Switch';
import { Loading } from '../ui/Loading';
import { TabList } from '../ui/TabList';
import { labelColumn } from '../approval/addressUtils';
import { feedback, useAttention } from '../attention/theme';
import { useReturned } from '../navigation/useReturned';
import { Mark, Page, PageTitle, Row, Section, SectionHeading } from '../settings/Rows';
import { ErrorText } from '../ui/Air';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { useRetry } from '../ui/useRetry';
import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { Chevron, JoinedCard, rowStyles } from '../ui/JoinedCard';
import { breakable, iconScale, LARGE } from '../ui/scale.ts';
import { Touch } from '../ui/Touch';
import { undo } from '../ui/undo.ts';
import { useFresh } from '../ui/useFresh';
import { Words } from '../ui/Words';
import type { Automation, Detail, Item, Run } from './contract.ts';
import { AutomationsProvider, useAutomations, useStoppedAutomations, useWeb } from './Provider';
import { asSwitched, needsFix, type Opened } from './store.ts';
import { beforeTurningOn, catchUp, checks, explain, explainCause, finds, groupRuns, itemState, problemText, remedy, rowLine, runTitle,
  stateDetail, then } from './words.ts';

export { AutomationsProvider, useStoppedAutomations };

const icons: Record<Automation['action'], SymbolViewProps['name']> = {
  move: { ios: 'folder', android: 'folder' }, label: { ios: 'tag', android: 'label' },
  mark_read: { ios: 'envelope.open', android: 'drafts' }, forward: { ios: 'arrowshape.turn.up.right', android: 'forward' },
  draft_reply: { ios: 'square.and.pencil', android: 'edit_note' }, unknown: { ios: 'bolt', android: 'bolt' },
};
const warning = { ios: 'exclamationmark.triangle', android: 'warning' } as const;

/** What a tap on the switch does, the same on every screen. */
function useSwitch(row: Automation, onList: boolean) {
  const { store } = useAutomations();
  return (enabled: boolean) => {
    feedback();
    const ask = enabled ? beforeTurningOn(row, onList) : null;
    // The version shown here, even if a newer one arrives while the question is open.
    const turn = () => { undo.again(row.id); void store.turn(row.id, enabled, row.version); };
    if (!ask) return turn();
    showAlert(t('Turn on “{name}”?', { name: row.name }), ask, [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Turn on'), onPress: turn },
    ]);
  };
}

// At the largest text sizes nothing is cut off, and a label gets its own line.
const useLarge = () => useWindowDimensions().fontScale > LARGE;

function Toggle({ row, onList = false, disabled }: { row: Automation; onList?: boolean; disabled?: boolean }) {
  const change = useSwitch(row, onList);
  return <Switch testID={'automation-switch-' + row.id} accessibilityLabel={row.name} value={row.state === 'on'} disabled={disabled} onValueChange={change} />;
}

/** Hands what went wrong to the card at the bottom. Mounted on every page of the tab, the detail pages included. */
export function AutomationProblem() {
  const { store, state: { problem } } = useAutomations();
  useEffect(() => {
    if (!problem) return;
    undo.tell({ message: problemText(problem), failed: true, about: problem.id });
    store.dismiss(problem);
  }, [store, problem]);
  return null;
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
  return <JoinedCard first={first} last={last}><View style={s.row}>
    <Touch testID={'automation-' + row.id} accessibilityRole="button" style={[rowStyles.row, s.fill]} onPress={() => { feedback(); open(); }}>
      <Mark name={icons[row.action]} tone={broken ? 'amber' : 'blue'} />
      <View style={rowStyles.copy}>
        <Text numberOfLines={lines} style={[rowStyles.name, { color: air.ink }]}>{row.name}</Text>
        <Text numberOfLines={lines} style={[rowStyles.detail, { color: air[line.tone] }]}>{line.text}</Text>
      </View>
      {!broken && !canManage && row.state === 'on' && <Text style={[rowStyles.detail, { color: air.muted }]}>{t('On')}</Text>}
      {(broken || !canManage) && <Chevron />}
    </Touch>
    {!broken && canManage && <View style={s.switch}><Toggle row={row} onList /></View>}
  </View></JoinedCard>;
}

export function Automations({ open, header }: {
  open: (id: string) => void;
  header: ReactElement; // Workspace, title and Settings, as on the other tabs.
}) {
  const { store, state } = useAutomations();
  const air = useAttention();
  const refresh = useCallback(() => { void store.refresh(); }, [store]);
  useFresh(refresh);
  const web = useWeb(refresh);
  const { automations, pending, canManage, stale } = state;
  const sections = useMemo(() => {
    const rows = automations?.map(row => asSwitched(row, pending[row.id])) ?? [];
    return [
      { key: 'fix', title: t('Needs a fix'), data: rows.filter(needsFix) },
      { key: 'all', title: t('Your automations'), data: rows.filter(row => !needsFix(row)) },
    ].filter(group => group.data.length);
  }, [automations, pending]);
  useRetry(!!automations && stale, refresh);
  return <TabList testID="automations" sections={sections} refresh={refresh} refreshing={state.refreshing} failed={stale}
    keyExtractor={row => row.id} extraData={state}
    ListHeaderComponent={header}
    ListEmptyComponent={!automations ? stale
      ? <LoadProblem id="automations-retry" title={t('Couldn’t load your automations')} busy={state.refreshing} retry={refresh} /> : <Loading />
      : <Centered icon={icons.unknown} title={t('No automations yet')}
        detail={t('An automation checks an inbox for the mail you choose, then moves, labels or forwards it, marks it read, or drafts a reply.') + ' ' + (canManage
          ? t('Ask your assistant to set one up, or create one on the web.') : t('Ask a workspace owner or admin to create one.'))}
        problem={web.failed ? t('Couldn’t open this page. Check your connection and try again.') : undefined}
        action={canManage ? { id: 'automations-create', label: t('Create on the web'), busy: web.opening, press: () => void web.open() } : undefined} />}
    ListFooterComponent={automations?.length ? <Text style={[s.note, { color: air.muted, marginTop: 9, marginLeft: 4 }]}>
      {canManage ? t('Create and edit in your assistant or on the web.') : t('Only workspace owners and admins can turn automations on or off.')}
    </Text> : undefined}
    renderSectionHeader={({ section }) => <SectionHeading apart title={section.title} />}
    renderItem={({ item, index, section }) => <AutomationRow row={item} first={!index} last={index === section.data.length - 1}
      canManage={canManage} open={() => open(item.id)} />} />;
}

function Step({ value, done }: { value: number; done?: boolean }) {
  const air = useAttention();
  const grown = iconScale(useWindowDimensions().fontScale);
  if (done) return <Mark name={{ ios: 'checkmark', android: 'check' }} tone="green" />;
  return <View style={[s.number, { width: 28 * grown, height: 28 * grown, backgroundColor: air.wash }]}>
    <Text maxFontSizeMultiplier={grown} style={[rowStyles.detail, { color: air.blue, fontWeight: '600' }]}>{value}</Text>
  </View>;
}

function Facts({ row, canManage }: { row: Detail; canManage: boolean }) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  const large = fontScale > LARGE;
  const facts = [
    [t('Inbox'), row.mailbox.email], [t('Finds'), finds(row.filter)], [t('Then'), then(row)],
    [t('Approval'), row.action !== 'forward' || row.withoutApproval === null ? '' : row.withoutApproval
      ? t('Sends without approval') : canManage ? t('You approve each forward') : t('An owner or admin approves each forward')],
    [t('Checks'), checks(row.intervalMinutes)],
  ];
  const column = labelColumn(facts.map(([label]) => label), rowStyles.detail.fontSize, fontScale);
  return <View style={s.facts}>
    {facts.map(([label, value]) => !!value && <View key={label} accessible style={large ? s.stacked : s.fact}>
      <Text style={[rowStyles.detail, { color: air.muted, width: large ? undefined : column }]}>{label}</Text>
      <Words beside={72} style={[rowStyles.detail, { color: air.ink }, !large && { flex: 1 }]}>{value}</Words>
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

export function AutomationDetail({ id, openRun, openAttention, reconnect, back, returned = false }: {
  id: string; openRun: (runId: string) => void; openAttention: () => void; back: () => void;
  /** The app opened this page again by itself. */
  returned?: boolean;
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
  useRetry(typeof page === 'object' && page.stale, read);
  const leaves = useReturned(returned, page === 'gone', back);
  if (!page || leaves) return <Page><Loading /></Page>;
  if (typeof page !== 'object') return <Page refresh={refresh} refreshing={pulling} failed={page === 'failed'}>
    {page === 'gone' ? <Centered alert icon={icons.unknown} title={t('This automation is no longer available.')}
      detail={t('It was deleted, or you no longer have access to its inbox.')} action={{ label: t('Go back'), id: 'automation-back', press: back }} />
      : <LoadProblem id="automation-retry" title={t('Couldn’t load this automation')} busy={pulling} retry={refresh} />}
  </Page>;
  const row = asSwitched(page.automation, state.pending[id]);
  const { canManage } = state;
  const on = row.state === 'on';
  const broken = needsFix(row);
  return <Page id="automation-detail" refresh={refresh} refreshing={pulling} failed={page.stale}>
    <PageTitle selectable title={row.name} style={{ marginHorizontal: 4 }} />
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
    <ErrorText message={web.failed ? t('Couldn’t open this page. Check your connection and try again.') : null} />
    <History id={id} page={page} openRun={openRun} />
  </Page>;
}

export function AutomationRun({ id, runId, openAttention, back, returned = false }: {
  id: string; runId: string; openAttention: () => void; back: () => void; returned?: boolean;
}) {
  const { store, state } = useAutomations();
  const air = useAttention();
  const [result, setResult] = useState<{ run: Run; items: Item[] } | 'gone' | 'failed'>();
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState(false);
  const load = useCallback(async (current: () => boolean) => {
    setBusy(true);
    const next = await store.run(id, runId).then(value => value ?? 'gone' as const, () => 'failed' as const);
    if (!current()) return;
    // A failed refresh leaves what is already shown.
    setResult(old => next === 'failed' && typeof old === 'object' ? old : next);
    setMissed(next === 'failed');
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
  const leaves = useReturned(returned, result === 'gone' || page === 'gone', back);
  if (!result || leaves) return <Page><Loading /></Page>;
  if (typeof result !== 'object' || !row || page === 'gone') return <Page refresh={refresh} refreshing={busy} failed={missed}>
    {result === 'failed' ? <LoadProblem id="run-retry" title={t('Couldn’t load this run')} busy={busy} retry={refresh} />
      : <Centered alert icon={icons.unknown} title={t('This run is no longer available.')} />}
  </Page>;
  const { run, items } = result;
  return <Page id="automation-run" refresh={refresh} refreshing={busy} failed={missed}>
    <View style={{ gap: 6, paddingHorizontal: 4 }}>
      <PageTitle title={runTitle(run)} />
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
          <Text style={[rowStyles.subject, { color: air.ink }]}>{item.subject || t('No subject')}</Text>
          {item.sender && <Text style={[rowStyles.detail, { color: air.muted }]}>{breakable(item.sender)}</Text>}
          <Text style={[rowStyles.detail, { color: air[outcome.tone], fontWeight: '600' }]}>{outcome.text}</Text>
        </View>;
      })}
    </Section> : run.status !== 'running' && <Section><Row title={t('No emails were handled in this run.')} /></Section>}
  </Page>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1 },
  switch: { paddingRight: 16 },
  note: { fontSize: 15, lineHeight: 21 },
  number: { borderRadius: 100, alignItems: 'center', justifyContent: 'center' },
  facts: { paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  fact: { flexDirection: 'row', gap: 12 },
  stacked: { gap: 2 },
  item: { paddingHorizontal: 16, paddingVertical: 14, gap: 3 },
});
