// Site internet yokken de açılsın: son sürümün sayfası ve paketi tarayıcıda durur, grup verisini uygulama kendisi saklar.
// API'ye (/api) hiç dokunmaz: kişisel veri burada saklanmaz.
const CACHE = 'ortak-hesap';
const NETWORK_MS = 5000; // zayıf bağlantıda beyaz ekranda bekletme

// Sayfayı ve içindeki dosyaları birlikte saklar; sayfa değişmediyse bir şey indirmez. Hepsi inmeden eskisi silinmez.
async function keep(res) {
  const html = await res.clone().text();
  const cache = await caches.open(CACHE);
  if (html === (await (await cache.match('/'))?.text())) return;
  const files = [...html.matchAll(/(?:src|href)="(\/[^"/][^"]*)"/g)].map((m) => m[1]);
  await cache.addAll(files);
  await cache.put('/', res);
  const wanted = new Set(['/', ...files]);
  for (const req of await cache.keys()) if (!wanted.has(new URL(req.url).pathname)) await cache.delete(req);
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(fetch('/', { cache: 'no-cache' }).then((r) => (r.ok ? keep(r) : Promise.reject(new Error(String(r.status))))));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function page(e) {
  const online = fetch(e.request).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r;
  });
  // Hemen kaydedilir: sayfa eski hâliyle açıldıktan sonra gelen yeni sürüm de saklansın.
  e.waitUntil(online.then((r) => keep(r.clone())).catch(() => {}));
  try {
    return await Promise.race([online, new Promise((_, fail) => setTimeout(() => fail(new Error('yavaş')), NETWORK_MS))]);
  } catch {
    return (await caches.match('/')) ?? online;
  }
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api')) return;
  if (e.request.mode === 'navigate') e.respondWith(page(e));
  else e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request)));
});

// Bildirimin içi boş gelir (harcama bilgisi Google/Apple sunucularından geçmesin); ne olduğu uygulama açılınca görülür.
self.addEventListener('push', (e) => e.waitUntil(self.registration.showNotification('Ortak Hesap', { body: 'Grubunda yeni bir hareket var.', tag: 'hareket' })));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((all) => (all[0] ? all[0].focus() : self.clients.openWindow('/'))));
});
