import { t, dateLocale } from '../i18n/index.ts';
import { Touch, space } from '../ui/Touch';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { AppState, Keyboard, Platform, StyleSheet, Text, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { scheduleError, tomorrowAtNine } from './scheduleUtils';

type Props = { value: string | null; onChange: (value: string | null) => void };

export function Schedule({ value, onChange }: Props) {
  const air = useAttention();
  const [now, setNow] = useState(Date.now);
  const later = value !== null;
  useEffect(() => {
    if (!later) return;
    let clock: ReturnType<typeof setInterval> | undefined;
    const update = () => {
      clearInterval(clock);
      if (AppState.currentState === 'active') {
        setNow(Date.now());
        clock = setInterval(() => setNow(Date.now()), 15000);
      }
    };
    update();
    const listener = AppState.addEventListener('change', update);
    return () => { listener.remove(); clearInterval(clock); };
  }, [later]);
  const date = new Date(value && Number.isFinite(Date.parse(value)) ? value : tomorrowAtNine());
  const error = scheduleError(value, now);

  function change(_: unknown, selected: Date) {
    const next = new Date(selected);
    next.setSeconds(0, 0);
    onChange(next.toISOString());
    setNow(Date.now());
  }

  return (
    <View style={[panel, s.card, { backgroundColor: air.paper }]}>
      <View style={s.row}>
        <Text style={{ color: air.body, fontSize: 16 }}>{t('Send')}</Text>
        <View style={[s.row, s.segment, { backgroundColor: air.page }]}>
          {['Now', 'Later'].map((label, index) => {
            const selected = later === Boolean(index);
            return (
              <Touch key={label} testID={'schedule-' + label.toLowerCase()} accessibilityRole="button"
                accessibilityState={{ selected }}
                onPress={() => {
                  Keyboard.dismiss();
                  if (selected) return;
                  feedback();
                  setNow(Date.now());
                  onChange(index ? tomorrowAtNine() : null);
                }}
                style={[s.choice, selected && { backgroundColor: air.paper }]}>
                <Text style={{ fontWeight: '600', color: selected ? air.blue : air.body }}>{t(label)}</Text>
              </Touch>
            );
          })}
        </View>
      </View>
      {later && <>
        <View style={[s.row, { borderTopColor: air.line, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 }]}>
          {(['date', 'time'] as const).map(mode => {
            const minimumDate = mode === 'date' ? new Date(now) : undefined;
            const label = mode === 'date' ? t('Send date') : t('Send time');
            return Platform.OS === 'ios' ?
              <DateTimePicker key={mode} value={date} mode={mode} display="compact" minimumDate={minimumDate}
                testID={'schedule-' + mode} accessibilityLabel={label} themeVariant={air.dark ? 'dark' : 'light'}
                accentColor={air.blue} onValueChange={change} /> :
              <Touch key={mode} testID={'schedule-' + mode} accessibilityRole="button" accessibilityHint={label}
                style={[s.choice, { backgroundColor: air.wash }]}
                onPress={() => {
                  Keyboard.dismiss();
                  DateTimePickerAndroid.open({ value: date, mode, minimumDate, onValueChange: change });
                }}>
                <Text style={{ color: air.blue, fontSize: 16 }}>
                  {mode === 'date' ? date.toLocaleDateString(dateLocale, { dateStyle: 'medium' })
                    : date.toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' })}
                </Text>
              </Touch>;
          })}
        </View>
        <Text style={{ color: air.muted }}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</Text>
        {error && <Text accessibilityLiveRegion="polite" style={{ color: air.error }}>{error}</Text>}
      </>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { paddingHorizontal: space[16], paddingVertical: space[12], gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  segment: { borderCurve: 'continuous', padding: 3, borderRadius: 13, gap: space[2] },
  choice: { borderCurve: 'continuous', paddingHorizontal: space[16], minHeight: 44, justifyContent: 'center', borderRadius: 10 },
});
