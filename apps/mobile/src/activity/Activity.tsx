import { dayName } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type ReactElement } from 'react';
import { useKept } from '../navigation/place';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TabList } from '../ui/TabList';
import { DraftCard } from '../approval/DraftCard';
import { useAttention } from '../attention/theme';
import { useAccount } from '../auth/Account';
import { activityFiles } from '../files/server.ts';
import { Mark, Page, PageTitle, Row, Section, SectionHeading, Unlinked } from '../settings/Rows';
import type { ActivityEntry } from '../settings/contract';
import { inboxState } from '../settings/feedState.ts';
import { waitingFor } from '../settings/recovery';
import { Action, ErrorText } from '../ui/Air';
import { margin } from '../ui/bars.ts';
import { haptic } from '../ui/haptics';
import { WayBack } from '../ui/Header';
import { MailCard } from '../ui/JoinedCard';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { MailRow, type MailStatus } from '../ui/MailRow';
import { RowActions } from '../ui/RowActions';
import { Segments } from '../ui/Segments';
import { useNow } from '../ui/useNow';
import { Sentence } from '../ui/Words';
import { changes, renewing } from './changes.ts';
import { StateLine, StorySteps } from './StorySteps';
import { emailOf, filesIn, filters, leaves, needsTime, reasonOf, stamp, statusOf, stepsOf, stories, storyOf, subjectOf, timeline, type Filter, type Story } from './timeline.ts';
import { useManage, type Manage } from './useManage';

const history = { ios: 'clock.arrow.circlepath', android: 'history' } as const;
const empty: Record<Filter, [title: string, detail: string]> = {
  All: [t('No activity yet'), t('Emails you approve, reject or send show up here.')],
  Scheduled: [t('Nothing scheduled'), t('Emails that go out later show up here, the next one first.')],
  Decisions: [t('No decisions yet'), t('Approved, rejected and expired requests show up here.')],
  Problems: [t('No problems'), t('Emails that weren’t sent, or may not have been, show up here.')],
};

/** One email. Drawn again when something about it changes, not every time the clock is looked at. */
const StoryRow = memo(function StoryRow({ story, filter, text, tone, time, inbox, index, last, actions, open }: {
  story: Story; filter: Filter; text: string; tone: MailStatus['tone']; time: string; inbox?: string; index: number; last: boolean;
  actions: ReturnType<typeof useManage>['actions']; open: (entry: ActivityEntry) => void;
}) {
  const { entry, requests } = story;
  const { recipients, subject, body, attachmentNames } = emailOf(story);
  const id = 'activity-' + entry.kind + '-' + entry.id;
  const menu = changes.telling(entry) ? [] : actions(entry).map(action => ({ ...action, stays: !leaves(filter, action.operation) }));
  const main = menu.find(({ kind }) => kind === 'main');
  return <MailCard first={!index} last={last}>
    <RowActions key={entry.kind + entry.id + entry.version} id={id} menu={menu} off={!menu.length}
      lead={main && { ...main, label: main.short ?? main.label }} trail={menu.find(({ kind }) => kind === 'destructive')}>
      <MailRow index={index} id={id} subject={subjectOf({ subject, recipients, body })} time={time} to={recipients.length ? recipients : undefined}
        files={attachmentNames?.length} status={{ text, tone }} source={requests[0]?.assistant ?? entry.assistant} inbox={inbox} press={() => open(entry)} />
    </RowActions>
  </MailCard>;
});

export function ActivityList({ refreshing, stale, refresh, open, header, ...manage }: Manage & {
  /** The title of the tab. */
  header: ReactElement;
  refreshing: boolean; stale: boolean; refresh: () => void; open: (entry: ActivityEntry) => void;
}) {
  const { data } = manage;
  const { width } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const now = useNow();
  const [filter, setFilter] = useKept<Filter>('activity-filter', 'All');
  const { actions, sheet } = useManage(manage);
  const latest = useRef(open);
  useLayoutEffect(() => { latest.current = open; });
  const press = useCallback((entry: ActivityEntry) => latest.current(entry), []);
  const all = useMemo(() => stories(data.activity ?? []), [data.activity]);
  const groups = useMemo(() => timeline(all, filter, new Date(now)), [all, filter, now]);
  const [title, detail] = empty[filter];
  return <><TabList testID="activity-list" sections={groups} refresh={refresh} refreshing={refreshing} failed={stale}
    keyExtractor={({ requests, sends }) => { const { kind, id, createdAt } = requests[0] ?? sends[0]; return [kind, id, createdAt].join('/'); }}
    ListHeaderComponent={<>
      <View style={{ marginBottom: 24 }}>{header}</View>
      <WayBack to="filter" label={t('Filter activity')}>
        <Segments value={filter} choose={setFilter} width={width - 2 * margin(width, inset)}
          options={filters.map(value => ({ value, label: t(value), id: 'activity-filter-' + value.toLowerCase() }))} />
      </WayBack>
    </>}
    ListEmptyComponent={!data.activity ? <LoadProblem id="activity-retry" title={t('Couldn’t load your activity')} busy={refreshing} retry={refresh} />
      : <Centered icon={history} title={title} detail={detail} />}
    renderSectionHeader={({ section }) => <SectionHeading apart title={dayName(section.day, new Date(now))} />}
    renderItem={({ item, index, section }) => {
      const { text, tone } = statusOf(item, new Date(now));
      return <StoryRow story={item} filter={filter} tone={tone} time={stamp(item, filter)} open={press} actions={actions}
        // The day and the time are said already.
        text={filter === 'Scheduled' ? t('Scheduled') : text} index={index} last={index === section.data.length - 1}
        inbox={data.mailboxes.length > 1 ? data.mailboxes.find(box => box.id === item.entry.mailboxId)?.email : undefined} />;
    }} />{sheet}</>;
}

