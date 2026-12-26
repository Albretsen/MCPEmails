import { dayName } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { usePullRefresh } from '../settings/usePullRefresh';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import { useKept } from '../navigation/place';
import { Platform, RefreshControl, SectionList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabList } from '../ui/TabList';
import { panel, useAttention } from '../attention/theme';
import { Mark, Page, PageTitle, Row, Section, SectionHeading, Unlinked } from '../settings/Rows';
import type { ActivityEntry, AppData } from '../settings/contract';
import { waitingFor } from '../settings/recovery';
import { Action, ErrorText } from '../ui/Air';
import { haptic } from '../ui/haptics';
import { JoinedCard } from '../ui/JoinedCard';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { MailRow, type MailStatus } from '../ui/MailRow';
import { RowActions } from '../ui/RowActions';
import { Segments } from '../ui/Segments';
import { useNow } from '../ui/useNow';
import { Waiting } from '../ui/Waiting';
import { changes, renewing } from './changes.ts';
import { StateLine, StorySteps } from './StorySteps';
import { emailOf, filters, needsTime, reasonOf, stamp, statusOf, stepsOf, stories, storyOf, subjectOf, timeline, type Filter, type Story } from './timeline.ts';
import { useManage, type Manage } from './useManage';

const history = { ios: 'clock.arrow.circlepath', android: 'history' } as const;
const empty: Record<Filter, [title: string, detail: string]> = {
  All: [t('No activity yet'), t('Emails you approve, reject or send will appear here.')],
  Scheduled: [t('Nothing scheduled'), t('Emails that go out later will appear here, the next one first.')],
  Decisions: [t('No decisions yet'), t('You’ll see approved, rejected and expired requests here.')],
  Problems: [t('No problems'), t('Emails that weren’t sent, or may not have been, will appear here.')],
};

/** One email. Drawn again when something about it changes, not every time the clock is looked at. */
const StoryRow = memo(function StoryRow({ story, text, tone, time, inbox, first, last, off, actions, open }: {
  story: Story; text: string; tone: MailStatus['tone']; time: string; inbox?: string; first: boolean; last: boolean; off: boolean;
  actions: ReturnType<typeof useManage>['actions']; open: (entry: ActivityEntry) => void;
}) {
  const { entry, requests } = story;
  const { recipients, subject, body } = emailOf(story);
  const id = 'activity-' + entry.kind + '-' + entry.id;
  const menu = actions(entry);
  return <JoinedCard first={first} last={last}>
    <RowActions id={id} menu={menu} off={off || !menu.length} lead={menu.find(({ kind }) => kind === 'main')} trail={menu.find(({ kind }) => kind === 'destructive')}>
      <MailRow id={id} subject={subjectOf({ subject, recipients, body })} time={time} to={recipients.length ? recipients : undefined}
        status={{ text, tone }} source={requests[0]?.assistant ?? entry.assistant} inbox={inbox} press={() => open(entry)} />
    </RowActions>
  </JoinedCard>;
});

