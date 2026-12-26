import assert from 'node:assert/strict';
import test from 'node:test';

import { formatMinorUnits, minorUnitDivisor } from './minor-units.ts';
import { formatMoney } from '../../../components/admin/charts/format.ts';

const plain = (s: string) => s.replace(/\s/g, ' ');

test('yen has no minor unit; dollars, euros, reais and rupees have two decimals', () => {
  assert.equal(minorUnitDivisor('JPY'), 1);
  for (const code of ['usd', 'eur', 'brl', 'inr']) assert.equal(minorUnitDivisor(code), 100);
  assert.equal(minorUnitDivisor('kwd'), 1000);
});

test('every currency we bill in prints the amount that is charged', () => {
  assert.equal(formatMinorUnits(1480, 'jpy', 'en'), '¥1,480');
  assert.match(formatMinorUnits(28600, 'jpy', 'ja'), /28,600/);
  assert.equal(formatMinorUnits(49900, 'inr', 'en'), '₹499.00');
  assert.equal(plain(formatMinorUnits(10900, 'brl', 'pt')), 'R$ 109,00');
  assert.equal(plain(formatMinorUnits(1900, 'eur', 'de')), '19,00 €');
  assert.equal(formatMinorUnits(8640, null, null), '$86.40');
  assert.equal(formatMinorUnits(1480, 'not a code', 'en'), '14.80 NOT A CODE');
});

test('the admin tables print yen whole too', () => {
  assert.match(formatMoney(1480, 'jpy'), /1,480/);
  assert.doesNotMatch(formatMoney(1480, 'jpy'), /14\.8/);
});
