import { t } from '../i18n/index.ts';
import { useLayoutEffect, useRef } from 'react';
import { alerts } from '../ui/alert';
import type { AboutEmail } from '../ui/Question';

/** A question that a page asks for as long as it is drawn: it goes with the page, when the app is left and under the
 * lock, so nothing private outlives them. ui/AlertHost.tsx draws it above everything. */
export function DecisionPrompt({ title, action, details, email, destructive, confirm, cancel, cancelLabel = t('Cancel'), other }: {
  title: string;
  cancelLabel?: string;
  other?: { label: string; open: () => void };
  action: string;
  /** Said under the title. What belongs to one email goes in `email`. */
  details?: string;
  email?: AboutEmail;
  destructive: boolean;
  confirm: () => void;
  cancel: () => void;
}) {
  const latest = useRef({ confirm, cancel, other });
  useLayoutEffect(() => { latest.current = { confirm, cancel, other }; });
  const question = { title, message: details, email, buttons: [
    { text: action, id: 'confirm-decision', style: destructive ? 'destructive' : 'default', onPress: () => latest.current.confirm() },
    ...(other ? [{ text: other.label, id: 'other-decision', style: 'quiet', onPress: () => latest.current.other?.open() }] as const : []),
    { text: cancelLabel, id: 'cancel-decision', style: 'cancel', onPress: () => latest.current.cancel() },
  ] } satisfies Parameters<typeof alerts.ask>[0];
  const asked = useRef<ReturnType<typeof alerts.ask>>(undefined);
  useLayoutEffect(() => {
    if (asked.current) asked.current.change(question);
    else asked.current = alerts.ask(question);
  }, [JSON.stringify(question)]);
  useLayoutEffect(() => () => asked.current?.close(), []);
  return null;
}
