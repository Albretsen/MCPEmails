import { useEffect, useState } from 'react';
import { Account } from '../auth/Account';
import { environment } from '../auth/providers';
import type { useAuth } from '../auth/useAuth';
import { transientGuide } from '../onboarding/progress';
import { batchChange, type Outcome } from '../settings/batch';
import { createSettingsClient } from '../settings/client';
import { Dashboard } from '../settings/Dashboard';
import { type Decide, Decisions } from '../settings/decisions';
import { heldTaps } from '../settings/workspace';
import { heldRequest, sampleUser } from './heldSample.ts';
import type { HeldSample } from './model.ts';

type Auth = ReturnType<typeof useAuth>;
/** Only what the signed-in screens read. There is no session to unlock, renew or end. */
export const sampleAuth = (request: ReturnType<typeof heldRequest>['request'], signOut: () => void) => ({ environment, automatic: false, userId: sampleUser,
  status: 'signedIn', verifyDecisions: false, lockEnabled: false, newAccount: false, methods: undefined, error: null, request, signOut }) as unknown as Auth;

/** The signed-in app with sample requests, for a development build without an
 * account. Opening the link again rebuilds every screen, as a lock does. */
export function HeldPreview({ sample, exit }: { sample: HeldSample; exit: () => void }) {
  const [server] = useState(() => heldRequest(sample));
  const [taps] = useState(() => heldTaps());
  const [guide] = useState(transientGuide);
  useEffect(() => server.stop, [server]);
  const auth = sampleAuth(server.request, exit);
  // Only until Dashboard has its own, with Undo: these are decided at once.
  const decide: Decide = async (items, action) => {
    const outcomes: Outcome[] = [];
    await createSettingsClient(server.request).decideAll(batchChange(items, action), results => { outcomes.push(...results.values()); });
    return outcomes.every(outcome => outcome === 'done');
  };
  return <Account.Provider value={{ request: server.request, signOut: exit, locks: false }}>
    <Decisions.Provider value={decide}>
      <Dashboard auth={auth} joined={false} guide={guide} taps={taps} onReady={() => {}} chooseWorkspace={() => {}} />
    </Decisions.Provider>
  </Account.Provider>;
}
