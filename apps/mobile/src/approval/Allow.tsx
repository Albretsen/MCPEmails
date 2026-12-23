import { t } from '../i18n/index.ts';
import { rating } from '../rating/rating';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { Switch } from '../ui/Switch';
import { allowClient, allowFacts, allowTitle, settled, type ApprovalKey, type Offer } from '../settings/allow';
import { Row, Section } from '../settings/Rows';
import { DecisionPrompt } from './DecisionPrompt';

export type LoadOffer = (signal: AbortSignal) => Promise<Offer | undefined>;

// Always starts off. Only the person's own tap on the switch turns it on, and
// it is gone with the request it was offered for.
export function useAllowOffer(load: LoadOffer | undefined) {
  const latest = useRef(load);
  latest.current = load;
  const enabled = !!load;
  const [offer, setOffer] = useState<Offer>();
  const [on, setOn] = useState(false);
  useEffect(() => {
    setOffer(undefined);
    setOn(false);
    if (!enabled) return;
    const controller = new AbortController();
    // Without an answer the review simply has no extra option.
    latest.current?.(controller.signal).then(value => {
      if (!controller.signal.aborted) setOffer(value);
    }).catch(() => {});
    return () => controller.abort();
  }, [enabled]);
  return { offer: enabled ? offer : undefined, on: enabled && !!offer && on, setOn };
}

export function AllowOption({ offer, mailbox, on, setOn, disabled }: {
  offer: Offer; mailbox: string; on: boolean; setOn: (on: boolean) => void; disabled: boolean;
}) {
  const title = allowTitle(offer);
  return <Section note={on ? t('You can undo this in Settings, under No-approval rules.') : undefined}>
    <Row title={title} detail={t('New emails like this are forwarded without anyone approving them first.')}
      end={<Switch testID="allow-recipient" accessibilityLabel={title} value={on} disabled={disabled} onValueChange={setOn} />} />
    {on && allowFacts(offer, mailbox).map(([label, value]) => <Row key={label} title={label} detail={value} />)}
  </Section>;
}

type Attempt = { key: ApprovalKey; offer: Offer };
type Failure = Attempt & { result: 'changed' | 'blocked' | 'unknown' };

// Lives above the review, which closes as soon as the email is approved. One
// attempt per approval, so a second approval never drops the first one's rule.
export function useAllow(client: ReturnType<typeof allowClient> | undefined, saved: (approvalId: string) => void) {
  const [failures, setFailures] = useState<Failure[]>([]);
  const running = useRef(new Map<string, AbortController>());
  const unsure = useRef(new Set<string>());
  const without = (id: string) => setFailures(old => old.filter(f => f.key.id !== id));
  useEffect(() => {
    const attempts = running.current;
    setFailures([]);
    unsure.current.clear();
    return () => {
      attempts.forEach(attempt => attempt.abort());
      attempts.clear();
    };
  }, [client]);
  async function create({ key, offer }: Attempt) {
    if (!client || running.current.has(key.id)) return;
    const controller = new AbortController();
    running.current.set(key.id, controller);
    without(key.id);
    const answer = await client.create(key, offer, controller.signal);
    if (running.current.get(key.id) !== controller) return;
    const result = settled(answer, unsure.current.has(key.id));
    if (result === 'unknown') unsure.current.add(key.id);
    running.current.delete(key.id);
    if (result === 'saved') saved(key.id);
    else {
      rating.hold();
      setFailures(old => [...old, { key, offer, result }]);
    }
  }
  return { create, failure: failures[0], clear: () => setFailures(old => old.slice(1)) };
}

// Never says what future forwards do: an earlier try, or another rule, may
// already let them through. The rules list is where that is true or not.
export function AllowFailure({ failure, retry, close, open }: {
  failure: Failure; retry: () => void; close: () => void; open: () => void;
}) {
  // Leaving the app is not an answer. It shows again on return.
  const cancel = () => { if (AppState.currentState === 'active') close(); };
  if (failure.result === 'unknown') return <DecisionPrompt destructive={false} title={t('Rule not confirmed')}
    details={t('Your email was approved, but we couldn’t confirm whether the rule was saved. Forwards like this may already go out without approval.')}
    action={t('Try again')} confirm={retry} other={{ label: t('See rules'), open }} cancelLabel={t('Not now')} cancel={cancel} />;
  return <DecisionPrompt destructive={false} title={t('Email approved, no rule added')}
    details={failure.result === 'blocked'
      ? t('No-approval rules are paused, or one for this is off or needs a check. See your rules for what applies now.')
      : t('The automation, the email or your access changed. See your rules for what applies now.')}
    action={t('See rules')} confirm={open} cancelLabel={t('Not now')} cancel={cancel} />;
}
