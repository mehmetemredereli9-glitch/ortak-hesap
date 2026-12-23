// Canlı siteye ölçülü yük: 5 demo hesabı, basamak basamak eşzamanlı istek. Yaklaşık 70 saniye sürer.
// Yalnız kendi siteniz için: node api/araclar/canli-yuk.mjs [adres]
const base = (process.argv[2] ?? 'https://ortak-hesap.onrender.com') + '/api';
const steps = [1, 5, 10, 20], seconds = 12;

const login = async () => {
  const r = await fetch(base + '/auth/demo', { method: 'POST' });
  if (!r.ok) throw new Error(`Demo açılamadı: ${r.status}`);
  const headers = { Authorization: `Bearer ${(await r.json()).token}`, 'Content-Type': 'application/json' };
  const [group] = await (await fetch(base + '/groups', { headers })).json();
  const { people } = await (await fetch(`${base}/groups/${group.id}`, { headers })).json();
  return { headers, url: `${base}/groups/${group.id}`, people: people.map((p) => p.id) };
};
const users = [];
for (let i = 0; i < 5; i++) users.push(await login());

const read = (u) => fetch(`${u.url}?byMonth=true`, { headers: u.headers });
const write = (u) => fetch(`${u.url}/expenses`, { method: 'POST', headers: u.headers, body: JSON.stringify({
  id: crypto.randomUUID(), title: 'Yük', amountCents: 1000, payerId: u.people[0], participantIds: u.people, kind: 'expense', method: 'card', category: 'other', date: new Date().toISOString() }) });

async function run(name, clients, limit, send) {
  const times = [], codes = {};
  const end = Date.now() + seconds * 1000;
  let left = limit;
  await Promise.all(Array.from({ length: clients }, async (_, i) => {
    while (Date.now() < end && left-- > 0) {
      const start = performance.now();
      const code = await send(users[i % users.length]).then(async (r) => { await r.arrayBuffer(); return r.status; }, () => 'bağlantı');
      times.push(performance.now() - start);
      codes[code] = (codes[code] ?? 0) + 1;
    }
  }));
  times.sort((a, b) => a - b);
  const at = (p) => Math.round(times[Math.floor((times.length - 1) * p)]);
  const bad = Object.entries(codes).filter(([c]) => !(c < 400)).reduce((n, [, x]) => n + x, 0);
  console.log(`${name} | ${clients} istemci | ${times.length} istek | ${at(.5)} ms | ${at(.95)} ms | ${at(1)} ms | hata ${bad} ${JSON.stringify(codes)}`);
  if (bad > times.length / 20) { console.log('Hata %5 üstünde, duruyorum'); process.exit(1); }
}
console.log('İş | Eşzamanlı | İstek | p50 | p95 | en uzun | Hata');
for (const n of steps) await run('Okuma', n, Infinity, read);
await run('Yazma', 10, 200, write); // kullanıcı başına dakikada 60 yazma sınırının altında
