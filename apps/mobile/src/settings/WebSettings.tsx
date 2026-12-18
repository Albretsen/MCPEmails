import { production } from '../auth/deployment';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { useState } from 'react';
import { Switch } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage, type SetupDestination } from '../onboarding/services';
import { Mark, Row, Section } from './Rows';

export function WebSettings({ auth, workspaceId, refresh, external, setExternal }: {
  auth: ReturnType<typeof useAuth>; workspaceId?: string; refresh?: () => void;
  external: boolean; setExternal: (value: boolean) => void;
}) {
  const browserSignal = useBrowserLifetime(auth, workspaceId);
  const navigation = useNavigation();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function launch(target: SetupDestination) {
    setPending(true);
    const accepted = await openSetupPage(auth, target, undefined, { signal: browserSignal(), workspaceId, external, current: navigation.isFocused });
    if (accepted) refresh?.();
    setError(!accepted);
    setPending(false);
  }
  return <Section label="On the web" note={error ? 'Browser closed or unavailable. Try again or switch browsers.' :
    'Deleting your account closes all workspaces you own.'}>
    <Row title={production ? 'External browser for privacy and deletion' : 'Use external browser'} detail={production ? 'Dashboard links always open in your browser. Use the same account and workspace.' : external ? 'Use the same account and workspace as on your phone.' : 'Open here with your account. Close the browser to return.'}
      end={<Switch testID="web-external" accessibilityLabel="Use external browser" disabled={pending}
        value={external} onValueChange={setExternal} />} />
    {([['security', 'Security and sessions'], ['mailbox', 'Manage inboxes'], ['keys', 'API keys'],
      ['members', 'Workspace members'], ['privacy', 'Privacy policy']] as const).map(([key, title]) =>
      <Row key={key} id={'web-' + key} title={title} disabled={pending}
        icon={<Mark name={{ ios: 'arrow.up.right', android: 'open_in_new' }} />} onPress={() => void launch(key)} />)}
    <Row id="web-delete-account" title="Delete account" tone="error" disabled={pending}
      detail="Review what will be deleted in your browser"
      icon={<Mark name={{ ios: 'trash', android: 'delete' }} tone="error" />}
      onPress={() => void launch('deleteAccount')} />
  </Section>;
}
