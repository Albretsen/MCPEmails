import { after } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { diagnosticSubject } from './air-journey.ts';

const clientSteps = [
  'google', 'github', 'microsoft', 'password', 'password_error', 'password_invalid',
  'confirmation', 'app_handoff', 'login_google', 'login_github', 'login_microsoft',
  'login_password', 'login_error', 'login_magic', 'login_sso',
] as const;
type ClientStep = typeof clientSteps[number];
type ServerStep = 'signup_request' | 'login_request' | 'callback_error' | 'cancelled' | 'return_existing' | 'return_recent';

export function isClientStep(value: string): value is ClientStep {
  return clientSteps.some(step => step === value);
}

// Capture request state before after(). A failed diagnostic never blocks auth.
export async function noteChatGPTStep(step: ClientStep | ServerStep) {
  try {
    const subject = await diagnosticSubject();
    if (!subject) return;
    after(async () => {
      try {
        const { error } = await createServiceRoleClient().from('air_chatgpt_steps')
          .upsert({ ...subject, step }, { onConflict: 'subject_id,revision,step', ignoreDuplicates: true });
        if (error) console.error('[air] connector diagnostic unavailable');
      } catch { console.error('[air] connector diagnostic unavailable'); }
    });
  } catch { console.error('[air] connector diagnostic skipped'); }
}
