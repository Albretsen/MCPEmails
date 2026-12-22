import assert from 'node:assert/strict';
import test from 'node:test';
import { compare, releaseProblem as check } from '../scripts/check-release.mjs';

type Input = { app: string; pkg: string; releases: { version: string; build: number }[]; store?: object };
const releaseProblem = check as (input: Input) => string;

const releases = [{ version: '0.1.0', build: 11 }, { version: '0.1.1', build: 14 }];
const base = { app: '0.2.0', pkg: '0.2.0', releases };
const store = { build: 15, dirty: false, tags: ['mobile-v0.2.0-15'] };

test('a store build needs new numbers and a clean commit tagged for exactly that build', () => {
  assert.ok(compare('0.10.0', '0.9.9') > 0);
  assert.equal(releaseProblem(base), undefined);
  assert.equal(releaseProblem({ ...base, store }), undefined);
  assert.match(releaseProblem({ ...base, pkg: '0.1.1' }), /differ/);
  assert.match(releaseProblem({ ...base, app: '0.1.0', pkg: '0.1.0' }), /older/);
  assert.match(releaseProblem({ ...base, store: { ...store, build: 14 } }), /higher than 14/);
  assert.match(releaseProblem({ ...base, store: { ...store, build: NaN } }), /higher than 14/);
  assert.match(releaseProblem({ ...base, store: { ...store, dirty: true } }), /local changes/);
  assert.match(releaseProblem({ ...base, store: { ...store, tags: ['mobile-v0.2.0-16'] } }), /Tag this exact commit/);
});
