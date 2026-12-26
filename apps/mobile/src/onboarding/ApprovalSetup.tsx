import type { useAuth } from '../auth/useAuth';
import { t } from '../i18n/index.ts';
import { PhoneNotifications } from '../settings/AskFirst';
import { inboxState } from '../settings/feedState.ts';
import type { PreferencePage, Store } from '../settings/presentation';
import { Mark, Page, Row, Section, Unlinked } from '../settings/Rows';
import { knownAssistants } from './assistantStatus';
import { sendingState } from './firstApproval';
import { displayName } from './instructions';
import { type Assistant, clientIds } from './model';
import { type Decision, practiceReceipt } from './practice';
import { usePracticeCard } from './PracticeReview';
import { SetupMark } from './SetupMark';
import { useAssistantStatus } from './useAssistantStatus';

/** How approvals are set up now. Every row opens the place that changes it. */
export function ApprovalSetup({ auth, store, refresh, refreshing, practice, connect, openAssistant, openSettings }: {
  auth: ReturnType<typeof useAuth>; store: Store; refresh: () => void; refreshing: boolean;
  practice: { open: () => void; answer?: Decision };
  /** Missing when this person can't connect inboxes here. */
  connect?: () => void;
  openAssistant: (name?: Assistant) => void;
  openSettings: (page: PreferencePage) => void;
}) {
  const { status, unavailable, mismatch, retry } = useAssistantStatus(auth, store.data.workspaceId, 'guide');
  const { mailboxes } = store.data;
  usePracticeCard();
  return <Page id="approval-setup" failed={store.stale} refreshing={refreshing} refresh={() => { refresh(); void retry(); }}>
    <Section label={t('Inboxes')}>
      {mailboxes.map((box, i) => {
        const { text, asks, page } = sendingState(store, box);
        const state = inboxState(store.data, box);
        return <Row key={box.id} id={'setup-rule-' + i} title={box.email} detail={text} onPress={() => openSettings(page)}
          icon={state === 'attention' ? <Unlinked />
            : <Mark name={{ ios: 'envelope', android: 'mail' }} tone={asks || state === 'unfinished' ? 'blue' : 'amber'} />} />;
      })}
      {connect ? <Row id="setup-open-inbox" title={t('Connect an inbox')} tone="blue" onPress={connect} />
        : !mailboxes.length && <Row title={t('No inboxes')} detail={t('Ask a workspace owner or admin to connect an inbox.')} />}
    </Section>
    <Section label={t('Assistants')}>
      {status ? knownAssistants(status).map(({ name, state }) => <Row key={name} id={'setup-assistant-' + clientIds[name]}
          title={displayName(name)} detail={state.text} icon={<SetupMark name={name} />} onPress={() => openAssistant(name)} />)
        : unavailable || mismatch
          ? <Row id="setup-check-assistant" title={t('Couldn’t check your assistants. Try again.')} tone="blue" onPress={() => void retry()} />
          : <Row title={t('Checking…')} />}
      <Row id="setup-open-assistant" title={t('Connect an assistant')} tone="blue" onPress={() => openAssistant()} />
    </Section>
    <Section label={t('Notifications')}><PhoneNotifications id="setup-notify" /></Section>
    <Section label={t('Practice')}>
      <Row id="setup-practice" title={practice.answer ? t('Practice again') : t('Try a practice request')}
        detail={practice.answer ? practiceReceipt(practice.answer) : t('Practice only · No email will be sent')} onPress={practice.open} />
    </Section>
  </Page>;
}
