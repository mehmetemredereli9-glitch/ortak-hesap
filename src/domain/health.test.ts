import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorBudget, hourly, type Slot } from './health.ts';

const now = new Date(2026, 11, 23, 15, 40);
const slot = (hour: number, minute: number, requests: number, errors: number, p95Ms: number): Slot =>
  ({ at: new Date(2026, 11, 23, hour, minute).toISOString(), requests, errors, p50Ms: 1, p95Ms });

test('hata payı: 1000 istekte 5 hata payı bitirir, istek yoksa tamdır', () => {
  assert.deepEqual(errorBudget([]), { requests: 0, errors: 0, success: 100, left: 100 });
  assert.deepEqual(errorBudget([slot(15, 0, 600, 1, 5), slot(15, 10, 400, 0, 5)]), { requests: 1000, errors: 1, success: 99.9, left: 80 });
  assert.equal(errorBudget([slot(15, 0, 1000, 5, 5)]).left, 0);
  assert.equal(errorBudget([slot(15, 0, 10, 9, 5)]).left, 0);
});

test('saatlik özet: on dakikalıklar kendi saatinde toplanır, en yavaşı alınır', () => {
  const h = hourly([slot(15, 0, 3, 0, 20), slot(15, 30, 4, 1, 90), slot(14, 50, 5, 0, 7)], now);
  assert.equal(h.length, 24);
  assert.deepEqual([h[23].requests, h[23].errors, h[23].p95], [7, 1, 90]);
  assert.deepEqual([h[22].requests, h[22].p95, h[21].requests], [5, 7, 0]);
});
