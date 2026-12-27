import type { ActivationEventStage, ActivationProvider } from '@/lib/analytics/activation-events';
import type { AuthFailureReason } from '@/lib/email/auth-failure';
import type { OnboardingClient } from '@/lib/onboarding/state';

/**
 * Browser helper for the stages in activation-events.ts. Fire and forget: it
 * never throws and never rejects, so a component can call it inline.
 *
 *   recordActivationEvent('connect_fix_shown', { provider: 'gmail', authReason: 'account_password_used', phase: 'authentication' })
 *   recordActivationEvent('connect_fix_link_clicked', { provider: 'yahoo' })
 *   recordActivationEvent('first_call_prompt_copied', { client: 'claude' })
 *   recordActivationEvent('waiting_state_shown', { client: 'chatgpt' })
 *   recordActivationEvent('connect_dialog_opened', { entryPoint: 'header' })
 *   recordActivationEvent('connect_dialog_started', { provider: 'gmail', way: 'address' })
 *
 * The server takes the workspace from the session, validates every field
 * against closed lists, and dedupes (waiting_state_shown: once per workspace
 * per day). Type-only imports keep the server code out of the client bundle.
 */
export type ActivationEventFields = {
  /** Required for connect_fix_*, app_password_link_clicked and connect_dialog_started. */
  provider?: ActivationProvider;
  /** Required for first_call_prompt_copied and waiting_state_shown. */
  client?: OnboardingClient;
  /** connect_fix_* only: the failure the panel explains. */
  authReason?: AuthFailureReason | null;
  /** connect_fix_* only: coarse protocol phase, e.g. 'authentication'. */
  phase?: string | null;
  /** app_password_link_clicked only: which link (APP_PASSWORD_LINKS). */
  link?: string | null;
  /** connect_dialog_opened only: what opened it (CONNECT_ENTRY_POINTS). */
  entryPoint?: string | null;
  /** connect_dialog_started only: what they went on with (CONNECT_WAYS). */
  way?: string | null;
};

export function recordActivationEvent(stage: ActivationEventStage, fields: ActivationEventFields = {}): void {
  try {
    fetch('/api/analytics/activation-event', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        stage,
        provider: fields.provider,
        client: fields.client,
        auth_reason: fields.authReason ?? undefined,
        phase: fields.phase ?? undefined,
        link: fields.link ?? undefined,
        entry_point: fields.entryPoint ?? undefined,
        way: fields.way ?? undefined,
      }),
    }).catch(() => {
      // Analytics is never worth a console error in a user's browser.
    });
  } catch {
    // No fetch (an old browser, or a test DOM): nothing to record.
  }
}
