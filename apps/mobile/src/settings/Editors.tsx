import { t } from '../i18n/index.ts';
import { useIsFocused } from '@react-navigation/native';
import { useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { Switch } from '../ui/Switch';
import { confirmRule } from './confirmRule';
import { Row, Section } from './Rows';
import type { Mailbox, NotificationPreferences, Policy } from './contract';
import { canSelect, choice, displayedNotifications, displayedRule, groupedRules, notificationsLocked, relaxesRule, ruleOptions, ruleText, type Store } from './presentation';

type Props = { box: Mailbox; store: Store };

/** What happens to an email the assistant wants to send from this inbox. */
export function RuleEditor({ box, store }: Props) {
  const focused = useIsFocused();
  const { data } = store;
  const selected = displayedRule(store, box);
  const grouped = groupedRules(store, Platform.OS);
  const blocked = store.stale || (store.saving && store.pendingRule?.id !== box.id);
  // Invalidate an open confirmation on blur, scope changes, loss of access
  // or a new displayed policy. Acknowledging the previous optimistic tap
  // does not change that selection and must not invalidate this alert.
  const confirmation = useRef<symbol | null>(null);
  useLayoutEffect(() => () => { confirmation.current = null; }, [
    focused, blocked, selected, grouped, data.user.id, data.workspaceId, data.canWrite,
    data.chatEnabled, box.id, box.email, box.canEdit, box.status,
  ]);
  function select(policy: Policy) {
    if (!focused || blocked || policy === selected || !canSelect(data, box, policy)) return;
    const token = Symbol();
    confirmation.current = token;
    function apply() {
      if (confirmation.current !== token) return;
      confirmation.current = null;
      void store.save(box.id, { policy, expectedPolicy: selected });
    }
    if (!relaxesRule(store, box, policy)) return apply();
    confirmRule(store, box, policy, grouped, apply);
  }
  const shown = choice(selected, grouped);
  const edit = data.canWrite && box.canEdit;
  return <>
    <Section label={box.email} note={edit ? t('Workspace rules can still require approval.') : t('Ask a workspace owner to change this.')}>
      {ruleOptions(selected, grouped, data.chatEnabled).map(key => {
        const [title, detail] = ruleText(key, grouped, data.chatEnabled);
        return <Row key={key} id={'rule-' + key} title={title} detail={detail} selected={shown === key}
          disabled={!canSelect(data, box, key) || blocked}
          onPress={() => { if (shown !== key) select(key === 'dashboard' && grouped && box.policy === 'inline' ? 'inline' : key); }} />;
      })}
    </Section>
    {grouped && shown === 'dashboard' && <Section>
      <Row title={t('Show the request in the chat too')} detail={t('In assistants that can show it.')}
        end={<Switch testID="rule-inline" accessibilityLabel={t('Show the request in the chat too')}
          disabled={!edit || blocked} value={selected === 'inline'} onValueChange={on => select(on ? 'inline' : 'dashboard')} />} />
    </Section>}
  </>;
}

/** What browsers show when an email arrives in this inbox. The details also decide what a notification on an iPhone shows when it is held. */
export function BrowserSwitches({ box, store }: Props) {
  const { enabled, payloadMode } = displayedNotifications(store, box);
  const locked = notificationsLocked(store);
  const save = (notifications: Partial<NotificationPreferences>) => void store.save(box.id, { notifications });
  return <Section note={t('Shown in browsers where you turned on notifications.')}>
    <Row title={t('New mail in your browser')} end={<Switch testID="web-notifications" accessibilityLabel={t('New mail in your browser')}
      disabled={locked} value={enabled} onValueChange={on => save({ enabled: on })} />} />
    <Row title={t('Show message details')} detail={Platform.OS === 'ios'
      ? t('Sender and subject in your browser. Also the email when you hold a notification on this phone.') : t('Sender and subject in your browser.')}
      end={<Switch testID="show-details" accessibilityLabel={t('Show message details')} disabled={locked}
        value={payloadMode === 'rich'} onValueChange={rich => save({ payloadMode: rich ? 'rich' : 'private' })} />} />
  </Section>;
}
