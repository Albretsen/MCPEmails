import { t } from '../i18n/index.ts';
import { useNavigation } from '@react-navigation/native';
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState } from 'react-native';
import { useAttention } from '../attention/theme';
import { production } from '../auth/deployment';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage } from '../onboarding/services';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { SymbolView } from '../ui/Symbol';
import { Row, RowError } from './Rows';

type Target = 'security' | 'mailbox' | 'keys' | 'members' | 'automations' | 'privacy' | 'deleteAccount';
/** These two open inside the app, everywhere. A release app shows no other page of the dashboard itself. */
const leaves = (target: Target) => production && target !== 'privacy' && target !== 'deleteAccount';

/** Opens pages of the website from Settings, one at a time. `refresh` runs once the person is back: anything can have changed there. */
export function useWebPage(auth: ReturnType<typeof useAuth> | undefined, workspaceId: string, refresh?: () => void) {
  const lifetime = useBrowserLifetime(auth, workspaceId);
  const navigation = useNavigation();
  const [opening, setOpening] = useState<string>();
  const [failed, setFailed] = useState<string>();
  const busy = useRef(false);
  const away = useRef<AbortSignal | undefined>(undefined);
  const latest = useRef(refresh);
  useLayoutEffect(() => { latest.current = refresh; });
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      const signal = away.current;
      if (state !== 'active' || !signal) return;
      away.current = undefined;
      if (!signal.aborted) latest.current?.();
    });
    return () => listener.remove();
  }, []);
  /** `id`: the row that was tapped. It shows that the page opens, or why it didn't. */
  async function open(target: Target, id: string, { mailboxId, external = leaves(target) }: { mailboxId?: string; external?: boolean } = {}) {
    const signal = lifetime();
    const current = () => !signal?.aborted && navigation.isFocused();
    if (!auth || busy.current || !signal || !current()) return;
    busy.current = true;
    setOpening(id);
    setFailed(undefined);
    let dismissed = false;
    const opened = await openSetupPage(auth, target, undefined, {
      signal, workspaceId, mailboxId, external, current,
      onDismiss: () => { dismissed = true; },
      onRetry: () => { if (current()) void open(target, id, { mailboxId, external }); },
    });
    busy.current = false;
    if (signal.aborted) return;
    setOpening(undefined);
    // The phone's browser answers when it opens, not when the person comes back.
    if (opened && external) away.current = signal;
    else if (opened || dismissed) latest.current?.();
    else if (navigation.isFocused()) setFailed(id);
  }
  return { open, opening, failed };
}

export type WebPage = ReturnType<typeof useWebPage>;

/** A row that opens a page of the website. An arrow at the end says that it leaves the app. */
export function WebRow({ web: { open, opening, failed }, target, id, mailboxId, ...row }: Omit<ComponentProps<typeof Row>, 'id' | 'end' | 'onPress'> & {
  web: WebPage; target: Target; id: string; mailboxId?: string;
}) {
  const air = useAttention();
  return <>
    <Row {...row} id={id} onPress={() => void open(target, id, { mailboxId })}
      end={opening === id ? <ActivityIndicator accessibilityLabel={t('Opening…')} color={air.blue} />
        : leaves(target) ? <SymbolView name={{ ios: 'arrow.up.right', android: 'open_in_new' }} size={16} tintColor={air.muted} /> : undefined} />
    {failed === id && <RowError message={t('Couldn’t open this page. Check your connection and try again.')} />}
    {/* The way that always works. Deleting an account must never depend on the page inside the app. */}
    {failed === id && !leaves(target) && <Row id="web-retry" title={t('Open in your browser')} tone="blue"
      onPress={() => void open(target, id, { mailboxId, external: true })} />}
  </>;
}
