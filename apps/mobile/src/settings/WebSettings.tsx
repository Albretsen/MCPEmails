import { t } from '../i18n/index.ts';
import { production } from '../auth/deployment';
import type { useAuth } from '../auth/useAuth';
import { Mark, Section } from './Rows';
import { useWebPage, WebRow } from './web';

/** What only the website has. */
export function WebSettings({ auth, workspaceId, refresh }: {
  auth: ReturnType<typeof useAuth>; workspaceId: string; refresh?: () => void;
}) {
  const web = useWebPage(auth, workspaceId, refresh);
  return <>
    <Section label={t('On the web')} note={production ? t('These open in your browser. Use the same account there.') : undefined}>
      <WebRow web={web} target="security" id="web-security" title={t('Security and sessions')} detail={t('Devices and recent activity')}
        icon={<Mark name={{ ios: 'lock.shield', android: 'shield' }} />} />
      <WebRow web={web} target="mailbox" id="web-mailbox" title={t('More inbox settings')} detail={t('Signatures, folders and servers')}
        icon={<Mark name={{ ios: 'slider.horizontal.3', android: 'tune' }} />} />
      <WebRow web={web} target="keys" id="web-keys" title={t('Assistants and access')} detail={t('What each assistant can do')}
        icon={<Mark name={{ ios: 'key', android: 'key' }} />} />
      <WebRow web={web} target="members" id="web-members" title={t('Members')} detail={t('Roles and invitations')}
        icon={<Mark name={{ ios: 'person.2', android: 'group' }} />} />
    </Section>
    <Section>
      <WebRow web={web} target="privacy" id="web-privacy" title={t('Privacy policy')}
        icon={<Mark name={{ ios: 'hand.raised', android: 'privacy_tip' }} />} />
      <WebRow web={web} target="deleteAccount" id="web-delete-account" title={t('Delete account')} tone="error"
        icon={<Mark name={{ ios: 'trash', android: 'delete' }} tone="error" />} />
    </Section>
  </>;
}
