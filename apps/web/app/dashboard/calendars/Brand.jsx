import { appleHost, davHosts, zohoHosts } from './providers.mjs';

const names = {
  graph:'Microsoft Outlook', google:'Google Calendar', icloud:'Apple iCloud', nextcloud:'Nextcloud',
  zoho:'Zoho Calendar', mailbox:'mailbox.org', fastmail:'Fastmail', migadu:'Migadu', custom:'CalDAV',
};

export function brandFor({provider, account}) {
  if (provider !== 'caldav') return provider;
  const host = account.split(' · ').at(-1);
  if (host === appleHost) return 'icloud';
  if (zohoHosts.includes(host)) return 'zoho';
  return ['migadu','fastmail','mailbox'][davHosts.indexOf(host)] ?? 'custom';
}

export function providerName(connection) {
  return names[brandFor(connection)];
}

export default function Brand({kind}) {
  return <span className="calendar-brand" aria-hidden="true">
    {kind === 'graph' ? <svg width="24" height="24" viewBox="0 0 23 23">
      <path fill="#f25022" d="M0 0h11v11H0z"/><path fill="#7fba00" d="M12 0h11v11H12z"/>
      <path fill="#00a4ef" d="M0 12h11v11H0z"/><path fill="#ffb900" d="M12 12h11v11H12z"/>
    </svg> : kind === 'custom' || !Object.hasOwn(names,kind) ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M8 15h4"/>
      </svg>
      : <span style={{backgroundImage:'url(/calendar-providers/' + kind + '.png)'}}/>}
  </span>;
}
