'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { InboxStep } from '../../../../components/onboarding/steps/InboxStep';

export function MobileInbox({ scheme, safari, returned }) {
  const t = useTranslations('onboarding.steps.inbox.mobile');
  const [address, setAddress] = useState('');
  return <div className="phone-mailbox">
    {address || returned ? <div className="setup-existing" role="status">
      <h1>{address ? t('connected') : t('returned')}</h1>
      {address && <strong>{address}</strong>}
      <p>{t('verify')}</p>
    </div> : <InboxStep step="inbox" returnTo="/onboarding/mobile/inbox" onProof={setAddress} />}
    {safari ? <p className="setup-hint">{t('close')}</p>
      : <a className="setup-return" href={scheme + '://browser/complete'}>{t('back')}</a>}
  </div>;
}
