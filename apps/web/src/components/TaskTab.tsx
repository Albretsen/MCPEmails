'use client';

import { useEffect } from 'react';
import { watchTask } from '@/lib/mobile/task-tab.mjs';

/** Stops a tab opened from the app once the app has moved to another workspace. */
export default function TaskTab() {
  useEffect(() => watchTask(window), []);
  return null;
}
