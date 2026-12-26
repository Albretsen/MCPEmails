import { clock } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { SetupMark } from '../onboarding/SetupMark';
import { ErrorOutline } from '../ui/Air';
import { Switch } from '../ui/Switch';
import type { Mailbox } from './contract';
import { displayedNotifications, notificationsLocked, providerOf, type Store } from './presentation';
import { commonHours, elsewhere, hoursText, night, noHours, phoneZone, wallTime, type Hours } from './quiet';
import { Row, RowError, Section } from './Rows';

/** One switch for these inboxes together, as long as they have the same hours. Otherwise `open` shows the page of each. */
export function QuietHours({ boxes, store, label: heading, open }: {
  boxes: readonly Mailbox[]; store: Store; label?: string; open?: (box: Mailbox) => void;
}) {
  // Two equal times are no period. They stay on screen until one of them is changed, and are never saved.
  const [wrong, setWrong] = useState<Hours>();
  // Turned off by mistake and on again: the same hours come back.
  const last = useRef<Hours>(undefined);
  const list = boxes.map(box => displayedNotifications(store, box));
  const common = commonHours(list);
  const label = t('Quiet hours');
  const note = t('No notifications during these hours, on your phone or in your browser. New requests wait in Attention.');
  if (!common) return <Section label={label} note={note}>
    {boxes.map((box, index) => <Row key={box.id} id={'quiet-mailbox-' + index} title={box.email} value={hoursText(list[index])}
      icon={<SetupMark name={providerOf(box)} />} onPress={open && (() => open(box))} />)}
  </Section>;

  const hours = wrong ?? common;
  const locked = notificationsLocked(store);
  const save = (next: Hours) => void store.save(boxes.map(box => box.id), { notifications: next });
  function choose(time: Partial<Hours>) {
    const next = { ...hours, ...time, quietTimezone: phoneZone() };
    const same = next.quietStart === next.quietEnd;
    setWrong(same ? next : undefined);
    if (!same) save(next);
  }
  const city = elsewhere(hours);
  return <Section label={heading} note={city ? note + ' ' + t('These are times in {city}. Choose one again to use the time where you are.', { city }) : note}>
    <Row title={label} end={<Switch testID="quiet-hours" accessibilityLabel={label} value={hours.quietStart !== null} disabled={locked}
      onValueChange={on => { if (!on) last.current = common; setWrong(undefined); save(on ? last.current ?? night() : noHours); }} />} />
    {hours.quietStart !== null && <Time label={t('Starts')} value={hours.quietStart} wrong={!!wrong} disabled={locked} choose={quietStart => choose({ quietStart })} />}
    {hours.quietEnd !== null && <Time label={t('Ends')} value={hours.quietEnd} wrong={!!wrong} disabled={locked} choose={quietEnd => choose({ quietEnd })} />}
    {wrong && <RowError message={t('Choose different start and end times.')} />}
  </Section>;
}

function Time({ value, label, disabled, wrong, choose }: {
  value: number; label: string; disabled: boolean; wrong: boolean; choose: (minutes: number) => void;
}) {
  const air = useAttention();
  const date = wallTime(value);
  const change = (_: unknown, chosen: Date) => choose(chosen.getHours() * 60 + chosen.getMinutes());
  return <View>
    {Platform.OS === 'ios' ? <Row title={label} value={<DateTimePicker accessibilityLabel={label} value={date} disabled={disabled}
      mode="time" display="compact" accentColor={air.blue} themeVariant={air.dark ? 'dark' : 'light'} onValueChange={change} />} />
      : <Row title={label} disabled={disabled} value={clock(date)}
        onPress={() => DateTimePickerAndroid.open({ mode: 'time', value: date, onValueChange: change })} />}
    {wrong && <ErrorOutline radius={14} />}
  </View>;
}
