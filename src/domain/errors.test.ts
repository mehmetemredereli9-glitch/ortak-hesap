import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { enErrors } from '../enErrors.ts';

const API = 'api/OrtakHesap.Api';
const read = (f: string) => readFileSync(`${API}/${f}`, 'utf8');
const codes = new Map([...read('ErrorCodes.cs').matchAll(/^\s*\["(.+)"\] = "(\w+)"/gm)].map((m) => [m[1], m[2]]));

test('sunucunun her hata mesajının kodu, her kodun İngilizcesi var', () => {
  const files = readdirSync(API, { recursive: true }).map(String).filter((f) => f.endsWith('.cs') && !/^(obj|bin|Migrations)/.test(f));
  const missing: string[] = [];
  for (const f of files)
    for (const line of read(f).split('\n')) {
      if (!/(^|[^g])Error\(|Result\.(Invalid|Forbidden|NotFound|Conflict|TooLarge)\(|BadName\(|return "|const string (changed|expired)/.test(line) || /Log(Error|Warning)|· (Android|iPhone)/.test(line)) continue;
      for (const [, text] of line.matchAll(/"([^"]*)"/g)) if (/[a-zçğıöşü] /.test(text) && !codes.has(text) && !text.includes('{MaxPeople}')) missing.push(`${f}: ${text}`);
    }
  assert.deepEqual(missing, []);
  assert.ok(codes.size > 50);
  assert.deepEqual([...codes.values()].filter((c) => !enErrors[c]), []);
  assert.deepEqual(Object.keys(enErrors).filter((c) => ![...codes.values()].includes(c)), []);
});
