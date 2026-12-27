import { managedStagingReady } from '@/lib/env/app-env';

export function a2aEnabled(): boolean {
  return managedStagingReady() && process.env.A2A_DISABLED !== '1';
}
