import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { clock, moment, shortDate } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { Row } from '../settings/Rows';
import { ErrorText, rounded } from '../ui/Air';
import { Modal } from '../ui/Modal';
import { Question, type AboutEmail } from '../ui/Question';
import { useNow } from '../ui/useNow';
import { Sentence } from '../ui/Words';
import { scheduleIssue } from './timeline.ts';

/** When an email goes out. `original`: the time it has now, which is not a choice. */
export function SendTime({ email, text, value, original, action, gone, choose, close }: {
  email: AboutEmail; text?: string; value: string; original?: string;
  /** What the button does with the time. */
  action: string;
  /** The email changed while this was open. */
  gone: boolean;
  choose: (sendAt: string) => void; close: () => void;
}) {
  const air = useAttention();
  const [at, setAt] = useState(value);
  const now = useNow(15_000);
  const issue = scheduleIssue(at, original, now);
  const date = new Date(at);
  function change(_: unknown, chosen: Date) {
    const next = new Date(chosen);
    next.setSeconds(0, 0);
    setAt(next.toISOString());
  }
  // It names an email, and a modal would lie above the app lock.
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') close(); });
    return () => listener.remove();
  }, [close]);
  // The safe area of the window: inside a tab it would end above the tab bar.
  return <Modal transparent animationType="none" onRequestClose={close}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <Question title={t('When should it go out?')} text={text} email={email} cancel={close} choices={[
        { label: action, id: 'activity-save-time', kind: 'main', disabled: gone || !!issue, press: () => choose(at) },
        { label: t('Cancel'), id: 'activity-close-time', kind: 'quiet', press: close },
      ]} above={gone ? <ErrorText message={t('This email just changed. Close this to see how it is now.')} />
        // Always a line, or the sheet would jump under the finger that turns the wheel. The day of the week is only here.
        : <Sentence accessibilityLiveRegion="polite" testID="activity-moment" style={[s.moment, { color: issue ? air.muted : air.body }]}>{issue ?? moment(at)}</Sentence>}>
        <View style={[s.time, { backgroundColor: air.page }]}>
          {(['date', 'time'] as const).map(mode => {
            const title = mode === 'date' ? t('Date') : t('Time');
            const options = { value: date, mode, onValueChange: change,
              ...(mode === 'date' ? { minimumDate: new Date(now), maximumDate: new Date(now + 365 * 86400000) } : {}) };
            return Platform.OS === 'ios'
              ? <Row key={mode} title={title} value={<DateTimePicker {...options} display="compact" testID={'activity-' + mode}
                accessibilityLabel={mode === 'date' ? t('Send date') : t('Send time')} themeVariant={air.dark ? 'dark' : 'light'} accentColor={air.blue} />} />
              : <Row key={mode} id={'activity-' + mode} title={title} detail={mode === 'date' ? shortDate(date) : clock(date)}
                onPress={() => DateTimePickerAndroid.open(options)} />;
          })}
        </View>
      </Question>
    </SafeAreaProvider>
  </Modal>;
}

const s = StyleSheet.create({
  time: { ...rounded, borderRadius: 16, overflow: 'hidden' },
  moment: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
