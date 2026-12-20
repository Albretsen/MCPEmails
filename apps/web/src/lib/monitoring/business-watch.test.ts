import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, compose } from './business-watch.ts';

const week = { signups: 200, established: 100, activated: 60, activation_base: 100, conversion_base: 200, paid: 20, coverage: 7 };
const input = { weeks: [week,week,week,week,week], channels: [], feedback: 1, switches: ['a'] };
const money = { added: 10000, lost: 2500, feedback: 2, switches: ['a','b'] };
test('inclusive boundaries and deduplication across feedback sources', () => {
  const rows = evaluate({ ...input, weeks: [{...week, activated:55, established:80, paid:17, signups:140}, ...input.weeks.slice(1)] }, money);
  assert.deepEqual(rows.map(r => r.level), ['Urgent','Urgent','Investigate','Investigate','Investigate','Investigate']);
  assert.equal(rows.at(-1)?.current,'2');
  assert.ok(compose(rows, [], 'today'));
  assert.equal(compose(rows, rows, 'today'), null);
  assert.match(compose(evaluate(input,{...money,lost:5000}), rows, 'today')!, /Urgent/);
});
test('missing feeds, low samples and zero new revenue', () => {
  const rows = evaluate({...input,weeks:[{...week,coverage:6,conversion_base:10},...input.weeks.slice(1)]}, null);
  assert.equal(rows[0].level,'Unavailable');
  assert.equal(rows[3].level,'Limited');
  assert.equal(rows[4].level,'Unavailable');
  assert.equal(evaluate(input,{...money,added:0})[4].level,'Urgent');
});
