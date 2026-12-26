/** Run: npm run test:server-finder-request */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRateLimit } from '../rate-limit.ts';
import { serverFinderFor } from './server-finder-request.ts';

const FOUND = {
  source: 'probe' as const,
  imap: { host: 'mail.firma-eksempel.no', port: 993, security: 'tls' as const },
  smtp: { host: 'mail.firma-eksempel.no', port: 465, security: 'tls' as const },
};
const mx = [{ exchange: 'mail.firma-eksempel.no', priority: 10 }];

test('a search has a limit of its own, per user, and gets only the time that is left', async () => {
  const limits: unknown[] = [];
  const budgets: number[] = [];
  const limited = async (...args: unknown[]) => { limits.push(args); return false; };
  const find = async (budget: number) => { budgets.push(budget); return FOUND; };
  const onSkip = () => assert.fail('not skipped');
  assert.equal(await serverFinderFor('u1', Date.now() + 60_000, onSkip, { limited, find })('firma-eksempel.no', mx), FOUND);
  assert.equal(await serverFinderFor('u1', Date.now() + 1200, onSkip, { limited, find })('firma-eksempel.no', mx), FOUND);
  assert.deepEqual(limits[0], ['server-finder:u1', 20, 600_000, { onError: true }]);
  assert.equal(budgets[0], 5000);
  assert.ok(budgets[1] > 800 && budgets[1] <= 1000, String(budgets[1]));
});

test('past the limit, or with no time left, nothing is searched and the route is told', async () => {
  let skipped = 0;
  const onSkip = () => { skipped += 1; };
  const find = async () => { throw new Error('must not be called'); };
  assert.equal(await serverFinderFor('u1', Date.now() + 60_000, onSkip, { limited: async () => true, find })('firma-eksempel.no', mx), null);
  assert.equal(await serverFinderFor('u1', Date.now() + 100, onSkip, { limited: async () => false, find })('firma-eksempel.no', mx), null);
  assert.equal(skipped, 2);
});

test('when the limiter is down the search is off, and everything else stays on', async () => {
  const { error } = console;
  const { NEXT_PUBLIC_SUPABASE_URL: url } = process.env;
  console.error = () => {};
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    assert.equal(await checkRateLimit('server-finder:u1', 20, 1000, { onError: true }), true);
    assert.equal(await checkRateLimit('server-finder:u1', 20, 1000), false);
  } finally {
    console.error = error;
    if (url !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  }
});