export function ActivityList({ refreshing, refresh, open, practice, header, ...manage }: Manage & {
  header?: ReactElement; // The title of the tab. A pushed page has a native one.
  practice?: () => void;
  refreshing: boolean; refresh: () => void; open: (entry: ActivityEntry) => void;
}) {
  const { data, stale } = manage;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const now = useNow();
  const [filter, setFilter] = useKept<Filter>('activity-filter', 'All');
  const pull = usePullRefresh(refresh, refreshing);
  const { actions, sheet } = useManage(manage);
  const latest = useRef(open);
  useLayoutEffect(() => { latest.current = open; });
  const press = useCallback((entry: ActivityEntry) => latest.current(entry), []);
  const all = useMemo(() => stories(data.activity ?? []), [data.activity]);
  const groups = useMemo(() => timeline(all, filter, new Date(now)), [all, filter, now]);
  const [title, detail] = empty[filter];
  const showPractice = practice && (filter === 'All' || filter === 'Decisions');
  const side = header ? 20 : Math.max(20, inset.left, inset.right);
  const list: Parameters<typeof TabList<Story, (typeof groups)[number]>>[0] = {
    testID: 'activity-list', sections: groups, refresh, refreshing, failed: stale,
    keyExtractor: ({ requests, sends }) => { const { kind, id, createdAt } = requests[0] ?? sends[0]; return [kind, id, createdAt].join('/'); },
    ListHeaderComponent: <>
      {header && <View style={{ marginBottom: 24, gap: 8 }}>{header}<Waiting start shown={stale && !!data.activity} /></View>}
      {!header && <Waiting shown={stale && !!data.activity} />}
      {showPractice && <View style={{ marginBottom: 18 }}>
        <Section label={t('Practice only')} note={t('This example won’t appear in your account history.')}>
          <Row id="practice-receipt" title={t('Practice request rejected')} detail={t('No email was sent.')}
            icon={<Mark name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} tone="green" />} />
          <Row id="practice-back" title={t('Back to approval setup')} tone="blue" onPress={practice} />
        </Section>
      </View>}
      <Segments value={filter} choose={setFilter} width={Math.min(width - 2 * side, 600)}
        options={filters.map(value => ({ value, label: t(value), id: 'activity-filter-' + value.toLowerCase() }))} />
    </>,
    ListEmptyComponent: !data.activity ? <LoadProblem id="activity-retry" title={t('Couldn’t load your activity')} busy={refreshing} retry={refresh} />
      : <Centered icon={history} title={showPractice ? t('No account activity yet') : title} detail={detail} />,
    renderSectionHeader: ({ section }) => <SectionHeading apart title={dayName(section.day, new Date(now))} />,
    renderItem: ({ item, index, section }) => {
      const { text, tone } = statusOf(item, new Date(now));
      return <StoryRow story={item} tone={tone} time={stamp(item, filter)} open={press} actions={actions} off={stale}
        // The day and the time are said already.
        text={filter === 'Scheduled' ? t('Scheduled') : text} first={!index} last={index === section.data.length - 1}
        inbox={data.mailboxes.length > 1 ? data.mailboxes.find(box => box.id === item.entry.mailboxId)?.email : undefined} />;
    },
  };
  if (header) return <><TabList {...list} />{sheet}</>;
  return <><SectionList {...list} stickySectionHeadersEnabled={false}
    style={{ backgroundColor: air.page }} contentInsetAdjustmentBehavior="automatic"
    contentContainerStyle={[s.page, { paddingHorizontal: side,
      // iOS adds the safe area itself.
      paddingBottom: (Platform.OS === 'ios' ? 0 : inset.bottom) + 28 }]}
    refreshControl={<RefreshControl {...pull} tintColor={air.blue} />} />{sheet}</>;
}

