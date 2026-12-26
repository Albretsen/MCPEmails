import { t } from '../i18n/index.ts';
import { useEffect, useRef, useState } from 'react';
import { Switch } from '../ui/Switch';
import { allowFacts, allowTitle, type Offer } from '../settings/allow';
import { Row, Section } from '../settings/Rows';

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
