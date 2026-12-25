import { t } from '../i18n/index.ts';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { useVerification } from '../approval/useVerification';
import type { useAuth } from '../auth/useAuth';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { openSetupPage } from '../onboarding/services';
import { ErrorText } from '../ui/Air';
import { LoadProblem } from '../ui/LoadProblem';
import { allowClient, changeMessage, ruleStatus, type Rule, type RuleAction, type Rules } from './allow';
import { Mark, Page, Row, Section } from './Rows';

export function AllowRules({ auth, workspaceId }: { auth: ReturnType<typeof useAuth>; workspaceId: string }) {
  const air = useAttention();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const lifetime = useBrowserLifetime(auth, workspaceId);
  const { request, userId } = auth;
  const client = useMemo(() => allowClient(request, { userId: userId!, workspaceId }), [request, userId, workspaceId]);
  const [list, setList] = useState<Rules>();
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [prompt, setPrompt] = useState<{ rule: Rule; action: 'resume' | 'remove' }>();
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState('');
  const running = useRef(false);
  const { verify, busy: verifying, error } = useVerification({ id: 'no-approval-rules', revision: 0, simulation: false });

  useEffect(() => {
    if (!focused) { setPrompt(undefined); return; }
    const controller = new AbortController();
    client.list(controller.signal).then(value => {
      if (controller.signal.aborted || running.current) return;
      setList(value);
      setFailed(false);
    }).catch(() => {
      if (!controller.signal.aborted) { setList(undefined); setFailed(true); }
    }).finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [client, focused, reads]);

  async function change(action: RuleAction, rule: Rule) {
    const signal = lifetime();
    if (running.current || !signal || signal.aborted || !focused) return;
    running.current = true;
    setBusy(rule.id);
    setFeedback('');
    try {
      const { result, rules } = await client.change(action, rule, signal);
      if (signal.aborted) return;
      setList(rules);
      setFeedback(changeMessage(result));
    } catch {
      if (signal.aborted) return;
      setFeedback(changeMessage(undefined));
      setReads(value => value + 1);
    } finally {
      running.current = false;
      if (!signal.aborted) setBusy('');
    }
  }

  async function edit() {
    const signal = lifetime();
    if (running.current || !signal || signal.aborted) return;
    running.current = true;
    setBusy('web');
    setFeedback('');
    let dismissed = false;
    const opened = await openSetupPage(auth, 'automations', undefined, {
      signal, workspaceId, current: navigation.isFocused, onDismiss: () => { dismissed = true; }, onRetry: () => void edit(),
    });
    running.current = false;
    if (signal.aborted) return;
    setBusy('');
    if (!opened && !dismissed) setFeedback(t('Couldn’t open this page. Check your connection and retry.'));
    setReads(value => value + 1);
  }

  const refresh = () => { setFeedback(''); setRefreshing(true); setReads(value => value + 1); };
  const locked = !!busy || verifying;
  const web = <Section>
    <Row id="allow-web" title={t('Edit on the web')} tone="blue" disabled={locked} onPress={() => void edit()}
      detail={t('Change addresses, automations, limits and sender checks')} />
  </Section>;
  if (!list) return <Page>
    {failed ? <LoadProblem id="allow-retry" title={t('Couldn’t load your rules.')}
      retry={() => { setFailed(false); setReads(value => value + 1); }} /> : <Section><Row title={t('Loading rules…')} /></Section>}
  </Page>;

  const { canManage, pausedAll, rules } = list;
  return <Page id="allow-rules" refresh={refresh} refreshing={refreshing}>
    <Text style={{ color: air.body, fontSize: 15, lineHeight: 21, marginHorizontal: 4 }}>
      {t('Automation forwards to these exact addresses go out without waiting for approval.')}
      {canManage ? '' : ' ' + t('Only workspace owners and admins can change these rules.')}
    </Text>
    {pausedAll && <Section><Row title={t('All rules are paused')} detail={t('Every forward waits for approval. Resume the rules on the web.')}
      icon={<Mark name={{ ios: 'pause.circle', android: 'pause_circle' }} tone="amber" />} /></Section>}
    {(error || !!feedback) && <ErrorText message={error || feedback} />}
    {!rules.length && <Section><Row title={t('No rules yet')}
      detail={t('When you approve an automation’s forward, you can choose to always allow its recipient.')} /></Section>}
    {rules.map(rule => <Section key={rule.id} label={rule.name}>
      <Row title={rule.recipients.join(', ')} detail={ruleStatus(rule, pausedAll)} id={'allow-rule-' + rule.id}
        icon={<Mark name={{ ios: 'arrowshape.turn.up.right', android: 'forward' }} tone={rule.state === 'on' && !pausedAll ? 'blue' : 'amber'} />} />
      <Row title={t('Automations')} detail={rule.allAutomations ? t('All automations')
        : [...rule.automations.map(({ name, changed }) => changed ? name + ' (' + t('changed, so it waits for approval') + ')' : name),
          ...(rule.otherAutomations ? [t('{count} you can’t see', { count: rule.otherAutomations })] : [])].join(', ')
          || t('Chosen automations')} />
      <Row title={t('Inboxes')} detail={rule.allInboxes ? t('All inboxes')
        : [...rule.inboxes, ...(rule.otherInboxes ? [t('{count} you can’t see', { count: rule.otherInboxes })] : [])].join(', ')} />
      <Row title={t('Senders')} detail={rule.verifiedOnly ? t('Verified senders only') : t('Also senders that can’t be verified')} />
      {canManage && (rule.state === 'on'
        ? <Row id={'allow-pause-' + rule.id} title={busy === rule.id ? t('Saving…') : t('Pause')} tone="blue" disabled={locked}
          onPress={() => void change('pause', rule)} />
        : <Row id={'allow-resume-' + rule.id} title={busy === rule.id ? t('Saving…') : t('Resume')} tone="blue" disabled={locked}
          onPress={() => setPrompt({ rule, action: 'resume' })} />)}
      {canManage && <Row id={'allow-remove-' + rule.id} title={t('Remove rule')} tone="error" disabled={locked}
        onPress={() => setPrompt({ rule, action: 'remove' })} />}
    </Section>)}
    {canManage && web}
    {prompt && focused && <DecisionPrompt destructive={prompt.action === 'remove'}
      title={prompt.action === 'remove' ? t('Remove this rule?') : t('Resume this rule?')}
      details={prompt.rule.recipients.join(', ') + '\n\n' + (prompt.action === 'remove'
        ? t('Forwards to these addresses wait for approval again.') : t('Forwards to these addresses go out again without anyone approving them first.') +
          (prompt.rule.otherAutomations ? '\n\n' + t('This includes automations you can’t see: {count}.', { count: prompt.rule.otherAutomations }) : ''))}
      action={prompt.action === 'remove' ? t('Remove rule') : t('Resume')} cancel={() => setPrompt(undefined)}
      confirm={() => {
        const { rule, action } = prompt;
        setPrompt(undefined);
        if (action === 'remove') return void change(action, rule);
        // Removes a check, so it asks for the same proof as an approval.
        void verify(t('Resume this rule?'), async () => { await change(action, rule); return true; }, auth.verifyDecisions, true);
      }} />}
  </Page>;
}
