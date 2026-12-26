import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, type LayoutChangeEvent, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, useAttention } from '../attention/theme';
import { FileRows } from '../files/FileRows';
import { fileSize } from '../files/size.ts';
import { useFiles } from '../files/useFiles';
import { dateLocale, t } from '../i18n/index';
import { longOriginal, unread, whyUnread, type Original } from '../settings/original';
import { Row, Section } from '../settings/Rows';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';

export type LoadOriginal = (signal: AbortSignal) => Promise<Original>;

const LINES = 3;
const LINE = 23;
// Holds the place of a line that is still being read.
const BLANK = '\u00a0';

/** Who wrote the email a forward would send, and what it says. Never in the way of a decision. */
export function OriginalMessage({ load }: { load: LoadOriginal }) {
  const latest = useRef(load);
  const [view, setView] = useState<Original>();
  useEffect(() => {
    const controller = new AbortController();
    latest.current(controller.signal).catch(() => unread).then(value => {
      if (!controller.signal.aborted) setView(value);
    });
    return () => controller.abort();
  }, []);
  return <OriginalView view={view} />;
}

/**
 * The same rows at the same height before, during and after the mailbox is read,
 * so the draft and the buttons below never move. Only the person's own tap on the
 * arrow makes it taller. Without a view it is the placeholder.
 */
export function OriginalView({ view }: { view?: Original }) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  // Addresses and dates wrap once text is large, so keep room for that.
  const large = fontScale > 1.3;
  const blank = (lines: number) => Array(lines).fill(BLANK).join('\n');
  const [expanded, setExpanded] = useState(false);
  // The rows, and all of it with the note below them.
  const [height, setHeight] = useState({ rows: 0, all: 0 });
  const read = view?.status === 'ok' ? view : undefined;
  const label = t('Original message');
  const note = t('Written by the sender. Read live from your mailbox and not stored.');
  const date = read?.date ? new Date(read.date) : undefined;
  const line = <View style={{ height: StyleSheet.hairlineWidth, marginLeft: space[16], backgroundColor: air.line }} />;
  const files = read?.attachments ?? [];
  const { open } = useFiles(files);
  const long = !!read && longOriginal(read, fontScale);
  if (view && !read) return <View style={{ minHeight: height.all }}><Section label={label}>
    <View style={{ minHeight: height.rows, justifyContent: 'center' }}>
      <Text testID="original-unavailable" accessibilityRole="alert"
        style={{ padding: space[16], fontSize: 16, lineHeight: 22, color: air.ink }}>
        {whyUnread(view.status === 'unavailable' ? view.reason : '')}
      </Text>
    </View>
  </Section></View>;
  const measure = (part: 'rows' | 'all') => expanded ? undefined : (event: LayoutChangeEvent) => {
    const { height: value } = event.nativeEvent.layout;
    setHeight(old => ({ ...old, [part]: value }));
  };
  return <View onLayout={measure('all')}><Section label={label} note={read?.moved
    ? t('This message has moved since the request was made. It will be forwarded from where it is now.') + '\n' + note : note}
    action={(long || expanded) && <Touch testID="original-expand" accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ expanded }} hitSlop={14} onPress={() => { feedback(); setExpanded(!expanded); }}
      style={{ position: 'absolute', right: space[4] }}>
      <SymbolView name={expanded ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
        size={18} tintColor={air.blue} />
    </Touch>}>
    <View accessibilityLiveRegion="polite" accessibilityLabel={read ? undefined : t('Reading the message from your mailbox…')}
      onLayout={measure('rows')}>
      {/* The address always shows in full: anyone can put any name in front of it. */}
      <Row id="original-from" title={t('From')} end={read ? undefined : <ActivityIndicator color={air.muted} />}
        detail={!read ? blank(large ? 4 : 2) : [read.from_name, read.from_email].filter(Boolean).join('\n') || t('None')} lines={large ? 4 : 2} />
      {line}
      <Row title={t('Date')} lines={large ? 2 : 1} detail={!read ? blank(large ? 2 : 1) : date && Number.isFinite(date.getTime())
        ? date.toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' }) : t('None')} />
      {line}
      {expanded && files.length ? <><Row title={t('Attachments')} /><FileRows id="original-file" files={files} /></>
        : <Row id={files.length ? 'original-files' : undefined} title={t('Attachments')} clip
          detail={!read ? BLANK : files.map(f => [f.name, fileSize(f.bytes)].filter(Boolean).join(' · ')).join(', ') || t('None')}
          // One file opens at once. The rows also say how far it is, and what went wrong.
          onPress={files.length ? () => { setExpanded(true); if (files.length === 1) void open(files[0]); } : undefined} />}
      {line}
      <Text testID={read && 'original-preview'} selectable={!!read} numberOfLines={expanded ? undefined : LINES}
        style={{ marginHorizontal: space[16], marginVertical: space[16], fontSize: 16, lineHeight: LINE,
          // Real lines come out a fraction taller than their line height.
          minHeight: Math.ceil(LINES * LINE * fontScale) + 1, color: air.ink }}>{read?.preview.trim() || BLANK}</Text>
    </View>
  </Section></View>;
}
