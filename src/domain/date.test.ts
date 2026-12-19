import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atDay, dayInRange, dayKey, shiftDay } from './date.ts';

const now = new Date(2026, 11, 19, 15, 30, 0); // yerel saat

test('gün kaydırma ay ve yıl sınırını geçer', () => {
  assert.equal(dayKey(now), '2026-12-19');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
});

test('seçilen gün saati korur, gelecek zaman şimdiye çekilir', () => {
  assert.equal(atDay('2026-12-10', now, now), new Date(2026, 11, 10, 15, 30).toISOString());
  assert.equal(atDay('2026-12-19', new Date(2026, 0, 1, 23, 0), now), now.toISOString());
});

test('yalnız son bir yıl ve bugüne kadar seçilebilir', () => {
  assert.ok(dayInRange('2026-12-19', now));
  assert.ok(dayInRange('2025-12-19', now));
  assert.ok(!dayInRange('2026-12-20', now));
  assert.ok(!dayInRange('2025-12-18', now));
  assert.ok(!dayInRange('0002-12-19', now));
});
