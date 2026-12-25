import { t } from '../i18n/index.ts';
import { ActivityIndicator, Linking } from 'react-native';
import { Mark, Row, RowError, Section } from '../settings/Rows';
import { usePushPreference } from './useApprovalPush';

export function PushPreference({ several }: { several?: boolean }) {
  const { state, enable, disable } = usePushPreference();
  const detail = {
    on: t('On · Tap to turn off'),
    off: t('Turn on notifications'),
    denied: t('Allow notifications in device settings'),
    busy: t('Updating…'),
    waiting: t('Waiting for notification setup'),
    unavailable: t('Push unavailable on this build or device'),
    error: t('Turn on notifications'),
    retryOff: t('On · Tap to turn off'),
  }[state];
  const press = state === 'denied' ? () => void Linking.openSettings()
    : state === 'busy' || state === 'unavailable' ? undefined
    : state === 'on' || state === 'retryOff' ? disable : enable;
  return <Section label={t('This device')} note={t('Includes a reminder before a request expires and an alert when a mailbox needs to be reconnected.')
    + ' ' + t('You’ll still see new requests in the app when phone notifications are off.')
    + (several ? ' ' + t('Each workspace has its own setting. You get notifications from every workspace where it’s on.') : '')}>
    <Row title={t('Approval requests')} detail={detail} id="approval-push"
      icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
      end={state === 'busy' ? <ActivityIndicator /> : undefined} onPress={press} />
    {state === 'error' && <RowError message={t('Couldn’t connect. Tap to retry.')} />}
    {state === 'retryOff' && <RowError message={t('Couldn’t turn off. Tap to retry.')} />}
    {state === 'waiting' && <Row title={t('Cancel notification setup')} tone="blue" onPress={disable} />}
  </Section>;
}
