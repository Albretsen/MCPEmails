import { t } from '../i18n/index.ts';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Text } from 'react-native';
import { useAttention } from '../attention/theme';
import { DecisionPrompt } from '../approval/DecisionPrompt';
import { useVerification } from '../approval/useVerification';
import type { useAuth } from '../auth/useAuth';
import { ErrorText } from '../ui/Air';
import { Loading } from '../ui/Loading';
import { Centered, LoadProblem } from '../ui/LoadProblem';
import { Switch } from '../ui/Switch';
import { undo } from '../ui/undo.ts';
import { useRetry } from '../ui/useRetry';
import { allowClient, type Rule, type Rules } from './allow';
import { removals, removeRule, ruleChanges, ruleLine } from './allowed';
import { Mark, Page, Row, Section } from './Rows';
import type { Scope } from './scoped';
import { useWebPage, WebRow } from './web';
import { lasting } from './workspace';

const forward = { ios: 'arrowshape.turn.up.right', android: 'forward' } as const;
const title = (rule: Rule) => rule.recipients.join(', ');

type Request = ReturnType<typeof useAuth>['request'];
let kept: Scope & { request: Request; changes: ReturnType<typeof ruleChanges> } | undefined;
/** What was just done here is still told when the page or the app is left right after it. The same for every time the
 * page is opened, so that one opened meanwhile hears the answer. */
function changesFor(request: Request, scope: Scope) {
  if (kept?.request !== request || kept.userId !== scope.userId || kept.workspaceId !== scope.workspaceId)
    kept = { ...scope, request, changes: ruleChanges(allowClient(lasting(request, scope), scope)) };
  return kept.changes;
}

/** Forwards that go out without asking. Turning one off or removing it moves at once. Turning one on asks first: it
 * takes a check away. */
