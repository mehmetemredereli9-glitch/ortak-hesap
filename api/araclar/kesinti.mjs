// Kesinti provası: API çalışırken veritabanı kapanır, açılır; sonra API öldürülüp yeniden başlatılır. Hiçbir kayıt kaybolmamalı ya da çiftlenmemeli.
// Kullanım (yalnız deneme ortamında): URL=http://localhost:8080/api DB_STOP="..." DB_START="..." API_RESTART="..." node api/araclar/kesinti.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const { URL: BASE, DB_STOP, DB_START, API_RESTART } = process.env;
assert(/^http:\/\/localhost[:/]/.test(BASE ?? ''), 'Yalnız localhost: canlı siteye karşı çalıştırılmaz');
const headers = { 'Content-Type': 'application/json' };
const call = (path, method = 'GET', body) => fetch(BASE + path, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(40_000) });
const probe = (path) => fetch(BASE + path, { signal: AbortSignal.timeout(40_000) }); // barındırıcı gibi, oturumsuz
const ok = async (r) => { assert(r.ok, `${r.url} ${r.status}`); return r.status === 204 ? null : r.json(); };
const run = (command) => execSync(command, { stdio: 'ignore', timeout: 60_000 });
const until = async (what, test) => { const t = Date.now(); while (Date.now() - t < 60_000) { if (await test().catch(() => false)) return ((Date.now() - t) / 1000).toFixed(1); await sleep(300); } throw Error(`60 saniyede olmadı: ${what}`); };
const step = (text) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);

headers.Authorization = `Bearer ${(await ok(await call('/auth/register', 'POST', { email: `${randomUUID()}@ornek.com`, password: randomUUID(), name: 'Prova' }))).token}`;
const g = `/groups/${(await ok(await call('/groups', 'POST', { name: 'Kesinti' }))).id}`;
const me = (await ok(await call(g))).people[0].id;
const expense = (cents) => ({ id: randomUUID(), title: 'Prova', amountCents: cents, payerId: me, participantIds: [me], kind: 'expense', method: 'card', category: 'market' });
const [before, during] = [expense(1001), expense(2002)];
await ok(await call(`${g}/expenses`, 'POST', before));

run(DB_STOP);
step('veritabanı kapatıldı');
for (const r of [await call(g), await call(`${g}/expenses`, 'POST', during)]) {
  assert.equal(r.status, 503);
  assert.equal(await r.text(), ''); // gövdesiz: uygulama kaydı cihazda bekletir (src/api.ts)
}
assert.equal((await probe('/health')).status, 200); // sunucu ayakta: barındırıcı boşuna yeniden başlatmasın
assert.equal((await probe('/health/ready')).status, 503);
step('istekler 503 aldı, sunucu ayakta');

run(DB_START);
step(`veritabanı açıldı, API ${await until('ready', async () => (await probe('/health/ready')).ok)} saniyede toparlandı`);
await ok(await call(`${g}/expenses`, 'POST', during)); // uygulamanın kuyruğu aynı kimlikle yeniden gönderir
await ok(await call(`${g}/expenses`, 'POST', during));
const check = async () => assert.deepEqual((await ok(await call(g))).expenses.map((e) => e.amountCents).sort(), [1001, 2002]);
await check();
step('kesinti sırasındaki kayıt bir kez kaydedildi');
assert((await ok(await probe('/health/metrics'))).recentServerErrors >= 2, 'kesinti ölçüme yansımalı: nabız uyarısı buna bakar');

if (API_RESTART) {
  run(API_RESTART);
  step(`API yeniden başladı, ${await until('health', async () => (await probe('/health')).ok)} saniye`);
  await check(); // aynı oturum, aynı kayıtlar
  step('oturum ve kayıtlar duruyor');
}
step('Prova geçti');
