import { guideCopy } from './access-guide.mjs';
import { providers as contactNames } from '../contacts/policy.mjs';

export const calendarNames = {
  graph:'Microsoft Outlook', google:'Google Calendar', icloud:'Apple iCloud',
  fastmail:'Fastmail', migadu:'Migadu', mailbox:'mailbox.org', zoho:'Zoho Calendar',
  custom:'Nextcloud / CalDAV',
};
const books = {...contactNames, carddav:'CardDAV (Apple iCloud, Yahoo, AOL, Zoho, Fastmail, Migadu, mailbox.org, GMX, WEB.DE, Nextcloud, …)'};

export default function AccessGuide({locale, providers, contacts = false, writes = false, children}) {
  const t = guideCopy(locale);
  const names = contacts ? books : calendarNames;
  const available = providers.filter(id => Object.hasOwn(names,id)).map(id => names[id]);
  return <details className="calendar-help">
    <summary>{t.summary}</summary>
    <p>{contacts ? t.contacts : t.calendar}</p>
    <p>{t.storage}</p>
    {!contacts && writes && <p>{t.retention}</p>}
    {!!available.length && <>
      <strong>{t.providers}</strong>
      <p>{available.join(' · ')}</p>
      {children}
      <p>{contacts ? t.search : t.limits}</p>
      {!contacts && writes && <p>{t.writes} {t.safety}</p>}
    </>}
    <p>{t.visibility}</p>
    <div className="calendar-actions">
      <a href="/dashboard/security">{t.history} →</a>
      <a href="/dashboard/usage">{t.usage} →</a>
    </div>
  </details>;
}
