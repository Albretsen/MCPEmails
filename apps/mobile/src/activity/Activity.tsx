import { t, dateLocale } from '../i18n/index.ts';
import { usePullRefresh } from '../settings/usePullRefresh';
import { SymbolView, type SymbolViewProps } from '../ui/Symbol';
import { useMemo, type ReactElement } from 'react';
import { useKept } from '../navigation/place';
import { Platform, RefreshControl, SectionList, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SkyScrollView } from '../attention/SkyScrollView';
import { feedback, panel, useAttention } from '../attention/theme';
import { Mark, Page, Row, Section } from '../settings/Rows';
import type { ActivityEntry, AppData } from '../settings/contract';
import { Touch } from '../ui/Touch';
import { rounded } from '../ui/Air';
import { Management, type DetailProps } from './Management';
import { dayName, filterColumns, filters, personOf, sentOnApproval, stamp, reasonOf, subjectOf, timeline, unconfirmed, type Filter } from './timeline';

type Style = { label: string; tone: 'blue' | 'green' | 'error' | 'muted' | 'amber'; name: SymbolViewProps['name'] };
const status: Record<ActivityEntry['status'], Style> = {
  approved: { label: t('Approved'), tone: 'green', name: { ios: 'checkmark.circle', android: 'check_circle' } },
  sent: { label: t('Sent'), tone: 'green', name: { ios: 'paperplane.fill', android: 'send' } },
  scheduled: { label: t('Scheduled'), tone: 'blue', name: { ios: 'clock', android: 'schedule' } },
  sending: { label: t('Sending'), tone: 'blue', name: { ios: 'arrow.up.circle', android: 'arrow_circle_up' } },
  rejected: { label: t('Rejected'), tone: 'muted', name: { ios: 'minus.circle', android: 'remove_circle' } },
  expired: { label: t('Expired'), tone: 'amber', name: { ios: 'hourglass', android: 'hourglass_empty' } },
  failed: { label: t('Failed'), tone: 'error', name: { ios: 'exclamationmark.triangle.fill', android: 'warning' } },
  cancelled: { label: t('Cancelled'), tone: 'muted', name: { ios: 'xmark.circle', android: 'cancel' } },
};
// The words Drafts uses. Red and "Failed" would invite sending it again.
const doubtful: Style = { label: t('Not confirmed as sent'), tone: 'amber', name: { ios: 'questionmark.circle', android: 'help' } };
const styleOf = (entry: ActivityEntry) => unconfirmed(entry) ? doubtful : status[entry.status];
// A single word that is still too wide gets smaller.
const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: .4 };
const clock = (date: string) => new Date(date).toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' });
const fullTime = (date: string) => new Date(date).toLocaleString(dateLocale, {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});

function State({ entry }: { entry: ActivityEntry }) {
  const air = useAttention();
  const { label, name, tone } = styleOf(entry);
  return <View style={s.state}>
    <SymbolView name={name} size={15} tintColor={air[tone]} />
    <Text style={[s.caption, { color: air[tone], fontWeight: '600' }]}>{label}</Text>
  </View>;
}

function Empty({ title, detail }: { title: string; detail: string }) {
  const air = useAttention();
  return <View style={s.empty}>
    <Mark name={{ ios: 'clock.arrow.circlepath', android: 'history' }} />
    <Text style={[s.subject, { color: air.ink }]}>{title}</Text>
    <Text style={[s.note, { color: air.muted, textAlign: 'center' }]}>{detail}</Text>
  </View>;
}

const empty = {
  All: [t('No activity yet'), t('Decisions and delivery updates will appear here.')],
  Scheduled: [t('Nothing scheduled'), t('Upcoming sends will appear here in order of delivery.')],
  Decisions: [t('No decisions yet'), t('You’ll see approved, rejected and expired requests here.')],
  Problems: [t('No problems'), t('Emails that failed or couldn’t be confirmed as sent will appear here.')],
};