/** The whole story of one email. `entry` is whichever part of it was opened. */
export function ActivityDetail({ entry: opened, back, reconnect, ...manage }: Manage & {
  entry: ActivityEntry | undefined; back: () => void; reconnect: () => void;
}) {
  const { data, stale, follow } = manage;
  const air = useAttention();
  const now = new Date(useNow());
  const { actions, sheet, error } = useManage(manage);
  const story = opened && storyOf(data.activity ?? [], opened);
  if (!story) return <Page>
    <Centered alert icon={history} title={t('Activity unavailable')}
      detail={t('This email is no longer in your recent activity.')} action={{ label: t('Go back'), id: 'activity-back', press: back }} />
  </Page>;
  const { entry } = story;
  const email = emailOf(story);
  const status = statusOf(story, now);
  const reason = reasonOf(entry);
  const box = data.mailboxes.find(item => item.id === entry.mailboxId);
  const waiting = waitingFor(data, entry);
  const offered = actions(entry);
  const main = offered.find(({ kind }) => kind === 'main');
  const others = offered.filter(action => action !== main);
  const made = changes.of(entry);
  const blocked = stale || (!!made && made.card === undefined);
  const lines = [
    [t('From'), box?.email], [t('To'), email.recipients.join(', ')], [t('Cc'), email.cc?.join(', ')], [t('Bcc'), email.bcc?.join(', ')],
  ].filter(([, value]) => value);
  return <><Page id="activity-detail" waiting={stale}>
    <View style={s.heading}>
      <StateLine status={status} />
      <PageTitle selectable title={subjectOf(email)} />
      {!!reason && <Text style={[s.note, { color: status.tone === 'error' || status.tone === 'amber' ? air[status.tone] : air.muted }]}>{reason}</Text>}
    </View>
    <StorySteps steps={stepsOf(story, now)} tone={status.tone} now={now} />
    {data.canWrite && box && box.status !== 'active' && (entry.status === 'failed' || entry.canRenew) && <Section
      note={entry.canRenew ? t('Reconnect this inbox before you request approval again.') : status.state === 'failed' ? t('Reconnect this inbox before you try again.') : undefined}>
      <Row title={t('Reconnect inbox')} detail={box.email} onPress={reconnect} id="activity-reconnect" disabled={stale} icon={<Unlinked />} />
    </Section>}
    {(waiting || renewing(entry) || main || error) && <View style={s.main}>
      <ErrorText message={error} />
      {waiting || renewing(entry) ? <Action testID="activity-review" label={t('Review request')} busy={!waiting} onPress={() => follow(entry)} />
        : main && <Action testID={'activity-' + main.id} label={main.label} disabled={blocked} onPress={() => { haptic.press(); void main.press(); }} />}
      {main?.operation === 'renew' && <Text style={[s.hint, { color: air.muted }]}>{needsTime(entry)
        ? t('The send time has passed, so choose a new one. Nothing is sent until the email is approved.')
        : t('Puts this email back in Attention for a decision. Nothing is sent until it is approved.')}</Text>}
    </View>}
    {others.length > 0 && <Section note={data.noDelivery ? t('Staging · No email will be sent') : undefined}>
      {others.map(({ id, label, icon, kind, press }) => {
        const tone = kind === 'destructive' ? 'error' : 'blue';
        return <Row key={id} id={'activity-' + id} title={label} disabled={blocked} tone={tone} end={false} icon={<Mark name={icon} tone={tone} />}
          onPress={() => { void press(); }} />;
      })}
    </Section>}
    <View style={[panel, s.message, { backgroundColor: air.paper }]}>
      {lines.map(([name, value]) => <View key={name} style={s.address}>
        <Text style={[s.note, { color: air.muted, minWidth: 44 }]}>{name}</Text>
        <Text selectable style={[s.note, { color: air.ink, flex: 1 }]}>{value}</Text>
      </View>)}
      <View style={{ backgroundColor: air.line, height: StyleSheet.hairlineWidth }} />
      <Text selectable={!!email.body} style={[s.body, { color: email.body ? air.ink : air.muted }]}>
        {email.body || (entry.status === 'sent' ? t('Look for this email in Sent in your mail app.') : t('Message text unavailable.'))}
      </Text>
    </View>
    {!!email.attachmentNames?.length && <Section label={t('Attachments')}>
      {email.attachmentNames.map((name, index) => <Row key={index} title={name}
        icon={<Mark name={{ ios: 'paperclip', android: 'attach_file' }} />} />)}
    </Section>}
  </Page>{sheet}</>;
}

const s = StyleSheet.create({
  page: { paddingTop: 14, width: '100%', maxWidth: 600, alignSelf: 'center' },
  note: { fontSize: 15, lineHeight: 21 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  heading: { gap: 10, paddingHorizontal: 4 },
  main: { gap: 10 },
  message: { gap: 12, padding: 16 },
  address: { flexDirection: 'row', gap: 8 },
  body: { fontSize: 17, lineHeight: 25 },
});
