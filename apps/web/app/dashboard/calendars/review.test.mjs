import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCopy, formatReviewTime} from './review-copy.mjs';
test('calendar reviews preserve exclusive all-day dates and show local time on DST boundaries', () => {
  assert.equal(formatReviewTime('2027-03-28','America/Los_Angeles','en'),'2027-03-28');
  assert.match(formatReviewTime('2027-03-28T09:00:00Z','Europe/Oslo','en'), /11:00:00/);
});
test('every review locale labels conflict coverage, affected count, rule and exceptions', () => {
  for(const k of ['en','nb','es','de','fr']){
    const c=reviewCopy[k];
    assert.ok(c.affected && c.partial && c.checked && c.clear && c.overlap);
    for(const name of ['all_day','weekdays','until','future','exclude_dates','exclude_norwegian_holidays'])assert.ok(c.fields[name]);
  }
});
