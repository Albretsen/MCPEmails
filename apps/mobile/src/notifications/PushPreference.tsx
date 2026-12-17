import { ActivityIndicator, Linking } from 'react-native';
import { Mark, Row, Section } from '../settings/Rows';
import { usePushPreference } from './useApprovalPush';

export function PushPreference() {
  const { state, enable, disable } = usePushPreference();
  const detail = {
    on: 'On · Tap to turn off',
    off: 'Turn on notifications',
    denied: 'Allow notifications in device settings',
    busy: 'Updating…',
    waiting: 'Waiting for staging delivery setup',
    unavailable: 'Push unavailable on this build or device',
    error: 'Couldn’t connect. Tap to retry.',
    retryOff: 'Couldn’t turn off. Tap to retry.',
  }[state];
  const press = state === 'denied' ? () => void Linking.openSettings()
    : state === 'busy' || state === 'unavailable' ? undefined
    : state === 'on' || state === 'retryOff' ? disable : enable;
  return <Section label="This device" note="You’ll still see new requests in the app when phone notifications are off.">
    <Row title="Approval requests" detail={detail} id="approval-push"
      icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
      end={state === 'busy' ? <ActivityIndicator /> : undefined} onPress={press} />
    {state === 'waiting' && <Row title="Cancel notification setup" tone="blue" onPress={disable} />}
  </Section>;
}
