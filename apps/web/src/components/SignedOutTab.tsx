'use client';

import { useEffect } from 'react';
import { watchSignedOut } from '@/lib/auth/signed-out-tab.mjs';

/** Sends a dashboard left open after a sign-out to the sign-in page. */
export default function SignedOutTab() {
  useEffect(() => watchSignedOut(window), []);
  return null;
}
