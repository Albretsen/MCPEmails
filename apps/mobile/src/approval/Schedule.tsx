import { clock, moment, shortDate, startOfDay } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { Row, RowError, Section } from '../settings/Rows';
import { useNow } from '../ui/useNow';
import { quickTimes, scheduleError, tomorrowAtNine } from './scheduleUtils';

type Props = { value: string | null; onChange: (value: string | null) => void;
  /** Brings the date and time, which open below the choices, into view. */
  reveal: () => void };

const day = 24 * 60 * 60_000;

export function Schedule({ value, onChange, reveal }: Props) {
  const air = useAttention();
  const now = useNow();
  // They stay the same under a finger, but not for long: an hour from now has to be about an hour. A chosen one says its time as well.
  const [since, setSince] = useState(now);
  const choices = useMemo(() => quickTimes(new Date(since)), [since]);
  const quick = choices.some(({ at }) => at === value);
  if (Math.abs(now - since) > (quick ? 30 : 5) * 60_000) setSince(now);
  /** The date and time are chosen by hand, also when they happen to be one of the choices. */
  const [picked, setPicked] = useState(false);
  const own = value !== null && (picked || !quick);
  const date = new Date(value && Number.isFinite(Date.parse(value)) ? value : tomorrowAtNine());
  const error = scheduleError(value, now);

  // Once they have their size, and once the keyboard has given its room back.
  // The native list learns of either a moment after this screen does.
  const opened = useRef(0);
  const keyboard = useRef<{ remove: () => void }>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => { keyboard.current?.remove(); clearTimeout(timer.current); }, []);
  function soon() {
    clearTimeout(timer.current);
    timer.current = setTimeout(reveal, 100);
  }
  function choose(next: string | null, byHand = false) {
    keyboard.current?.remove();
    clearTimeout(timer.current);
    opened.current = byHand ? Date.now() : 0;
    keyboard.current = byHand && Keyboard.isVisible() ? Keyboard.addListener('keyboardDidHide', () => {
      keyboard.current?.remove();
      soon();
    }) : undefined;
    Keyboard.dismiss();
    setPicked(byHand);
    onChange(next);
  }

  const wholeMinute = (at: Date) => new Date(new Date(at).setSeconds(0, 0)).toISOString();
  function change(_: unknown, at: Date) {
    setPicked(true);
    onChange(wholeMinute(at));
  }
  // Whole days: a limit in the middle of one would change the time that was chosen.
  const today = startOfDay(now);
  const options = (mode: 'date' | 'time') => ({ value: date, mode, onValueChange: change, ...(mode === 'date' ? {
    minimumDate: new Date(today), maximumDate: new Date(Math.max(today + 365 * day - 1, +date)),
  } : {}) });
  function pick() {
    if (Platform.OS === 'ios') return choose(date.toISOString(), true);
    Keyboard.dismiss();
    // One dialog after the other. Nothing changes when either is left.
    DateTimePickerAndroid.open({ ...options('date'), onValueChange: (_, at) =>
      DateTimePickerAndroid.open({ ...options('time'), value: at, onValueChange: (_, at) => choose(wholeMinute(at), true) }) });
  }

  return <View onLayout={() => { if (Date.now() - opened.current < 600) soon(); }}>
    <Section label={t('Send')}>
      <Row id="schedule-now" title={t('Now')} selected={value === null} onPress={() => choose(null)} />
      {choices.map(({ id, label, at }) => <Row key={id} id={'schedule-' + id} title={label} selected={!own && at === value} onPress={() => choose(at)} />)}
      <Row id="schedule-later" title={t('Choose a date and time')} detail={own && !error ? moment(date, new Date(now)) : undefined} selected={own} onPress={pick} />
      {own && (['date', 'time'] as const).map(mode => {
        const title = mode === 'date' ? t('Date') : t('Time');
        const label = mode === 'date' ? t('Send date') : t('Send time');
        return Platform.OS === 'ios' ?
          <Row key={mode} title={title} value={<DateTimePicker {...options(mode)} display="compact" testID={'schedule-' + mode} accessibilityLabel={label}
            themeVariant={air.dark ? 'dark' : 'light'} accentColor={air.blue} />} /> :
          <Row key={mode} id={'schedule-' + mode} title={title} detail={mode === 'date' ? shortDate(date) : clock(date)}
            onPress={() => { Keyboard.dismiss(); DateTimePickerAndroid.open(options(mode)); }} />;
      })}
      {error && <RowError message={error} />}
    </Section>
  </View>;
}
