import { t } from '../i18n/index.ts';
import { production } from '../auth/deployment';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage } from '../onboarding/services';
import { ErrorText } from '../ui/Air';
import { Mark, Row, Section } from './Rows';

const tasks = [
  ['security', t('Security and sessions'), t('Review devices and audit activity')],
  ['mailbox', t('Advanced mailbox settings'), t('Manage identities and server settings')],
  ['keys', t('API keys and access'), t('Review assistant permissions and inboxes')],
  ['members', t('Workspace members'), t('Check roles and shared access')],
  ['privacy', t('Privacy policy'), t('Read how MCPEmails handles data')],
  ['deleteAccount', t('Delete account'), t('Review the consequences before confirming')],
] as const;
type Task = typeof tasks[number];
type Target = Task[0];
const requiredBrowser = (target: Target) => production && target !== 'privacy' && target !== 'deleteAccount';

export function WebSettings({ auth, workspaceId, refresh }: {
  auth: ReturnType<typeof useAuth>; workspaceId?: string; refresh?: () => void;
}) {
  const browserSignal = useBrowserLifetime(auth, workspaceId);
  const navigation = useNavigation();
  const [pending, setPending] = useState<Target>();
  const [last, setLast] = useState<{ task: Task; external: boolean; failed: boolean }>();
  const returning = useRef<AbortSignal | undefined>(undefined);
  const busy = useRef(false);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active' || !returning.current) return;
      const signal = returning.current;
      returning.current = undefined;
      if (!signal.aborted && navigation.isFocused()) refresh?.();
    });
    return () => listener.remove();
  }, [navigation, refresh]);
  async function launch(task: Task, external = requiredBrowser(task[0])) {
    const signal = browserSignal();
    if (busy.current || signal?.aborted || !navigation.isFocused()) return;
    const target = task[0];
    busy.current = true;
    setPending(target);
    setLast(undefined);
    let dismissed = false;
    const current = () => !signal?.aborted && navigation.isFocused();
    const accepted = await openSetupPage(auth, target, undefined, {
      signal, workspaceId, external, current,
      onDismiss: () => { dismissed = true; },
      onRetry: () => { if (current()) void launch(task, external); },
    });
    busy.current = false;
    setPending(undefined);
    if (!current()) return;
    if (external && accepted) returning.current = signal;
    else if (accepted || dismissed) refresh?.();
    setLast({ task, external, failed: !accepted && !dismissed });
  }
  return <>
    <Section label={t('On the web')} note={production
      ? t('Dashboard pages open in your browser. Use the same account and workspace as on this device.')
      : t('Close the page to return. You can reopen that task in your browser if sign-in gets interrupted.')}>
      {tasks.map(task => {
        const [target, title, detail] = task;
        const removal = target === 'deleteAccount';
        return <Row key={target} id={removal ? 'web-delete-account' : 'web-' + target}
          title={title} detail={pending === target ? t('Opening…') : detail}
          tone={removal ? 'error' : 'ink'} disabled={!!pending}
          icon={removal ? <Mark name={{ ios: 'trash', android: 'delete' }} tone="error" />
            : <Mark name={{ ios: 'arrow.up.right', android: 'open_in_new' }} />}
          onPress={() => void launch(task)} />;
      })}
    </Section>
    <ErrorText message={last?.failed ? t('Couldn’t open this page. Check your connection and retry.') : null} />
    {last && <Section label={last.task[1]}>
      <Row id="web-retry" title={last.external ? t('Open again') : t('Open in external browser')}
        detail={last.task[0] === 'privacy' ? undefined : t('Use the same account and workspace as on this device.')}
        onPress={() => void launch(last.task, true)} />
    </Section>}
  </>;
}
