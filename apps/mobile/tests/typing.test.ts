import assert from 'node:assert/strict';
import test from 'node:test';
import { typing } from '../src/ui/typing.ts';

test('a render that lags behind fast typing is not a change by the app', () => {
  const field = typing('');
  field.add('a');
  field.add('ab');
  field.add('abc');
  assert.equal(field.changedByApp('a'), false);
  assert.equal(field.changedByApp('ab'), false);
  assert.equal(field.changedByApp('abc'), false);
});

test('text set by the app is written to the field, also over unfinished typing', () => {
  const field = typing('');
  field.add('a');
  assert.equal(field.changedByApp('a'), false);
  assert.equal(field.changedByApp(''), true);
  assert.equal(field.changedByApp(''), false);
  field.add('x');
  field.add('xy');
  assert.equal(field.changedByApp('suggested'), true);
  assert.equal(field.changedByApp('suggested'), false);
});

test('once rendering has caught up, going back to earlier text is a change by the app', () => {
  const field = typing('');
  field.add('a');
  field.add('ab');
  assert.equal(field.changedByApp('ab'), false);
  assert.equal(field.changedByApp('a'), true);
});
