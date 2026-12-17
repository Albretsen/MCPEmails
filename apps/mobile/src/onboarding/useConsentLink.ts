import { production, isHosted } from '../auth/deployment.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { parseTicket, type Ticket } from './consentFlow';

export type ConsentLink = { ticket: Ticket; close: () => void };
export const supportsConnectorConsent = Platform.OS === 'ios' && (production || process.env.EXPO_PUBLIC_AUTH_ENV === 'staging' &&
  (__DEV__ || process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'managed-staging-release') &&
  process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'wwsstwvvkjfqmuuasecu' &&
  process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://wwsstwvvkjfqmuuasecu.supabase.co');

// Ephemeral only. Never serialize a ticket into React Navigation, progress,
// secure storage or a URL handler for another feature.
export function useConsentLink(auth: ReturnType<typeof useAuth>, preview: boolean): ConsentLink | undefined {
  const initial = useRef(true);
  const account = useRef(auth.userId);
  const [ticket, setTicket] = useState<Ticket & { owner: string | null }>();
  const close = useCallback(() => setTicket(undefined), []);
  const eligible = supportsConnectorConsent && !preview && !auth.automatic && isHosted(auth.environment) &&
    ['restoring', 'unlocking', 'locked', 'signedIn'].includes(auth.status);
  useLayoutEffect(() => {
    account.current = auth.userId;
    if (!ticket) return;
    if (ticket.owner && ticket.owner !== auth.userId) close();
    else if (!ticket.owner && auth.userId) setTicket({ ...ticket, owner: auth.userId });
  }, [auth.userId, ticket, close]);
  useEffect(() => {
    if (!eligible) { initial.current = false; close(); return; }
    let active = true;
    let opened = false;
    const receive = (value: string | null) => {
      const next = parseTicket(value);
      if (!active || !next) return;
      opened = true;
      const requested = { ...next, owner: account.current };
      setTicket(old => old && old.expires > Date.now() ? old : requested);
    };
    const subscription = Linking.addEventListener('url', ({ url }) => receive(url));
    if (initial.current) void Linking.getInitialURL().then(url => {
      if (!active) return;
      initial.current = false;
      if (!opened) receive(url ?? null);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, [eligible, close]);
  useEffect(() => {
    if (!ticket) return;
    const timer = setTimeout(close, Math.max(ticket.expires - Date.now(), 0));
    return () => clearTimeout(timer);
  }, [ticket, close]);
  return eligible && ticket?.owner && ticket.owner === auth.userId && auth.status === 'signedIn' ? { ticket, close } : undefined;
}
