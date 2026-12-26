import { t } from '../i18n/index.ts';
import type { PushState } from './pushController.ts';

/** What the switch for notifications shows. It moves at once: `wants` is what the last tap asked for. */
export function pushLook(state: PushState, wants: boolean) {
  return {
    on: state === 'busy' ? wants : state === 'on' || state === 'waiting' || state === 'retryOff',
    /** There is nothing to turn on here. */
    disabled: state === 'unavailable',
    /** What else there is to say. The phone's settings are one tap away when they are what stops it. */
    detail: state === 'denied' ? t('Allow notifications in device settings')
      : state === 'waiting' ? t('Waiting for notification setup')
      : state === 'unavailable' ? t('Notifications aren’t available on this phone.') : undefined,
    /** Why the switch went back. */
    error: state === 'error' ? t('Couldn’t turn on notifications. Check your connection and try again.')
      : state === 'retryOff' ? t('Couldn’t turn off notifications. Check your connection and try again.') : undefined,
  };
}