export function ActivityList({ data, refreshing, refresh, open, stale, practice, header }: {
  header?: ReactElement; // The title of the tab. A pushed page has a native one.
  practice?: () => void;
  data: AppData; refreshing: boolean; refresh: () => void; open: (entry: ActivityEntry) => void; stale: boolean;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const [filter, setFilter] = useKept<Filter>('activity-filter', 'All');
  const pull = usePullRefresh(refresh, refreshing);
  const groups = useMemo(() => timeline(data.activity ?? [], filter), [data.activity, filter]);
  const [title, detail] = !data.activity || stale
    ? [t('Activity unavailable'), t('Pull down to check again.')] : empty[filter];
  const showPractice = practice && (filter === 'All' || filter === 'Decisions');
  const side = header ? 20 : Math.max(20, inset.left, inset.right);
  const columns = filterColumns(filters.map(label => t(label)), Math.min(width - 2 * side, 600) - 8, fontScale);
  return <SectionList testID="activity-list" sections={groups} stickySectionHeadersEnabled={false}
    style={header ? undefined : { backgroundColor: air.page }} contentInsetAdjustmentBehavior="automatic"
    contentContainerStyle={header ? { gap: 0 } : [s.page, { paddingHorizontal: Math.max(20, inset.left, inset.right),
      // iOS adds the safe area itself.
      paddingBottom: (Platform.OS === 'ios' ? 0 : inset.bottom) + 28 }]}
    {...header && { renderScrollComponent: props => <SkyScrollView {...props} page />, contentInsetAdjustmentBehavior: 'never' }}
    keyExtractor={entry => [entry.kind, entry.id, entry.createdAt].join('/')}
    refreshControl={<RefreshControl {...pull} tintColor={air.blue} progressViewOffset={header ? inset.top : 0} />}
    ListHeaderComponent={<>
      {header && <View style={{ marginBottom: 24 }}>{header}</View>}
      {showPractice && <View style={{ marginBottom: 18 }}>
        <Section label={t('Practice only')} note={t('This example won’t appear in your account history.')}>
          <Row id="practice-receipt" title={t('Practice request rejected')} detail={t('No email was sent.')}
            icon={<Mark name={{ ios: 'checkmark.circle.fill', android: 'check_circle' }} tone="green" />} />
          <Row id="practice-back" title={t('Back to approval setup')} tone="blue" onPress={practice} />
        </Section>
      </View>}
      {/* A new number of columns starts over: React Native keeps the old widths when only the style changes. */}
      <View key={columns} style={[s.filters, { backgroundColor: air.wash, borderColor: air.line }]}>
        {filters.map(label => {
          const selected = filter === label;
          return <Touch accessibilityRole="button" accessibilityState={{ selected }} testID={'activity-filter-' + label.toLowerCase()}
            key={label} style={[s.filter, columns < filters.length ? { width: columns === 2 ? '50%' : '100%' } : { flexGrow: 1 }, selected && { backgroundColor: air.paper }]}
            onPress={() => { if (!selected) { feedback(); setFilter(label); } }}>
            <Text {...columns < filters.length && fit} style={[s.caption, { color: selected ? air.blue : air.body, fontWeight: selected ? '700' : '500' }]}>{t(label)}</Text>
          </Touch>;
        })}
      </View>
      {stale && <Text accessibilityLiveRegion="polite" style={[s.note, { color: air.amber, marginTop: 14 }]}>
        {t('Reconnecting… Activity may be out of date.')}
      </Text>}
    </>}
    ListEmptyComponent={<Empty title={showPractice && !stale && data.activity
      ? t('No account activity yet') : title} detail={detail} />}
    renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={[s.day, { color: air.body }]}>{dayName(section.day)}</Text>}
    renderItem={({ item, index, section }) => {
      const address = item.recipients.join(', ') || data.mailboxes.find(box => box.id === item.mailboxId)?.email;
      const schedule = item.status === 'scheduled' && item.sendAt && filter !== 'Scheduled' ? item.sendAt : undefined;
      return <Touch accessibilityRole="button" testID={'activity-' + item.kind + '-' + item.id}
        onPress={() => { feedback(); open(item); }}
        style={[panel, s.row, { backgroundColor: air.paper }, index > 0 && s.joinTop, index < section.data.length - 1 && s.joinBottom]}>
        {index > 0 && <View style={[s.divider, { backgroundColor: air.line }]} />}
        <View style={s.copy}>
          <View style={s.line}>
            <State entry={item} />
            <Text style={[s.caption, { color: air.muted }]}>{clock(stamp(item, filter))}</Text>
          </View>
          <Text numberOfLines={2} style={[s.subject, { color: air.ink }]}>{subjectOf(item)}</Text>
          {!!address && <Text numberOfLines={1} style={[s.note, { color: air.muted }]}>{address}</Text>}
          {schedule && <Text style={[s.note, { color: air.blue }]}>{t('Sends')} {fullTime(schedule)}</Text>}
        </View>
        <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={15} tintColor={air.muted} />
      </Touch>;
    }} />;
}

