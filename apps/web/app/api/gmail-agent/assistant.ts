import { createServiceRoleClient } from '@/lib/supabase/service';
import { readReceipt, type Binding } from './ticket.ts';

export const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// These two staging-only functions are intentionally absent from the
// production Database type and never called against any other project.
type Args = { p_user: string; p_request: string };
type ReviewApi = {
  rpc(name: 'gmail_stage_check', args: Args & { p_task: string }): PromiseLike<{ data: unknown; error: unknown }>;
  rpc(name: 'gmail_stage_decide', args: Args & { p_count: number | null }): PromiseLike<{ data: unknown; error: unknown }>;
};
function reviewApi(): ReviewApi {
  if (process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== 'https://wwsstwvvkjfqmuuasecu.supabase.co') {
    throw new Error('Review unavailable');
  }
  return createServiceRoleClient() as unknown as ReviewApi;
}

export async function pendingRequest(user: string, id: string, task: string) {
  const result = await reviewApi().rpc('gmail_stage_check', { p_user: user, p_request: id, p_task: task });
  return !result.error && result.data === true;
}

export async function settleRequest(binding: Binding, receipt: string | null) {
  const count = receipt === null ? null : readReceipt(binding, receipt);
  if (receipt !== null && count === null) return false;
  const result = await reviewApi().rpc('gmail_stage_decide', {
    p_user: binding.operator.userId, p_request: binding.plan, p_count: count,
  });
  return !result.error && result.data === true;
}
