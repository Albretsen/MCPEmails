import { useState } from 'react';
import type { useAuth } from '../auth/useAuth';
import { openSetupPage, type SetupDestination } from '../onboarding/services';
import { Mark, Row, Section } from './Rows';

export function WebSettings({ auth, workspaceId, refresh }: { auth: ReturnType<typeof useAuth>; workspaceId?: string; refresh?: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function launch(target: SetupDestination) {
    setPending(true);
    setError(!await openSetupPage(auth, target));
    setPending(false);
  }
  return <Section label="On the web" note={error ? 'Couldn’t open your browser. Try again.' :
    'Check the account in your browser before confirming changes. Deleting it closes all workspaces you own.'}>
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
