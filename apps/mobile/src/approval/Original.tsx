import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { dateLocale, t } from '../i18n/index';
import { fileSize, unread, whyUnread, type Original } from '../settings/original';
import { Row, Section } from '../settings/Rows';
import { space } from '../ui/Touch';

export type LoadOriginal = (signal: AbortSignal) => Promise<Original>;

/** Who wrote the email a forward would send, and what it says. Never in the way of a decision. */
export function OriginalMessage({ load }: { load: LoadOriginal }) {
  const air = useAttention();
  const latest = useRef(load);
  const [view, setView] = useState<Original>();
  useEffect(() => {
    const controller = new AbortController();
    latest.current(controller.signal).catch(() => unread).then(value => {
      if (!controller.signal.aborted) setView(value);
    });
    return () => controller.abort();
  }, []);
  const label = t('Original message');
  if (!view) return <Section label={label}>
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space[12], padding: space[16] }}>
      <ActivityIndicator color={air.muted} />
      <Text style={{ flex: 1, fontSize: 16, color: air.muted }}>{t('Reading the message from your mailbox…')}</Text>
    </View>
  </Section>;
  if (view.status !== 'ok') return <Section label={label}>
    <Text testID="original-unavailable" accessibilityRole="alert"
      style={{ padding: space[16], fontSize: 16, lineHeight: 22, color: air.ink }}>{whyUnread(view.reason)}</Text>
  </Section>;
  const date = view.date ? new Date(view.date) : undefined;
  const note = t('Written by the sender. Read live from your mailbox and not stored.');
  return <Section label={label} note={view.moved
    ? t('This message has moved since the request was made. It will be forwarded from where it is now.') + '\n' + note : note}>
    {/* The address always shows: anyone can put any name in front of it. */}
    <Row id="original-from" title={t('From')} detail={[view.from_name, view.from_email].filter(Boolean).join('\n') || t('None')} />
    {date && Number.isFinite(date.getTime()) && <Row title={t('Date')}
      detail={date.toLocaleString(dateLocale, { dateStyle: 'medium', timeStyle: 'short' })} />}
    {!!view.attachments.length && <Row title={t('Attachments')}
      detail={view.attachments.map(f => [f.filename, fileSize(f.size_bytes)].filter(Boolean).join(' · ')).join('\n')} />}
    {!!view.preview.trim() && <Text testID="original-preview" selectable
      style={{ padding: space[16], fontSize: 16, lineHeight: 23, color: air.ink }}>{view.preview.trim()}</Text>}
  </Section>;
}
