import { t } from '../i18n/index.ts';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { Modal } from '../ui/Modal';
import { Question, type AboutEmail } from '../ui/Question';

// Keep private content owned by this review. A native Alert can survive
// session expiry, navigation or a revision change after the screen unmounts.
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
  const closed = useRef(false);
  const close = (action: () => void) => {
    if (closed.current) return;
    closed.current = true;
    action();
  };
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') close(cancel);
    });
    return () => listener.remove();
  }, [cancel]);
  // The safe area of the window: inside a tab it would end above the tab bar.
  return <Modal transparent animationType="none" onRequestClose={() => close(cancel)}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <Question title={title} text={details} email={email} cancel={() => close(cancel)} choices={[
        { label: action, id: 'confirm-decision', kind: destructive ? 'destructive' : 'main', press: () => close(confirm) },
        ...(other ? [{ label: other.label, id: 'other-decision', kind: 'quiet' as const, press: () => close(other.open) }] : []),
        { label: cancelLabel, id: 'cancel-decision', kind: 'quiet', press: () => close(cancel) },
      ]} />
    </SafeAreaProvider>
  </Modal>;
}