export function ActivityDetail(props: DetailProps & { reconnect: () => void }) {
  const { entry, data, back, stale } = props;
  const air = useAttention();
  if (!entry) return <Page>
    <Empty title={t('Activity unavailable')} detail={t('This item is no longer in your recent activity.')} />
    <Section><Row title={t('Go back')} onPress={back} /></Section>
  </Page>;
  const box = data.mailboxes.find(item => item.id === entry.mailboxId);
  const reason = reasonOf(entry);
  const decision = sentOnApproval(entry, data.activity);
  const addresses = [
    [t('From'), box?.email], [t('To'), entry.recipients.join(', ')], [t('Cc'), entry.cc?.join(', ')], [t('Bcc'), entry.bcc?.join(', ')],
  ];
  return <Page id="activity-detail">
    <View style={s.heading}>
      <State entry={entry} />
      <Text selectable style={[s.title, { color: air.ink }]}>{subjectOf(entry)}</Text>
      {stale && <Text style={[s.note, { color: air.amber }]}>{t('Reconnecting… Check the latest status before making changes.')}</Text>}
      {!!reason && <Text style={[s.note, { color: unconfirmed(entry) ? air.amber : entry.status === 'failed' ? air.error : air.muted }]}>{reason}</Text>}
    </View>
    <Section>
      {entry.sendAt && (!decision || entry.status === 'scheduled') && <Row title={entry.status === 'scheduled' ? t('Sends') : t('Scheduled for')} detail={fullTime(entry.sendAt)}
        icon={<Mark name={status.scheduled.name} />} />}
      {decision ? <Row title={t('Approved')} detail={fullTime(decision.updatedAt)} />
        : <Row title={entry.kind === 'approval' ? t('Requested') : t('Created')} detail={fullTime(entry.createdAt)} />}
      {entry.actor && <Row title={entry.kind === 'approval' || decision ? t('Decision by') : t('Scheduled by')} detail={personOf(entry.actor)} />}
      {entry.sentBy && entry.status === 'sent' && <Row title={t('Sent by')} detail={personOf(entry.sentBy)} />}
      <Row title={entry.status === 'scheduled' ? t('Last updated') : styleOf(entry).label} detail={fullTime(entry.updatedAt)} />
    </Section>
    {(entry.status === 'failed' || (data.canWrite && entry.canRenew)) && box && box.status !== 'active' && <Section
      note={entry.canRenew ? t('Reconnect this mailbox before requesting approval again.') : unconfirmed(entry) ? undefined : t('Reconnect this mailbox before retrying.')}>
      <Row title={t('Reconnect mailbox')} detail={box.email} onPress={props.reconnect} id="activity-reconnect"
        disabled={stale || props.saving} icon={<Mark tone="amber" name={{ ios: 'link', android: 'link' }} />} />
    </Section>}
    <Management {...props} entry={entry} />
    <View style={[panel, s.message, { backgroundColor: air.paper }]}>
      {addresses.map(([name, value]) => !!value && <View key={name} style={s.address}>
        <Text style={[s.note, { color: air.muted, minWidth: 44 }]}>{name}</Text>
        <Text selectable style={[s.note, { color: air.ink, flex: 1 }]}>{value}</Text>
      </View>)}
      <View style={{ backgroundColor: air.line, height: StyleSheet.hairlineWidth }} />
      <Text selectable style={[s.body, { color: entry.body ? air.ink : air.muted }]}>
        {entry.body || (entry.sentBy && entry.status === 'sent' ? t('MCPEmails doesn’t keep the text. Look for this email in Sent in your mail app.') : t('Message text unavailable.'))}
      </Text>
    </View>
    {!!entry.attachmentNames?.length && <Section label={t('Attachments')}>
      {entry.attachmentNames.map((name, index) => <Row key={index} title={name}
        icon={<Mark name={{ ios: 'paperclip', android: 'attach_file' }} />} />)}
    </Section>}
  </Page>;
}

const s = StyleSheet.create({
  page: { paddingTop: 14, width: '100%', maxWidth: 600, alignSelf: 'center' },
  filters: { ...rounded, flexDirection: 'row', flexWrap: 'wrap', padding: 3, borderWidth: StyleSheet.hairlineWidth },
  filter: { ...rounded, borderRadius: 15, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  empty: { alignItems: 'center', paddingVertical: 60, paddingHorizontal: 24, gap: 10 },
  day: { marginLeft: 4, marginTop: 24, marginBottom: 9, fontSize: 16, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 15 },
  joinTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  joinBottom: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  divider: { position: 'absolute', top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth },
  copy: { flex: 1, gap: 4 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 4, flexWrap: 'wrap', marginBottom: 2 },
  state: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  caption: { fontSize: 14, letterSpacing: -.15, fontVariant: ['tabular-nums'] },
  subject: { fontWeight: '600', fontSize: 17, letterSpacing: -.25 },
  note: { fontSize: 15, lineHeight: 21 },
  heading: { gap: 10, paddingHorizontal: 4 },
  title: { fontWeight: '700', fontSize: 26, letterSpacing: -.75 },
  message: { gap: 12, padding: 16 },
  address: { flexDirection: 'row', gap: 8 },
  body: { fontSize: 17, lineHeight: 25 },
});