export function AllowRules({ auth, workspaceId }: { auth: ReturnType<typeof useAuth>; workspaceId: string }) {
  const air = useAttention();
  const focused = useIsFocused();
  const { request, userId } = auth;
  const scope = useMemo(() => ({ userId: userId!, workspaceId }), [userId, workspaceId]);
  const client = useMemo(() => allowClient(request, scope), [request, scope]);
  const [list, setList] = useState<Rules>();
  const changes = useMemo(() => changesFor(request, scope), [request, scope]);
  useLayoutEffect(() => changes.attach(setList), [changes]);
  const [missed, setMissed] = useState(false);
  const [reads, setReads] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Where a switch was just moved to, until the server has answered.
  const [moved, setMoved] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [asking, setAsking] = useState<Rule>();
  const removed = useSyncExternalStore(removals.subscribe, removals.get);
  const { verify, busy: verifying, error } = useVerification({ id: 'always-allowed', revision: 0, simulation: false }, {
    incomplete: t('Verification incomplete. Nothing was changed.'),
    interrupted: t('Verification interrupted. Nothing was changed.'),
    failed: t('Couldn’t turn it on. Check your connection and try again.'),
  });
  const read = useCallback(() => setReads(value => value + 1), []);
  const web = useWebPage(auth, workspaceId, read);
  const latest = useRef({ list, focused });
  latest.current = { list, focused };

  useEffect(() => {
    if (!focused) { setAsking(undefined); return; }
    const controller = new AbortController();
    const before = changes.moves();
    client.list(controller.signal).then(value => {
      if (controller.signal.aborted) return;
      if (before === changes.moves()) setList(value); else read();
      setMissed(false);
    }, () => { if (!controller.signal.aborted) setMissed(true); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [client, changes, focused, read, reads]);
  useRetry(missed && !!list, read);

  /** `now`: the rule with the version it will have by then. */
  async function turn(rule: Rule, on: boolean, now: Rule | Promise<Rule> = rule) {
    undo.again(rule.id);
    setMoved(old => new Map(old).set(rule.id, on));
    const { problem } = await changes.make(on ? 'resume' : 'pause', now);
    setMoved(old => {
      if (old.get(rule.id) !== on) return old;
      const next = new Map(old);
      next.delete(rule.id);
      return next;
    });
    if (problem) undo.tell({ title: title(rule), message: problem, failed: true, about: rule.id });
  }
  /** With the version that is on screen by then: only what the person reads is turned on. */
  async function ask({ id }: Rule) {
    await changes.settled();
    const { list, focused } = latest.current;
    if (focused) setAsking(list?.rules.find(rule => rule.id === id && rule.state !== 'on'));
  }
  /** Undo asks nothing: it only gives back what was allowed a moment ago. */
  const remove = (rule: Rule) => removeRule(rule, moved.get(rule.id) ?? rule.state === 'on',
    { title: title(rule), changes, undo, again: now => void turn(rule, true, now) });

  if (!list) return <Page>{missed ? <LoadProblem id="allow-retry" title={t('Couldn’t load this page')} retry={() => { setMissed(false); read(); }} /> : <Loading />}</Page>;
  const { canManage, pausedAll } = list;
  const rules = list.rules.filter(rule => !removed.has(rule.id));
  const page = { id: 'allow-rules', refresh: () => { setRefreshing(true); read(); }, refreshing, failed: missed };
  if (!rules.length) return <Page {...page}>
    <Centered icon={forward} title={t('No recipients yet')}
      detail={t('When you approve an automation’s forward, you can choose to always allow its recipient.')}
      problem={web.failed && t('Couldn’t open this page. Check your connection and try again.')}
      action={canManage ? { label: t('Add on the web'), id: 'allow-web', busy: !!web.opening, press: () => void web.open('automations', 'allow-web') } : undefined} />
  </Page>;
  return <Page {...page}>
    <Text style={{ color: air.body, fontSize: 15, lineHeight: 21, marginHorizontal: 4 }}>
      {t('Automation forwards to these exact addresses go out without waiting for approval.')}
      {canManage ? '' : ' ' + t('Ask a workspace owner to change this.')}
    </Text>
    {pausedAll && <Section><Row title={t('All of these are turned off')} detail={canManage ? t('Every forward waits for your approval. Turn them on again on the web.')
      : t('These forwards wait for approval.')}
      icon={<Mark name={{ ios: 'pause.circle', android: 'pause_circle' }} tone="amber" />} /></Section>}
    <ErrorText message={error} />
    {rules.map(rule => {
      const on = !pausedAll && (moved.get(rule.id) ?? rule.state === 'on');
      return <Section key={rule.id} label={rule.name === title(rule) ? undefined : rule.name}>
        <Row id={'allow-rule-' + rule.id} title={title(rule)} {...ruleLine(rule, on)}
          value={canManage ? undefined : on ? t('On') : t('Off')}
          icon={<Mark name={forward} tone={rule.state === 'paused' && !on ? 'amber' : 'blue'} />}
          end={canManage && <Switch testID={(on ? 'allow-pause-' : 'allow-resume-') + rule.id} accessibilityLabel={title(rule)} value={on}
            disabled={pausedAll || verifying} onValueChange={next => void (next ? ask(rule) : turn(rule, false))} />} />
        <Row title={t('Automations')} detail={rule.allAutomations ? t('All automations')
          : [...rule.automations.map(({ name, changed }) => changed ? name + ' (' + t('changed, so it waits for approval') + ')' : name),
            ...(rule.otherAutomations ? [t('{count} you can’t see', { count: rule.otherAutomations })] : [])].join(', ')
            || t('Chosen automations')} />
        <Row title={t('Inboxes')} detail={rule.allInboxes ? t('All inboxes')
          : [...rule.inboxes, ...(rule.otherInboxes ? [t('{count} you can’t see', { count: rule.otherInboxes })] : [])].join(', ')} />
        <Row title={t('Senders')} detail={rule.verifiedOnly ? t('Verified senders only') : t('Also senders that can’t be verified')} />
        {canManage && <Row id={'allow-remove-' + rule.id} title={t('Remove')} tone="error" end={false} onPress={() => remove(rule)} />}
      </Section>;
    })}
    {canManage && <Section>
      <WebRow web={web} target="automations" id="allow-web" title={t('Edit on the web')} tone="blue"
        detail={t('Change addresses, automations, limits and sender checks')} />
    </Section>}
    {asking && focused && <DecisionPrompt destructive={false} title={t('Turn this on again?')}
      details={title(asking) + '\n\n' + t('Forwards to these addresses go out again without anyone approving them first.') +
        (asking.otherAutomations ? '\n\n' + t('This includes automations you can’t see: {count}.', { count: asking.otherAutomations }) : '')}
      action={t('Turn on')} cancel={() => setAsking(undefined)}
      confirm={() => {
        const rule = asking;
        setAsking(undefined);
        // It takes a check away, so it wants the same proof as an approval.
        void verify(t('Turn this on again?'), async () => { void turn(rule, true); return true; }, auth.verifyDecisions, true);
      }} />}
  </Page>;
}