/** The whole story of one email. `entry` is whichever part of it was opened. */
export function ActivityDetail({ entry: opened, back, reconnect, ...manage }: Manage & {
  entry: ActivityEntry | undefined; back: () => void; reconnect: () => void;
}) {
  const { data, follow } = manage;
  const air = useAttention();
  const { request } = useAccount();
  const now = new Date(useNow());
  const { actions, sheet, error } = useManage(manage, true);
  const story = opened && storyOf(data.activity ?? [], opened);
  if (!story) return <Page>
    <Centered alert icon={history} title={t('No longer in Activity')}
      detail={t('This email is no longer in your recent activity.')} action={{ label: t('Go back'), id: 'activity-back', press: back }} />
  </Page>;
  const { entry } = story;
  const email = emailOf(story);
  const files = activityFiles(request, filesIn(story));
  const status = statusOf(story, now);
  const reason = reasonOf(entry);
  const box = data.mailboxes.find(item => item.id === entry.mailboxId);
  const waiting = waitingFor(data, entry);
  const offered = actions(entry);
  const main = offered.find(({ kind }) => kind === 'main');
  const others = offered.filter(action => action !== main);
  const busy = changes.telling(entry);
  // It looks as it did when it was approved.
  const mail = { mailbox: box?.email ?? '', recipient: email.recipients.join(', '), cc: email.cc?.join(', ') ?? '', bcc: email.bcc?.join(', ') ?? '',
    summary: email.body ?? '', scheduled: null, attachments: [] };
  return <><Page id="activity-detail">
    <View style={s.heading}>
      <StateLine status={status} />
      <PageTitle selectable title={subjectOf(email)} />
      {!!reason && <Text style={[s.note, { color: status.tone === 'error' || status.tone === 'amber' ? air[status.tone] : air.muted }]}>{reason}</Text>}
    </View>
    <StorySteps steps={stepsOf(story, now)} tone={status.tone} now={now} />
    {data.canWrite && box && inboxState(data, box) === 'attention' && (entry.status === 'failed' || entry.canRenew) && <Section
      note={entry.canRenew ? t('Reconnect this inbox before you ask for approval again.') : status.state === 'failed' ? t('Reconnect this inbox before you try again.') : undefined}>
      <Row title={t('Reconnect inbox')} detail={box.email} onPress={reconnect} id="activity-reconnect" icon={<Unlinked />} />
    </Section>}
    {(waiting || renewing(entry) || main || error) && <View style={s.main}>
      <ErrorText message={error} />
      {waiting || renewing(entry) ? <Action testID="activity-review" label={t('Review request')} busy={!waiting} onPress={() => follow(entry)} />
        : main && <Action testID={'activity-' + main.id} label={main.label} onPress={() => { haptic.press(); void main.press(); }} />}
      {main?.operation === 'renew' && <Sentence style={[s.hint, { color: air.muted }]}>{needsTime(entry)
        ? t('The send time has passed, so choose a new one. Nothing is sent until the email is approved.')
        : t('Puts this email back in Attention. Nothing is sent until it’s approved.')}</Sentence>}
    </View>}
    {others.length > 0 && <Section note={data.noDelivery ? t('Staging · No email will be sent') : undefined}>
      {others.map(({ id, label, icon, kind, press }) => {
        const tone = kind === 'destructive' ? 'error' : 'blue';
        return <Row key={id} id={'activity-' + id} title={label} disabled={busy} tone={tone} icon={<Mark name={icon} tone={tone} />}
          end={busy && id === 'reschedule' && <ActivityIndicator accessibilityLabel={t('Saving…')} color={air.blue} />}
          onPress={() => { void press(); }} />;
      })}
    </Section>}
    <DraftCard draft={mail} files={files} notice={email.body ? undefined : entry.status === 'sent' ? t('Look for this email in Sent in your mail app.')
      : t('The text of this email is no longer available.')} />
  </Page>{sheet}</>;
}

const s = StyleSheet.create({
  note: { fontSize: 15, lineHeight: 21 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  heading: { gap: 10, paddingHorizontal: 4 },
  main: { gap: 10 },
});
