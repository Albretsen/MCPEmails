import { useEffect, useState } from 'react';
import { Account } from '../auth/Account';
import { environment } from '../auth/providers';
import type { useAuth } from '../auth/useAuth';
import { transientGuide } from '../onboarding/progress';
import { Dashboard } from '../settings/Dashboard';
import { decisions } from '../settings/decisions';
import { heldTaps } from '../settings/workspace';
import { createStore } from '../storage/store.ts';
import { undo } from '../ui/undo.ts';
import { heldRequest, sampleUser } from './heldSample.ts';
import type { HeldSample } from './model.ts';

type Auth = ReturnType<typeof useAuth>;
const kept = createStore();
/** Only what the signed-in screens read. There is no session to unlock, renew or end. */
export const sampleAuth = (request: ReturnType<typeof heldRequest>['request'], signOut: () => void) => ({ environment, automatic: false, userId: sampleUser,
  status: 'signedIn', kept, verifyDecisions: false, lockEnabled: false, newAccount: false, methods: undefined, error: null, request, signOut }) as unknown as Auth;

/** The signed-in app with sample requests, for a development build without an
 * account. Opening the link again rebuilds every screen, as a lock does. */
export function HeldPreview({ sample, exit }: { sample: HeldSample; exit: () => void }) {
  const [server] = useState(() => heldRequest(sample));
  const [taps] = useState(() => heldTaps());
  const [guide] = useState(transientGuide);
  // What was decided on a sample is never said over real requests.
  useEffect(() => () => { server.stop(); decisions.clear(); undo.clear(); }, [server]);
  const auth = sampleAuth(server.request, exit);
  return <Account.Provider value={{ request: server.request, signOut: exit, locks: false }}>
    <Dashboard auth={auth} joined={false} guide={guide} taps={taps} onReady={() => {}} chooseWorkspace={() => {}} readWorkspace={async () => false} />
  </Account.Provider>;
}
