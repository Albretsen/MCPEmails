import { t } from '../i18n/index.ts';
import { Mark, Row, RowError, Section } from '../settings/Rows';
import { Switch } from '../ui/Switch';
import { pushLook } from './pushLook.ts';
import { usePushPreference } from './useApprovalPush';

export function PushPreference({ several }: { several?: boolean }) {
  const { state, wants, elsewhere, subject, enable, disable, allow, showSubject } = usePushPreference();
  const { on, disabled, detail, error } = pushLook(state, wants);
  const denied = state === 'denied';
  return <Section label={t('Phone notifications')}
    note={t('You also get a reminder before a request expires, and a notification when an inbox needs to be reconnected.')
      + ' ' + t('You’ll still see new requests in the app when phone notifications are off.')
      + (several ? ' ' + t('Each workspace has its own setting. You get notifications from every workspace where it’s on.') : '')}>
    <Row title={t('Notify me on this phone')} detail={denied ? undefined : detail} id="approval-push"
      icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
      end={<Switch testID="approval-push-switch" accessibilityLabel={t('Notify me on this phone')} value={on} disabled={disabled}
        onValueChange={next => denied ? allow() : void (next ? enable() : disable())} />} />
    {denied && <Row title={detail!} tone="blue" id="allow-notifications" onPress={allow} />}
    {error && <RowError message={error} />}
    {subject && <Row title={t('Show the subject')} id="show-subject" disabled={!on && !elsewhere}
      detail={t('Notifications show the subject and who gets the email. Anyone who can see your phone can read them.')}
      icon={<Mark name={{ ios: 'eye', android: 'visibility' }} />}
      end={<Switch testID="show-subject-switch" accessibilityLabel={t('Show the subject')} disabled={!on && !elsewhere}
        value={subject === 'on' || subject === 'retryOff'} onValueChange={next => void showSubject(next)} />} />}
    {subject === 'error' && <RowError message={t('Couldn’t turn it on. Check your connection and try again.')} />}
    {subject === 'retryOff' && <RowError message={t('Couldn’t turn it off. Check your connection and try again.')} />}
  </Section>;
}
