import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CURRENCIES, foreignText, lastRate, parseRate, rateText, toLira } from './currency.ts';

test('kur yazısı tam sayıya çevrilir, geçersizi reddedilir', () => {
  assert.equal(parseRate('41,2575'), 412575);
  assert.equal(parseRate(' 40 '), 400000);
  assert.equal(parseRate('0.5'), 5000);
  assert.equal(parseRate('10000'), 100_000_000);
  for (const bad of ['', '0', '0,0000', '10000,0001', '1,23456', '-5', '1.000,50', 'kur']) assert.equal(parseRate(bad), null, bad);
  for (const rate of [412575, 400000, 5000, 1, 401200]) assert.equal(parseRate(rateText(rate)), rate);
  assert.equal(rateText(400000), '40,00');
  assert.equal(rateText(412500), '41,25');
});

test('₺ karşılığı yarım kuruşta yukarı yuvarlanır, büyük tutarda şaşmaz', () => {
  assert.equal(toLira(2000, 400000), 80000);
  assert.equal(toLira(1, 15000), 2); // 1,5 kuruş
  assert.equal(toLira(1, 14999), 1);
  assert.equal(toLira(99_999_999_999, 9999), 99_990_000_000 - 1); // 99.989.999.999,0001: çarpım 2^53'ün altında değilse de tam
  assert.equal(toLira(9_007_199_254, 99_999_999), 90_071_991_639_280);
});

test('döviz satırı ve son kur', () => {
  assert.equal(foreignText({ currency: 'USD', originalCents: 123450, rateE4: 412500 }), '1.234,50\u00a0$ × 41,25');
  assert.equal(foreignText({ currency: 'TRY', originalCents: null, rateE4: null }), null);
  assert.equal(foreignText({}), null);
  const list = [{ currency: 'USD', rateE4: 1, date: '2026-01-01' }, { currency: 'USD', rateE4: 2, date: '2026-03-01' }, { currency: 'EUR', rateE4: 3, date: '2026-04-01' }];
  assert.equal(lastRate(list, 'USD'), 2);
  assert.equal(lastRate(list, 'GBP'), null);
});

test('para birimi listesi sunucudakiyle aynı', () => {
  const server = readFileSync('api/OrtakHesap.Api/Expenses/ExpenseService.cs', 'utf8').match(/currencies = new\(\) \{(.+)\};/)![1];
  const pairs = [...server.matchAll(/\["(\w+)"\] = "([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual([['TRY', '₺'], ...pairs], Object.entries(CURRENCIES));
});
