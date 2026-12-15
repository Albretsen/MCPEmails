'use client';

import { useAir } from '@/components/AirProvider';
import { Link } from '@/i18n/navigation';

export default function Wordmark({ footer = false }) {
  const air = useAir();
  if (footer) return air
    ? <Link className="air-wordmark" href="/">MCPEmails</Link>
    : <img src="/logo-mark-dark.svg" width="48" height="48" alt="MCPEmails" />;
  if (air) return <span className="air-wordmark">MCPEmails</span>;
  return <>
    <img className="logo-light" src="/logo-wordmark.svg" width="280" height="48" alt="MCPEmails" />
    <img className="logo-dark" src="/logo-wordmark-dark.svg" width="280" height="48" alt="MCPEmails" />
  </>;
}
