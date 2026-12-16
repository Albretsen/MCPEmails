'use client';
import {BusyLabel} from '../AccessFeedback';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { prepareDavAccess, confirmDavAccess } from './actions';
import { connectionMessage } from './health-copy.mjs';
import { davAccessCopy } from './dav-access-copy.mjs';

export default function DavAccess({c, t, keyLabel}) {
  const router = useRouter();
  const copy = davAccessCopy(useAppLocale()?.locale);
  const [challenge, setChallenge] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (Object.values(c.calendar_grants).includes('write')) return <p>{copy.grants}</p>;
  const write = !c.can_write;
  const action = write ? copy.enable : copy.disable;
  async function proceed() {
    setBusy(true);
    setError('');
    try {
      const result = challenge ? await confirmDavAccess(challenge)
        : await prepareDavAccess(c.id, c.grant_revision, write);
      if (result.challenge) return setChallenge(result.challenge);
      setChallenge('');
      if (result.status === 'saved') {
        router.push('/dashboard/calendars?status=saved' + (write ? '&configure=' + c.id : ''));
        router.refresh();
      } else {
        setError(connectionMessage({...t, davReadOnly:copy.davReadOnly}, result));
      }
    } catch {
      setChallenge('');
      setError(t.discoveryError);
    } finally {
      setBusy(false);
    }
  }
  return <div>
    {challenge && <div aria-live="polite">
      <strong>{action}</strong>
      <p><bdi>{c.account}</bdi> · <bdi>{keyLabel}</bdi></p>
      <p>{write ? copy.up : copy.down}</p>
    </div>}
    <div className="calendar-actions">
      <button type="button" value={challenge ? 'confirm-dav-access' : 'ask-dav-access'} disabled={busy} onClick={proceed}>
        <BusyLabel busy={busy}>{challenge ? copy.confirm : action}</BusyLabel>
      </button>
      {challenge && <button type="button" disabled={busy} onClick={() => setChallenge('')}>{t.cancelEdit}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
