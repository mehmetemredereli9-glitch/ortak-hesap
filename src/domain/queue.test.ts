import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onSendError } from './queue.ts';

test('bekleyen kayıt yalnız sunucu gerçekten reddederse atılır', () => {
  for (const s of [0, 401, 408, 429]) assert.equal(onSendError(s), 'stop', String(s));
  for (const s of [500, 502, 503]) assert.equal(onSendError(s), 'skip', String(s));
  for (const s of [400, 403, 404, 409]) assert.equal(onSendError(s), 'drop', String(s));
});
