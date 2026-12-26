import { createServiceRoleClient } from '@/lib/supabase/service';
import type { Signal } from './business-watch';

export type Snapshot = {
  day: string; checked_at: string; signals: Signal[];
  message: string | null; delivered_at: string | null;
};
export const watchStore = createServiceRoleClient;
export const isStale = (day: string) => Date.now() - Date.parse(day) > 31 * 3600000;
