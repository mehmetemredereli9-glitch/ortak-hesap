import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keepCurrent, missing, type Month } from './months.ts';

const months: Month[] = [{ month: '2026-12', count: 200, hash: 'a' }, { month: '2026-11', count: 90, hash: 'b' }, { month: '2026-10', count: 50, hash: 'c' }];
const at = (date: string) => ({ date });

test('cihazda hiçbir şey yoksa bütün aylar parça parça istenir', () => {
  assert.deepEqual(missing(months, {}), [['2026-12', '2026-11'], ['2026-10']]);
  assert.deepEqual(missing(months, {}, 10), [['2026-12'], ['2026-11'], ['2026-10']]); // tek ay sınırdan büyük olsa da istenir
  assert.deepEqual(missing([], {}), []);
  assert.deepEqual(missing(Array.from({ length: 130 }, (_, i) => ({ month: `m${i}`, count: 1, hash: 'x' })), {}).map((p) => p.length), [60, 60, 10]);
});

test('yalnız değişen ay istenir, diğer ayların kayıtları korunur', () => {
  const hashes = { '2026-12': 'eski', '2026-11': 'b', '2026-10': 'c' };
  assert.deepEqual(missing(months, hashes), [['2026-12']]);
  const saved = [at('2026-12-31T23:59:59Z'), at('2026-11-01T00:00:00Z'), at('2026-10-05T10:00:00Z')];
  assert.deepEqual(keepCurrent(months, hashes, saved), saved.slice(1));
});

test('sunucuda boşalan ay cihazdan da düşer', () => {
  assert.deepEqual(keepCurrent(months.slice(0, 2), { '2026-10': 'c', '2026-11': 'b' }, [at('2026-10-05T10:00:00Z'), at('2026-11-05T10:00:00Z')]), [at('2026-11-05T10:00:00Z')]);
});
