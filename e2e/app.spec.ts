import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';

// browser.newContext ile açılan sayfalar kendiliğinden kapanmaz: arkada çalışmayı sürdürür, WebKit'te her tıklama saniyeler sürmeye başlar.
test.afterEach(async ({ browser }) => { await Promise.all(browser.contexts().map((c) => c.close())); });

// Uygulamanın kendi penceresi: beklenen metni taşır, son düğmesiyle onaylanır.
async function ok(page: Page, text: string | RegExp) {
  const box = page.getByRole('alertdialog').filter({ hasText: text });
  await expect(box).toBeVisible();
  await box.getByRole('button').last().click();
  await expect(box).toHaveCount(0);
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

async function signUp(browser: Browser, path: string, name: string) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(path);
  await page.getByRole('button', { name: 'Hesabım yok, kayıt ol' }).click();
  await page.getByLabel('Adınız').fill(name);
  await page.getByLabel('E-posta').fill(`e2e-${crypto.randomUUID()}@ornek.com`);
  await page.getByLabel('Şifre', { exact: true }).fill(crypto.randomUUID());
  await page.getByRole('button', { name: 'Kayıt ol', exact: true }).click();
  await expect(page.getByText('Davet koduyla katıl')).toBeVisible();
  return page;
}

// Grup kurar, verilen adları ekler ve davet kodunu döner.
async function createGroup(page: Page, people: string[]) {
  await page.getByLabel('Yeni grubun adı').fill('E2E Ev');
  await page.getByRole('button', { name: 'Oluştur' }).click();
  if (people.length) await page.getByRole('button', { name: 'Kişi ekle' }).click();
  for (const p of people) {
    await page.getByLabel('Eklenecek kişinin adı').fill(p);
    await page.getByRole('button', { name: 'Ekle', exact: true }).click();
    await expect(page.getByRole('button', { name: new RegExp(p) })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Davet et' }).click();
  await expect(page.getByRole('button', { name: 'Daveti paylaş' })).toBeVisible();
  return page.getByText(/^[A-Z2-9]{10}$/).innerText();
}

test('demo: harcama eklenir, düzenlenir, geçmişte eski ve yeni tutar görünür', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Harcama ekle' }).click();

  // Noktalı kuruş da doğru okunmalı (12.50 bir ara 1.250 TL sayılıyordu).
  await page.getByLabel('Tutar (TL)').fill('12.50');
  await page.getByLabel('Açıklama').fill('E2E kahve');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  const row = page.getByRole('button', { name: /E2E kahve/ });
  await expect(row).toContainText('12,50');

  await row.click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Tutar (TL)').last().fill('20');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await expect(page.getByText(/^20,00\s₺$/).first()).toBeVisible();

  await page.goto('/activity');
  await expect(page.getByLabel(/^Tutar: önceki 12,50\s₺, yeni 20,00\s₺$/)).toBeVisible();
  await page.getByRole('button', { name: 'Silme', exact: true }).click();
  await expect(page.getByText(/^Tutar$/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('oturumu geçersiz kalan kişi boş grup değil giriş ekranını görür', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  await context.clearCookies();
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Oturumun kapandı')).toBeVisible();
});

type Saved = { id: string; title: string; amountCents: number; payerId: string; participantIds: string[]; kind: string; method: string; category: string; version: number ; shares: number[] };
// Cihazdaki kopya değil, sunucudaki kayıtlar.
async function onServer(page: Page, title: string) {
  const [group] = await (await page.request.get('/api/groups')).json();
  const { expenses } = await (await page.request.get('/api/groups/' + group.id)).json();
  return { groupId: group.id as string, list: (expenses as Saved[]).filter((e) => e.title === title) };
}
const amounts = async (page: Page, title: string) => (await onServer(page, title)).list.map((e) => e.amountCents);

async function demo(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
}
async function add(page: Page, title: string, amount: string, offline = false) {
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill(amount);
  await page.getByLabel('Açıklama').fill(title);
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  if (offline) await ok(page, 'bu cihazda tutuldu');
  await expect(page.getByRole('button', { name: new RegExp(title) })).toContainText(amount);
}
// Bağlantı ya da saat değişince açık sayfa bekleyen kaydı hemen gönderir; o sırada yenilenirse istek yarıda kalır.
// Hangi sayfanın gönderdiği belli olsun diye değişiklik sayfa kapalıyken yapılır.
async function reopen(page: Page, change: () => Promise<void>) {
  await page.goto('about:blank');
  await change();
  await page.goto('/');
}
async function edit(page: Page, title: string, amount: string, offline = false) {
  await page.getByRole('button', { name: new RegExp(title) }).click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Tutar (TL)').last().fill(amount);
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  if (offline) await ok(page, 'bu cihazda tutuldu');
  await expect(page.getByText(new RegExp(`^${amount},00\\s₺$`)).filter({ visible: true }).first()).toBeVisible();
}

test('internetsiz eklenip düzenlenen harcama bağlantı gelince son hâliyle kaydedilir', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  // Ekleyen kişi ödeyen olarak seçili gelir; seçim ekran okuyucuya da söylenir.
  await expect(page.getByRole('button', { name: 'Deniz', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('checkbox', { name: 'Bora' })).toBeChecked();

  await context.setOffline(true);
  await page.getByLabel('Tutar (TL)').fill('100');
  await page.getByLabel('Açıklama').fill('E2E internetsiz');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await ok(page, 'bu cihazda tutuldu');
  const row = page.getByRole('button', { name: /E2E internetsiz/ });
  await expect(row).toContainText('100,00');
  await row.click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Tutar (TL)').last().fill('150');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await ok(page, 'bu cihazda tutuldu');
  await expect(page.getByText(/^150,00\s₺$/).filter({ visible: true }).first()).toBeVisible();

  await context.setOffline(false);
  await page.goto('/');
  await expect(row).toContainText('150,00');
  // Cihazdaki kopya değil, sunucudaki kayıt: tek kayıt ve son tutar.
  const saved = async () => {
    const [group] = await (await page.request.get('/api/groups')).json();
    const { expenses } = await (await page.request.get('/api/groups/' + group.id)).json();
    return expenses.filter((e: { title: string }) => e.title === 'E2E internetsiz').map((e: { amountCents: number }) => e.amountCents);
  };
  await expect.poll(saved).toEqual([15000]);
});

test('site internet yokken yenilenince de açılır', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => null));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('İnternet yok')).toBeVisible();
  await page.getByRole('button', { name: /Pizza/ }).first().click();
  await expect(page.getByText('180,00').filter({ visible: true }).first()).toBeVisible();
});

test('tutarla bölmede payı sıfır olan kişiyle kayıt sonradan düzenlenir', async ({ page }) => {
  await demo(page);
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('50');
  await page.getByLabel('Açıklama').fill('E2E pay');
  await page.getByRole('tab', { name: 'Tutarla' }).click();
  await page.getByLabel('Deniz payı').fill('20');
  await page.getByLabel('Ayşe payı').fill('30');
  await page.getByLabel('Bora payı').fill('');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await page.getByRole('button', { name: /E2E pay/ }).click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await expect(page.getByLabel('Bora payı')).toHaveValue('0,00');
  await page.getByLabel('Açıklama').last().fill('E2E pay yeni');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await expect.poll(() => amounts(page, 'E2E pay yeni')).toEqual([5000]);
});

test('fiş fotoğrafı yüklenir, sunucudan geri açılır', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('45');
  await page.getByLabel('Açıklama').fill('E2E fiş');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Galeri/ }).click();
  await (await chooser).setFiles('assets/favicon.png');
  await expect(page.getByLabel('Fiş fotoğrafı')).toBeVisible();
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  const row = page.getByRole('button', { name: /E2E fiş/ });
  await expect(row).toBeVisible();
  await page.reload(); // cihazdaki dosya değil, sunucudaki açılsın
  await row.click();
  await expect(page.getByText('Fişi değiştir')).toBeVisible();
  await expect(page.getByLabel('Fiş fotoğrafı')).toBeVisible();
});

test('davet, telefonun paylaş penceresine kod ve bağlantıyla gider', async ({ page }) => {
  // Safari, paylaşımı yalnız dokunmanın hemen ardından açar; arada sunucu beklenirse reddeder.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: (d: ShareData) => { document.title = navigator.userActivation.isActive ? d.text! : 'dokunma yok'; return Promise.resolve(); } });
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Davet et' }).click();
  await page.getByRole('button', { name: 'Daveti paylaş' }).click();
  await expect(page).toHaveTitle(/\/groups\?code=[A-Z2-9]{10}\s+Davet kodu: [A-Z2-9]{10}/);
});

test('borcun bir kısmı ödenir, kalan borç doğru görünür', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Ödendi' }).click();
  await page.getByRole('button', { name: /^Ödendi: / }).first().click();
  await expect(page.getByLabel('Ödenen tutar (TL)')).toHaveValue(/\d/);
  await page.getByLabel('Ödenen tutar (TL)').fill('10');
  await expect(page.getByText(/kadarı kalır/)).toBeVisible();
  await page.getByRole('button', { name: 'Ödemeyi kaydet' }).click();
  await expect(page).toHaveURL(/\/settle$/); // kaydedilince döner; önce yenilenirse istek yarıda kesilir
  await page.goto('/');
  await expect(page.getByRole('button', { name: /ödeme.*10,00/s })).toBeVisible();
});

test('davet bağlantısıyla gelen, adı ekliyse o kişi olarak katılır; kuran onu çıkarabilir', async ({ browser }) => {
  const ali = await signUp(browser, '/login', 'Ali');
  const code = await createGroup(ali, ['Ayşe']);

  const ayse = await signUp(browser, '/groups?code=' + code, 'Ayşe Y.');
  await expect(ayse.getByLabel('Davet kodu')).toHaveValue(code);
  await ayse.getByRole('button', { name: 'Katıl', exact: true }).click();
  await ayse.getByRole('button', { name: 'Ayşe', exact: true }).click();
  await ok(ayse, 'Ayşe sen misin?');
  await expect(ayse.getByText('Ayşe (sen)')).toBeVisible();
  await expect(ayse.getByText('2 kişi')).toBeVisible();

  await ali.reload();
  await ali.getByRole('button', { name: /Ayşe/ }).click();
  await ali.getByRole('button', { name: 'Gruptan çıkar' }).click();
  await ok(ali, 'gruptan çıkarılsın mı?');
  await expect(ali.getByText('Ayşe (ayrıldı)').filter({ visible: true }).first()).toBeVisible();
  await ayse.goto('/');
  await expect(ayse).toHaveURL(/\/groups$/);
});

test('kuran ayrılınca yetki geçer; iki kayıtlı kişi birleşir', async ({ browser }) => {
  const ali = await signUp(browser, '/login', 'Ali');
  const code = await createGroup(ali, ['Ayşe']);
  const join = async (name: string) => {
    const page = await signUp(browser, '/groups?code=' + code, name);
    await page.getByRole('button', { name: 'Katıl', exact: true }).click();
    await page.getByRole('button', { name: 'Hiçbiri, yeni kişi olarak katıl' }).click();
    await expect(page.getByText(name + ' (sen)')).toBeVisible();
    return page;
  };
  const bora = await join('Bora');
  const zeynep = await join('Zeynep');

  // 100 ₺ dört kişiye (Ali, Ayşe, Bora, Zeynep) eşit: Zeynep, Ayşe'nin de kendisi olduğunu söyleyince payı 50 ₺ olur.
  await zeynep.getByRole('button', { name: 'Harcama ekle' }).click();
  await zeynep.getByLabel('Tutar (TL)').fill('100');
  await zeynep.getByLabel('Açıklama').fill('E2E ortak');
  await zeynep.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await expect(zeynep.getByRole('button', { name: /E2E ortak/ })).toContainText('75,00');
  await zeynep.getByRole('button', { name: /Ayşe.*Ödedi/s }).click();
  await zeynep.getByRole('button', { name: 'Bu kişi benim' }).click();
  await ok(zeynep, 'Ayşe sen misin?');
  await expect(zeynep.getByText('Ayşe (sen)')).toBeVisible();
  await expect(zeynep.getByRole('button', { name: /E2E ortak/ })).toContainText('50,00');
  await expect(zeynep.getByText('3 kişi')).toBeVisible();

  const canRemove = async (page: Page) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Ayşe.*Ödedi/s }).click();
    await expect(page.getByText('Toplam payı')).toBeVisible();
    return page.getByRole('button', { name: 'Gruptan çıkar' }).isVisible();
  };
  expect(await canRemove(bora)).toBe(false);
  await ali.goto('/groups');
  await ali.getByRole('button', { name: 'Grup ayarları' }).click();
  await ali.getByRole('button', { name: 'Gruptan ayrıl' }).click();
  await ok(ali, 'Gruptan ayrılınsın mı?');
  await expect(ali).toHaveURL(/\/groups$/);
  expect(await canRemove(bora)).toBe(true);

  // Yanlış kişiyi seçtiyse geri döner: Ayşe kayıtlarıyla kalır, Zeynep'e yeni kişi açılır.
  await zeynep.goto('/');
  await zeynep.getByRole('button', { name: /Ayşe.*Ödedi/s }).click();
  await zeynep.getByRole('button', { name: 'Bu kişi ben değilim' }).click();
  await ok(zeynep, 'sen değil misin?');
  await expect(zeynep.getByText('Zeynep (sen)')).toBeVisible();
  await expect(zeynep.getByRole('button', { name: /Ayşe.*Ödedi/s })).toBeVisible();
});

// Kayıt olur; e-posta ve şifreyi de döner ki başka bir "cihazdan" girilebilsin.
async function signUpWithPassword(browser: Browser, options = {}) {
  const page = await (await browser.newContext(options)).newPage();
  const [email, password] = [`e2e-${crypto.randomUUID()}@ornek.com`, crypto.randomUUID()];
  await page.goto('/login');
  await page.getByRole('button', { name: 'Hesabım yok, kayıt ol' }).click();
  await page.getByLabel('Adınız').fill('Ali');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Kayıt ol', exact: true }).click();
  await expect(page.getByText('Davet koduyla katıl')).toBeVisible();
  return { page, email, password };
}

async function signIn(page: Page, email: string, password: string, shared = false) {
  await page.goto('/login');
  await page.getByLabel('E-posta').fill(email);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  if (shared) await page.getByRole('checkbox', { name: 'Bu ortak bir cihaz' }).click();
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await expect(page.getByText('Davet koduyla katıl')).toBeVisible();
}

test('kaybolan cihaz listeden kapatılır, o cihaz girişe döner', async ({ browser }) => {
  const { page, email, password } = await signUpWithPassword(browser);
  const lost = await (await browser.newContext()).newPage();
  await signIn(lost, email, password);
  await tab(page, 'Hesabım');
  await page.getByRole('button', { name: 'Açık cihazlar' }).click();
  await expect(page.getByText('(bu cihaz)')).toBeVisible();
  await page.getByRole('button', { name: 'Çıkış yaptır' }).click();
  await expect(page.getByRole('button', { name: 'Çıkış yaptır' })).toHaveCount(0);
  await lost.reload();
  await expect(lost.getByRole('button', { name: 'Giriş yap', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Giriş yapılan')).toBeVisible();
});

test('ortak cihazda iz kalmaz: veri yalnız sekmede durur, internetsiz kayıt kaybolmak yerine reddedilir', async ({ browser }) => {
  const { page: own, email, password } = await signUpWithPassword(browser);
  await createGroup(own, ['Bora']);
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email, password, true);
  await page.getByRole('button', { name: 'E2E Ev' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  const kept = () => page.evaluate(() => [localStorage, sessionStorage].map((s) => Object.keys(s).filter((k) => k.startsWith('ortakhesap.cache.')).length));
  await expect.poll(kept).toEqual([0, 1]);

  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('10');
  await page.getByLabel('Açıklama').fill('İnternetsiz');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await ok(page, 'Ortak cihazda kayıt saklanmaz');
  await expect(page.getByLabel('Açıklama')).toHaveValue('İnternetsiz'); // yazılanlar ekranda durur
  await context.setOffline(false);

  await page.goto('/account');
  await page.getByRole('button', { name: 'Çıkış yap', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Giriş yap', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('ortakhesap.')))).toEqual([]);
});

// Anlık haber: 15 saniyelik yoklama beklenmez. Bağlantı kurulamazsa (engelleyen ağ, eski sunucu) yoklama işi görür.
for (const blocked of [false, true])
  test(blocked ? 'anlık haber bağlantısı engelliyken değişiklik yoklamayla görünür' : 'başkasının eklediği harcama birkaç saniyede kendiliğinden görünür', async ({ browser }) => {
    test.setTimeout(60_000);
    const [one, two] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
    if (blocked) await two.routeWebSocket(/\/api\/live/, (ws) => ws.close());
    const connected = blocked ? null : two.waitForEvent('websocket', { predicate: (ws) => ws.url().endsWith('/api/live') });
    await one.goto('/login');
    await one.getByRole('button', { name: 'Demo olarak dene' }).click();
    await expect(one.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
    await two.context().addCookies(await one.context().cookies()); // aynı hesabın ikinci cihazı
    const storage = await one.evaluate(() => JSON.stringify(localStorage));
    await two.goto('/login');
    await two.evaluate((s) => Object.entries(JSON.parse(s) as Record<string, string>).forEach(([k, v]) => localStorage.setItem(k, v)), storage);
    await two.goto('/');
    await expect(two.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
    if (connected) await (await connected).waitForEvent('framereceived'); // el sıkışma bitti

    await one.getByRole('button', { name: 'Harcama ekle' }).click();
    await one.getByLabel('Tutar (TL)').fill('77');
    await one.getByLabel('Açıklama').fill('Anlık simit');
    await one.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await expect(one.getByRole('button', { name: /Anlık simit/ })).toBeVisible();
    await expect(two.getByRole('button', { name: /Anlık simit/ })).toBeVisible({ timeout: blocked ? 25_000 : 5_000 });
  });

test('7 gün kullanılmayan cihazdaki grup verisi silinir', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  const cached = () => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('ortakhesap.cache.')).length);
  await expect.poll(cached).toBe(1);
  // Yoldaki bir yoklama saati yeniden bugüne almasın: önce uygulamadan çıkılır, saat aynı adresin boş sayfasında değiştirilir.
  await page.goto('/api/health');
  await page.evaluate(() => localStorage.setItem('ortakhesap.seen', String(Date.now() - 8 * 86_400_000)));
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Giriş yap', exact: true })).toBeVisible();
  expect(await cached()).toBe(0);
});

test('uzun liste parça parça çizilir, bakiye ve arama bütün kayıtlara bakar', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  // Demo hesabının bugüne eklediği 55 kayıt ilk parçayı doldurur; örnek kayıtlar sonraki parçada kalır.
  await page.evaluate(async () => {
    const id = localStorage.getItem('ortakhesap.group');
    const { people } = await (await fetch(`/api/groups/${id}`)).json();
    for (let i = 0; i < 55; i++)
      await fetch(`/api/groups/${id}/expenses`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Kayıt ${i}`, amountCents: 100, payerId: people[0].id, participantIds: [people[0].id], kind: 'expense', method: 'cash', category: 'other' }) });
  });
  await page.reload();
  await expect(page.getByText('77 adet')).toBeVisible(); // 22 örnek + 55
  await tab(page, 'Harcamalar');
  await expect(page.getByText('77 kayıt')).toBeVisible();
  await expect(page.getByRole('button', { name: /Konser/ })).toHaveCount(0);
  await page.getByLabel('Harcama ara').fill('konser');
  await expect(page.getByRole('button', { name: /Konser/ })).toBeVisible();
  await page.getByLabel('Harcama ara').fill('');
  await page.getByRole('button', { name: /Daha eski harcamalar/ }).click();
  await expect(page.getByRole('button', { name: /Konser/ })).toBeVisible();
});

// Gerçek sunucuda yeni grup açar; ekrandaki grubu değiştirmez.
const newGroup = (page: Page, name: string) => page.evaluate(async (n) => (await (await fetch('/api/groups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: n }) })).json()).id as string, name);

test('grup değişince eski grubun davet kodu ve verisi ekranda kalmaz', async ({ browser }) => {
  const page = await signUp(browser, '/login', 'Ali');
  const code = await createGroup(page, ['Zeynep']);
  const id = await newGroup(page, 'Tatil');
  // Yeni grubun cevabı bekletilir. page.route yerine sayfanın içinde: WebKit yük altında araya girmeyi bazen kaçırıyor.
  await page.evaluate((g) => {
    const real = window.fetch;
    const wait = new Promise<void>((r) => { (window as unknown as { release: () => void }).release = r; });
    window.fetch = async (...a) => { if (String(a[0]).includes(`/groups/${g}?`)) await wait; return real(...a); };
  }, id);
  await tab(page, 'Gruplar');
  await page.getByRole('button', { name: 'Tatil' }).click();
  await expect(page.getByText('Yükleniyor…')).toBeVisible();
  await expect(page.getByText(/Zeynep/).filter({ visible: true })).toHaveCount(0); // eski grup yenisiymiş gibi görünmez
  await page.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect(page.getByRole('button', { name: 'Davet et' })).toBeVisible();
  await expect(page.getByText(code)).toHaveCount(0);
  await expect(page.getByText('1 kişi')).toBeVisible();
});

test('internet yokken de grup değiştirilir', async ({ browser }) => {
  const page = await signUp(browser, '/login', 'Ali');
  await createGroup(page, ['Zeynep']);
  await newGroup(page, 'Tatil');
  const go = async (name: string) => {
    await tab(page, 'Gruplar');
    await page.getByRole('button', { name }).click();
  };
  await go('Tatil');
  await expect(page.getByText('1 kişi')).toBeVisible();
  await page.context().setOffline(true);
  await go('E2E Ev');
  await expect(page.getByText('İnternet yok')).toBeVisible();
  await expect(page.getByRole('button', { name: /Zeynep/ })).toBeVisible();
  await go('Tatil');
  await expect(page.getByText('1 kişi')).toBeVisible();
});

test('kişinin adı düzeltilir; son üye ayrılırken grubun silineceği söylenir', async ({ browser }) => {
  const page = await signUp(browser, '/login', 'Ali');
  await createGroup(page, ['Zeynp']);
  await page.getByRole('button', { name: /Zeynp/ }).click();
  await page.getByLabel('Yeni ad').fill('Zeynep');
  await page.getByRole('button', { name: 'Adı kaydet' }).click();
  await expect(page.getByText('Zeynep').filter({ visible: true }).first()).toBeVisible();
  await page.goto('/groups');
  await page.getByRole('button', { name: 'Grup ayarları' }).click();
  await page.getByRole('button', { name: 'Gruptan ayrıl' }).click();
  await ok(page, 'kalıcı olarak silinir');
  await expect(page).toHaveURL(/\/groups$/);
  await expect(page.getByRole('button', { name: 'E2E Ev' })).toHaveCount(0);
});

test('demodan kayda geçen kayıt formunu görür', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByText('22 adet')).toBeVisible(); // giriş ekranında da "Kayıt ol" var, demo açılmadan ona basılmasın
  await page.getByRole('button', { name: 'Kayıt ol', exact: true }).click();
  await expect(page.getByLabel('Adınız')).toBeVisible();
});

test('tarayıcının deposu doluyken de veri görünür', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.startsWith('ortakhesap.cache.')) throw new DOMException('dolu', 'QuotaExceededError');
      set.call(this, k, v);
    };
  });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByText('22 adet')).toBeVisible();
});

test('bozuk doğrulama bağlantısı açıkça söylenir', async ({ page }) => {
  await page.goto('/verify?token=bozuk');
  await expect(page.getByText(/Bağlantı geçersiz/)).toBeVisible();
});

test('e-postasını doğrulamayan uyarı görür', async ({ browser }) => {
  const page = await signUp(browser, '/groups', 'E2E Doğrula');
  await tab(page, 'Hesabım');
  // CI'daki yayın ayarlı sunucuda e-posta kurulu değildir, orada uyarı çıkmaması doğrudur; geliştirme ayarlı "iphone" sunucusunda çıkar.
  const asked = await page.evaluate(async () => (await (await fetch('/api/me')).json()).verifyEmail);
  await expect(page.getByText('Giriş yapılan')).toBeVisible();
  await expect(page.getByText(/E-postan doğrulanmadı/)).toHaveCount(asked ? 1 : 0);
  if (asked) {
    await page.getByRole('button', { name: 'Yeniden gönder' }).click();
    await ok(page, 'Az önce gönderildi'); // kayıtta gitmişti, dakikada bir
  }
  await page.context().close();
});

test('gizlilik sayfası giriş yapmadan okunur', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Gizlilik' }).click();
  await expect(page.getByText('Hangi bilgiler saklanır?')).toBeVisible();
});

test('giriş yapmayan kişi grup ekranını göremez', async ({ page }) => {
  await page.goto('/groups');
  await expect(page).toHaveURL(/\/login$/);
});

// Sahte sunucu cevabı kullanan testler: service worker açıkken WebKit istekleri page.route'a uğratmaz.
test.describe('sahte sunucu cevabıyla', () => {
  test.use({ serviceWorkers: 'block' });

  test('eski sürümdeki sunucuyla da çalışır', async ({ page }) => {
    // Eski sunucu byMonth'u tanımaz, bütün listeyi döner.
    await page.route(/\/api\/groups\/[^/]+\?byMonth=true/, (r) => r.continue({ url: r.request().url().replace(/\?.*/, '') }));
    await page.goto('/login');
    await page.getByRole('button', { name: 'Demo olarak dene' }).click();
    await expect(page.getByText('22 adet')).toBeVisible();
  });

  test('veri gelmeden 0 TL gösterilmez', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Demo olarak dene' }).click();
    await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
    let release = () => {};
    const wait = new Promise<void>((r) => { release = r; });
    await page.route(/\/api\/groups\/[^/]+$/, async (route) => { await wait; await route.continue(); });
    await page.goto('/');
    await expect(page.getByText('Yükleniyor…')).toBeVisible();
    await expect(page.getByText(/^0,00/)).toHaveCount(0);
    release();
    await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  });

  test('sunucunun reddettiği internetsiz kayıt kaybolmaz, düzeltilip gönderilir', async ({ page, context }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'Demo olarak dene' }).click();
    await page.getByRole('button', { name: 'Harcama ekle' }).click();
    await context.setOffline(true);
    await page.getByLabel('Tutar (TL)').fill('77');
    await page.getByLabel('Açıklama').fill('E2E red');
    await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await ok(page, 'bu cihazda tutuldu');
    await expect(page.getByRole('button', { name: /E2E red/ })).toContainText('gönderilmedi');

    await page.route(/\/expenses$/, (r) => r.fulfill({ status: 400, json: { error: 'Kişi artık yok.' } }));
    await reopen(page, () => context.setOffline(false));
    await ok(page, 'Bekleyen kayıt');
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toBeVisible();
    await expect(page.getByText('E2E red · 77,00')).toBeVisible();
    await expect(page.getByRole('button', { name: /E2E red/ })).toHaveCount(0); // listede ve bakiyede yok
    await page.unroute(/\/expenses$/);
    await page.getByRole('button', { name: 'Düzelt' }).click();
    await page.getByLabel('Tutar (TL)').last().fill('78');
    await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toHaveCount(0);
    const saved = async () => {
      const [group] = await (await page.request.get('/api/groups')).json();
      const { expenses } = await (await page.request.get('/api/groups/' + group.id)).json();
      return expenses.filter((e: { title: string }) => e.title === 'E2E red').map((e: { amountCents: number }) => e.amountCents);
    };
    await expect.poll(saved).toEqual([7800]);
  });

  test('donan bağlantı kaydı bekletmez: harcama cihazda tutulur', async ({ page }) => {
    await page.clock.install();
    await page.goto('/login');
    await page.getByRole('button', { name: 'Demo olarak dene' }).click();
    await page.getByRole('button', { name: 'Harcama ekle' }).click();
    await page.route(/\/api\/groups\//, () => {}); // cevap hiç gelmez
    await page.getByLabel('Tutar (TL)').fill('70');
    await page.getByLabel('Açıklama').fill('E2E donuk');
    await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await expect(page.getByRole('button', { name: 'Kaydediliyor…' })).toBeVisible();
    await page.clock.runFor(46_000);
    await page.clock.runFor(120_000); // ana ekranın yenilemesi de zaman aşımına uğrar, cihazdaki veri gösterilir
    await expect(page.getByRole('button', { name: /E2E donuk/ })).toContainText('gönderilmedi');
  });

  test('ekleme geçici hata alırsa düzenlemesi de bekler, sonra son hâliyle kaydedilir', async ({ page, context }) => {
    await demo(page);
    await context.setOffline(true);
    await add(page, 'E2E sıra', '100', true);
    await edit(page, 'E2E sıra', '150', true);
    let tries = 0;
    await page.route(/\/expenses$/, (r) => { tries++; return r.fulfill({ status: 500, json: { error: 'Geçici hata' } }); });
    await context.setOffline(false);
    await page.goto('/');
    await expect.poll(() => tries).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: /E2E sıra/ })).toContainText('150,00');
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toHaveCount(0);
    await page.unroute(/\/expenses$/);
    await reopen(page, () => page.clock.setSystemTime(Date.now() + 3_600_000)); // hata alan kayıt aralık açılarak denenir
    await expect.poll(() => amounts(page, 'E2E sıra')).toEqual([15000]);
  });

  test('sunucu hep hata verirse kayıt sonsuza dek denenmez, kullanıcı yeniden gönderir', async ({ page, context }) => {
    test.setTimeout(120_000); // sayfa on kez açılır
    await demo(page);
    await context.setOffline(true);
    await add(page, 'E2E takıldı', '60', true);
    let tries = 0;
    await page.route(/\/expenses$/, (r) => { tries++; return r.fulfill({ status: 500, json: { error: 'Beklenmeyen hata' } }); });
    await page.goto('about:blank');
    await context.setOffline(false);
    const start = Date.now();
    for (let i = 1; i <= 8; i++) {
      await reopen(page, () => page.clock.setSystemTime(start + i * 3_660_000)); // en uzun bekleyişten fazla
      await expect.poll(() => tries).toBe(i);
      // Cihaz hatayı deftere yazmadan sayfa yenilenirse o deneme sayılmamış olur.
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ortakhesap.queue') ?? '[]')[0]?.tries)).toBe(i);
    }
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toBeVisible();
    await reopen(page, () => page.clock.setSystemTime(start + 9 * 3_660_000));
    await expect(page.getByText('E2E takıldı · 60,00')).toBeVisible();
    expect(tries).toBe(8);

    await page.unroute(/\/expenses$/);
    await page.getByRole('button', { name: 'Yeniden dene' }).click();
    await expect.poll(() => amounts(page, 'E2E takıldı')).toEqual([6000]);
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toHaveCount(0);
  });

  test('bağlantıyla kaydedilen düzenleme, aynı kaydın bekleyen eski düzenlemesini kaldırır', async ({ page, context }) => {
    await demo(page);
    await add(page, 'E2E eski', '100');
    await context.setOffline(true);
    await edit(page, 'E2E eski', '110', true);
    // Bekleyen düzenleme sunucuda takılı kalır, yenisi geçer.
    await page.route(/\/expenses\/[^/]+$/, (r) => (r.request().postDataJSON()?.amountCents === 11000 ? r.fulfill({ status: 500, json: { error: 'Geçici hata' } }) : r.continue()));
    await context.setOffline(false);
    await page.goto('/');
    await edit(page, 'E2E eski', '120');
    await expect.poll(() => amounts(page, 'E2E eski')).toEqual([12000]);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('ortakhesap.queue'))).toBe('[]');
  });

  test('iki taraf aynı ödemeyi internetsiz girerse ikincisi sorulur; ayrı ödemeyse onayla kaydedilir', async ({ page, context }) => {
    await demo(page);
    await page.getByRole('button', { name: 'Ödendi' }).click();
    await page.getByRole('button', { name: /^Ödendi: / }).first().click();
    await page.getByLabel('Ödenen tutar (TL)').fill('12,34');
    const { from, to } = Object.fromEntries(new URL(page.url()).searchParams);
    const { groupId } = await onServer(page, '');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Ödemeyi kaydet' }).click();
    await ok(page, 'bu cihazda tutuldu');
    await page.getByRole('button', { name: 'Geri' }).filter({ visible: true }).click();
    await expect(page.getByRole('button', { name: /12,34/ })).toContainText('gönderilmedi');
    // Karşı taraf aynı ödemeyi 3 saat önce girmiş.
    const twin = { title: 'Ödeme', amountCents: 1234, payerId: from, participantIds: [to], kind: 'settlement', method: 'transfer', category: 'other', date: new Date(Date.now() - 3 * 3600_000).toISOString() };
    expect((await page.request.post(`/api/groups/${groupId}/expenses`, { data: twin })).status()).toBe(200);
    const paid = async () => (await amounts(page, 'Ödeme')).filter((c) => c === 1234).length;
    await reopen(page, () => context.setOffline(false));
    await ok(page, 'Bekleyen kayıt');
    await expect(page.getByText(/zaten kaydedilmiş olabilir/)).toBeVisible();
    expect(await paid()).toBe(1);
    await page.getByRole('button', { name: 'Ayrı ödeme, gönder' }).click();
    await expect.poll(paid).toBe(2);
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toHaveCount(0);

    // Bağlantı varken: önce sorar, onaylanınca kaydeder.
    await page.goto(`/pay?from=${from}&to=${to}&cents=1234`);
    await page.getByRole('button', { name: 'Ödemeyi kaydet' }).click();
    await ok(page, 'Aynı ödeme mi?');
    await expect.poll(paid).toBe(3);
  });

  test('ortak cihazda cevabı kaybolan harcama yeniden denenince ikinci kez kaydedilmez', async ({ browser }) => {
    const { page: own, email, password } = await signUpWithPassword(browser);
    await createGroup(own, ['Bora']);
    const page = await (await browser.newContext({ serviceWorkers: 'block' })).newPage();
    await signIn(page, email, password, true);
    await page.getByRole('button', { name: 'E2E Ev' }).click();
    await page.getByRole('button', { name: 'Harcama ekle' }).click();
    await page.getByLabel('Tutar (TL)').fill('10');
    await page.getByLabel('Açıklama').fill('E2E ortak');
    await page.route(/\/expenses$/, async (r) => { await r.fetch(); await r.abort(); }, { times: 1 });
    await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await ok(page, 'Ortak cihazda kayıt saklanmaz');
    expect(await amounts(page, 'E2E ortak')).toEqual([1000]); // aslında ulaşmış
    await page.getByLabel('Tutar (TL)').fill('12');
    await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await expect(page.getByRole('button', { name: /E2E ortak/ })).toContainText('12,00');
    expect(await amounts(page, 'E2E ortak')).toEqual([1200]); // tek kayıt, son tutar
  });

  for (const action of ['düzenleme', 'silme']) {
    test(`cevabı kaybolan eklemenin ardından ${action}, o arada başkasının düzelttiğini ezmez`, async ({ page, context }) => {
      await demo(page);
      // Sunucu kaydeder, cevap gelmez; cihaz kaydı bekliyor sanır.
      await page.route(/\/expenses$/, async (r) => { await r.fetch(); await context.setOffline(true); await r.abort(); }, { times: 1 });
      await add(page, 'E2E kayıp', '100', true);
      if (action === 'düzenleme') await edit(page, 'E2E kayıp', '120', true);
      else {
        await page.getByRole('button', { name: /E2E kayıp/ }).click();
        await page.getByRole('button', { name: 'Kaydı sil' }).click();
        await ok(page, 'Silinsin mi?');
        await expect(page.getByRole('button', { name: /E2E kayıp/ })).toHaveCount(0);
      }
      const { groupId, list: [e] } = await onServer(page, 'E2E kayıp');
      expect(e.amountCents).toBe(10000);
      expect((await page.request.put(`/api/groups/${groupId}/expenses/${e.id}`, { data: { ...e, date: undefined, amountCents: 15000 } })).status()).toBe(204);
      await reopen(page, () => context.setOffline(false));
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ortakhesap.queue') ?? '[]').filter((q: { error?: string }) => !q.error).length)).toBe(0);
      expect(await amounts(page, 'E2E kayıp')).toEqual([15000]);
      if (action === 'düzenleme') await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toBeVisible(); // kullanıcıya söylenir
    });
  }

  test('internetsiz silme, o arada başkasının düzelttiği kaydı silmez', async ({ page, context }) => {
    await demo(page);
    await add(page, 'E2E silme', '100');
    const { groupId, list: [e] } = await onServer(page, 'E2E silme');
    await context.setOffline(true);
    await page.getByRole('button', { name: /E2E silme/ }).click();
    await page.getByRole('button', { name: 'Kaydı sil' }).click();
    await ok(page, 'Silinsin mi?');
    await ok(page, 'bu cihazda tutuldu');
    await expect(page.getByRole('button', { name: /E2E silme/ })).toHaveCount(0);
    expect((await page.request.put(`/api/groups/${groupId}/expenses/${e.id}`, { data: { ...e, date: undefined, amountCents: 15000 } })).status()).toBe(204);
    await context.setOffline(false);
    await page.goto('/');
    await expect(page.getByRole('button', { name: /E2E silme/ })).toContainText('150,00');
    expect(await amounts(page, 'E2E silme')).toEqual([15000]);
  });

  test('eşitleme ekranı bekleyen kaydı gösterir, bağlantı gelince boşalır', async ({ page, context }) => {
    await demo(page);
    await context.setOffline(true);
    await add(page, 'E2E eşitle', '40', true);
    await page.getByRole('button', { name: /Eşitleme durumunu aç/ }).click();
    await expect(page.getByRole('heading', { name: 'Çevrimdışı' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bekleyenler (1)' })).toBeVisible();
    await expect(page.getByText('E2E eşitle · 40,00')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Şimdi eşitle' })).toBeDisabled();
    await context.setOffline(false);
    await page.goto('/sync');
    await expect(page.getByText('Bekleyen kayıt yok')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bağlı' })).toBeVisible();
    expect(await amounts(page, 'E2E eşitle')).toEqual([4000]);
  });

  test('çakışan düzenlemede iki hâl yan yana görünür, seçilen kalır', async ({ page, context }) => {
    await demo(page);
    await add(page, 'E2E çakışma', '100');
    const { groupId, list: [e] } = await onServer(page, 'E2E çakışma');
    await context.setOffline(true);
    await page.getByRole('button', { name: /E2E çakışma/ }).click();
    await page.getByRole('button', { name: 'Düzenle' }).click();
    await page.getByLabel('Tutar (TL)').last().fill('120');
    await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
    await ok(page, 'bu cihazda tutuldu');
    expect((await page.request.put(`/api/groups/${groupId}/expenses/${e.id}`, { data: { ...e, date: undefined, amountCents: 15000 } })).status()).toBe(204);
    await page.goto('about:blank'); // açık sayfa bağlantıyı önce fark ederse uyarı onda çıkar, geçişte kaybolur
    await context.setOffline(false);
    await page.goto('/sync');
    await ok(page, 'Bekleyen kayıt');
    await expect(page.getByText(/^Çakışma:/)).toBeVisible();
    for (const text of ['Senin yazdığın', 'Gruptaki', /^120,00/, /^150,00/]) await expect(page.getByText(text).first()).toBeVisible();
    await page.getByRole('button', { name: 'Benimki kalsın' }).click();
    await expect.poll(() => amounts(page, 'E2E çakışma')).toEqual([12000]);
    await expect(page.getByRole('heading', { name: 'Gönderilemeyenler' })).toHaveCount(0);
  });
});

test('bütçe ve kişi limiti ayarlanır, aşılınca uyarır; aylık rapor hazırlanır', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('300');
  await page.getByLabel('Açıklama').fill('<b>E2E bütçe</b>');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await expect(page.getByRole('button', { name: /E2E bütçe/ })).toBeVisible();
  await tab(page, 'Gruplar');
  await page.getByRole('button', { name: /Grup ayarları/ }).click();
  await page.getByLabel('Aylık bütçe', { exact: true }).fill('10');
  await page.getByRole('button', { name: 'Aylık bütçe: kaydet' }).click();
  await tab(page, 'Ana Sayfa');
  await expect(page.getByText('Bu ayın bütçesi')).toBeVisible();
  await expect(page.getByText(/ aşıldı$/)).toBeVisible();

  await tab(page, 'İstatistik');
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole('button', { name: /Aylık rapor/ }).click();
  const report = page.frameLocator('#rapor');
  await expect(report.getByText('<b>E2E bütçe</b>')).toHaveCount(1); // kod değil yazı olarak görünür
  await expect(report.getByRole('heading', { name: 'Kişiler' })).toHaveCount(1);
});

test('İngilizce seçilir, yenilenince kalır, Türkçeye dönülür', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Try the demo' }).click();
  await expect(page.getByText('Recent expenses', { exact: true })).toBeVisible();
  await expect(page.getByText('(you)').first()).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // Çevrilmemiş metin kalmasın: ekranda Türkçe harf yalnız kullanıcının yazdığı adlarda olabilir.
  await tab(page, 'Groups');
  await expect(page.getByText('Create a group')).toBeVisible();
  await tab(page, 'Account');
  await page.getByRole('button', { name: 'Türkçe' }).click();
  await expect(page.getByText('Giriş yapılan')).toBeVisible();
});

test('yakalanmayan hata sunucuya adres sorgusu olmadan bildirilir', async ({ page }) => {
  await page.goto('/login?token=gizli');
  await expect(page.getByRole('button', { name: 'Demo olarak dene' })).toBeVisible();
  const sent = page.waitForRequest((r) => r.url().endsWith('/client-errors'));
  await page.evaluate(() => { setTimeout(() => { throw new Error('E2E hata'); }); });
  const request = await sent;
  expect(request.postDataJSON()).toMatchObject({ message: 'E2E hata', page: '/login' });
  expect(request.postData()).not.toContain('gizli');
  expect((await request.response())!.status()).toBe(204);
});

const SCREENS: [string, string][] = [['/', 'Kişi bakiyeleri'], ['/expenses', 'Toplam harcama'], ['/stats', 'Aylık gidişat'], ['/groups', 'Yeni grup kur'], ['/account', 'Giriş yapılan'],
  ['/settle', 'herkesin bakiyesi sıfırlanır'], ['/add', 'Kim ödedi?'], ['/pay', 'Kime?'], ['/activity', 'Grupta kim neyi'], ['/status', 'Kalan hata payı'], ['/sync', 'Bekleyen kayıt yok'], ['/privacy', 'Ne zaman silinir?']];
const show = async (page: Page, [path, text]: [string, string]) => {
  await page.goto(path);
  await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`ekranlarda WCAG A ve AA ihlali yok (${colorScheme === 'light' ? 'açık' : 'karanlık'} tema)`, async ({ page }) => {
    test.setTimeout(240_000); // 13 ekran taranır; WebKit yavaş
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const problems: string[] = [];
    const scan = async (name: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of violations) problems.push(`${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0].html.slice(0, 160)} ${v.nodes[0].failureSummary?.split('\n')[1] ?? ''}`);
    };
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Demo olarak dene' })).toBeVisible();
    await scan('/login');
    await page.getByRole('button', { name: 'Demo olarak dene' }).click();
    await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
    for (const x of SCREENS) {
      await show(page, x);
      await scan(x[0]);
    }
    await page.goto('/add');
    await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await scan('uyarı penceresi');
    expect(problems).toEqual([]);
  });

test('320 px ekranda yana taşma yok, düğmeler en az 44×44', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  const problems: string[] = [];
  for (const x of SCREENS) {
    await show(page, x);
    problems.push(...await page.evaluate((path) => {
      const seen = [...document.querySelectorAll('#root *')].filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width > 0);
      const name = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40);
      // Yana kaydırılan şerit (ay düğmeleri) sayılmaz.
      const inStrip = (e: Element | null): boolean => !!e && (e.scrollWidth > e.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) && !['auto', 'scroll'].includes(getComputedStyle(e).overflowY.replace('hidden', '')) || inStrip(e.parentElement));
      const wide = seen.filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !inStrip(e)).map((e) => `${path} taşıyor: ${name(e)}`);
      const small = seen.filter((e) => e.matches('button,[role=button],[role=tab],[role=checkbox],a[href]')).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => `${path} küçük: ${name(e)}`);
      return [...wide, ...small];
    }, x[0]));
  }
  // Grafik çubukları ekran genişliğini paylaşır; altı dönem 320 px'te 44'ten dar kalır, aynı dönemlere üstteki oklarla da gidilir.
  expect(problems.filter((p) => !/₺ \S+, /.test(p))).toEqual([]);
});

test('istatistik: dönem değişir, kategori seçilir, tutarlar yazıyla da görünür', async ({ page }) => {
  await demo(page);
  await tab(page, 'İstatistik');
  await expect(page.getByText('Zaman içinde')).toBeVisible();
  await page.getByRole('button', { name: /^Market.*%/s }).click();
  await expect(page.getByText(/^Market · %\d+$/)).toBeVisible();
  const title = page.getByRole('heading', { name: /^\S+ 20\d\d$/ });
  const now = await title.innerText();
  await page.getByRole('button', { name: 'Önceki dönem' }).click();
  await expect(title).not.toHaveText(now);
  await page.getByRole('button', { name: 'Sonraki dönem' }).click();
  await expect(title).toHaveText(now);
  await page.getByRole('tab', { name: 'Yıllık' }).click();
  await expect(page.getByRole('heading', { name: /^20\d\d$/ })).toBeVisible();
});

test('harcama geçmişi aya göre süzülür, toplam değişir', async ({ page }) => {
  await demo(page);
  await tab(page, 'Harcamalar');
  await expect(page.getByText('22 kayıt')).toBeVisible();
  await page.getByRole('button', { name: /20\d\d \(\d+\)/ }).nth(1).click();
  await expect(page.getByText('22 kayıt')).toHaveCount(0);
  await expect(page.getByText(/^\d+ kayıt$/)).toBeVisible();
});

test('pay çubuğu sürüklenince toplam korunur, kayıt o paylarla gider', async ({ page }) => {
  await demo(page);
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('300');
  await page.getByLabel('Açıklama').fill('E2E çubuk');
  await page.getByRole('tab', { name: 'Tutarla' }).click();
  // Açılır açılmaz eşit payla dolu ve kaydedilebilir.
  await expect(page.getByLabel('Deniz payı')).toHaveValue('100,00');
  await expect(page.getByText('✓ Tutarlar toplamı tutuyor')).toBeVisible();
  const bar = page.getByRole('slider').first();
  await bar.scrollIntoViewIfNeeded();
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 80, { steps: 5 });
  await page.mouse.up();
  await bar.press('ArrowUp');
  await expect(page.getByText('✓ Tutarlar toplamı tutuyor')).toBeVisible();
  // Sona çekip geri getirmek ötekilerin payını bozmaz.
  const others = () => Promise.all(['Ayşe payı', 'Bora payı'].map((n) => page.getByLabel(n).inputValue()));
  const before = await others();
  const y = box.y + box.height - 80;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, y - 200, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(others).toEqual(before);
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await expect(page.getByRole('button', { name: /E2E çubuk/ })).toBeVisible();
  const { list: [saved] } = await onServer(page, 'E2E çubuk');
  expect(saved.shares[0]).toBeGreaterThan(15000); // eşitte 10000 idi
  expect(saved.shares.reduce((x: number, y: number) => x + y, 0)).toBe(30000);
});

test('internetsiz eklenen harcamanın düzenlemesinden vazgeçince harcama kaybolmaz', async ({ page, context }) => {
  await demo(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('40');
  await page.getByLabel('Açıklama').fill('E2E vazgeç');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await page.getByRole('alertdialog').getByRole('button').last().click();
  await page.getByRole('button', { name: /E2E vazgeç/ }).click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Tutar (TL)').last().fill('90');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await page.getByRole('alertdialog').getByRole('button').last().click();
  await page.goBack().catch(() => {});
  await page.getByRole('button', { name: /Eşitleme durumunu aç/ }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { name: 'Bekleyenler (2)' })).toBeVisible();
  await page.getByRole('button', { name: 'E2E vazgeç: göndermekten vazgeç' }).last().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sil' }).click();
  await expect(page.getByRole('heading', { name: 'Bekleyenler (1)' })).toBeVisible();
  await page.goto('about:blank');
  await context.setOffline(false);
  await page.goto('/');
  await expect.poll(() => amounts(page, 'E2E vazgeç')).toEqual([4000]);
});

test('İngilizcede sunucu hatası ve geçmiş ayrıntısı da İngilizcedir', async ({ page }) => {
  await demo(page);
  await page.evaluate(() => localStorage.setItem('ortakhesap.lang', 'en'));
  await page.goto('/activity');
  await expect(page.getByLabel(/^Method: before Cash, after Card$|^Method: .*Cash.*Card$/)).toBeVisible();
  await page.goto('/groups');
  await page.getByLabel(/invite code/i).first().fill('YOKYOKYOK');
  await page.getByRole('button', { name: /join/i }).last().click();
  await expect(page.getByText(/A demo account cannot join a group|The invite code was not found/)).toBeVisible();
});

test('döviz: kurla ₺ karşılığı hesaplanır, kur sonraki harcamada dolu gelir', async ({ page }) => {
  await demo(page);
  await page.goto('/add');
  await page.getByLabel('Açıklama', { exact: true }).fill('E2E otel');
  await page.getByRole('button', { name: '$ USD' }).click();
  await page.getByLabel('Tutar (USD)').fill('20');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await ok(page, 'Geçerli bir kur girin');
  await page.getByLabel('Kur: 1 USD kaç ₺?').fill('41,25');
  await expect(page.getByText(/₺ karşılığı 825,00\s₺/)).toBeVisible();
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await expect.poll(() => amounts(page, 'E2E otel')).toEqual([82500]);
  await page.goto('/add');
  await page.getByRole('button', { name: '$ USD' }).click();
  await expect(page.getByLabel('Kur: 1 USD kaç ₺?')).toHaveValue('41,25');
  // Düzenleme formu dövizle açılır, ₺'ye dönünce döviz satırı kalkar.
  await page.goto('/expenses');
  await page.getByRole('button', { name: /E2E otel/ }).click();
  await expect(page.getByText(/20,00\s\$ × 41,25/).filter({ visible: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await expect(page.getByLabel('Tutar (USD)')).toHaveValue('20,00');
  await page.getByRole('button', { name: '₺ TL' }).last().click();
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
  await expect.poll(() => amounts(page, 'E2E otel')).toEqual([2000]);
});

test('dil seçilmediyse tarayıcının dilinde açılır', async ({ browser }) => {
  for (const [locale, text] of [['en-US', 'Try the demo'], ['de-DE', 'Try the demo'], ['tr-TR', 'Demo olarak dene']]) {
    const page = await (await browser.newContext({ locale })).newPage();
    await page.goto('/login');
    await expect(page.getByRole('button', { name: text })).toBeVisible();
  }
});

test('şifre değişirken yolda olan istek kullanıcıyı çıkışa atmaz', async ({ browser }) => {
  const { page, password } = await signUpWithPassword(browser, { serviceWorkers: 'block' }); // WebKit'te araya girilebilsin
  let refuse = () => {}, answer = () => {};
  const [refused, answered] = [new Promise<void>((r) => { refuse = r; }), new Promise<void>((r) => { answer = r; })];
  let asked = 0;
  await page.route(/\/api\/me$/, async (r) => {
    if (++asked > 1) return r.fallback();
    await refused; // sunucu eski oturumu kapattıktan sonra cevap verir
    return r.fulfill({ status: 401 });
  });
  await page.route(/\/me\/password$/, async (r) => {
    const response = await r.fetch();
    refuse();
    await answered;
    return r.fulfill({ response });
  });
  await tab(page, 'Hesabım');
  await expect.poll(() => asked).toBe(1);
  await page.getByRole('button', { name: 'Şifreyi değiştir' }).click();
  await page.getByLabel('Mevcut şifre').fill(password);
  await page.getByLabel('Yeni şifre').fill(crypto.randomUUID());
  const late = page.waitForResponse((r) => r.url().endsWith('/api/me') && r.status() === 401);
  await page.getByRole('button', { name: 'Yeni şifreyi kaydet' }).click();
  await late;
  answer();
  await expect(page.getByText('Şifre değişti, diğer cihazlardan çıkıldı')).toBeVisible();
  await expect.poll(() => asked).toBeGreaterThan(1); // geri çevrilen istek yeni oturumla yinelenir
  await expect(page).toHaveURL(/\/account$/);
});

test('depo doluysa internetsiz kayıt başka grubun kopyasının yerine yazılır, yine sığmazsa söylenir', async ({ page, context }) => {
  await demo(page);
  // Depoyu son harfine kadar doldurur.
  const fill = (key: string) => page.evaluate((k) => {
    let text = localStorage.getItem(k) ?? '';
    for (let size = 1 << 22; size >= 1; size >>= 1) for (;;) {
      try { localStorage.setItem(k, text + 'x'.repeat(size)); text += 'x'.repeat(size); } catch { break; }
    }
  }, key);
  await context.setOffline(true);
  await fill('ortakhesap.cache.baska-grup');
  await add(page, 'E2E dolu', '70', true);
  expect(await page.evaluate(() => localStorage.getItem('ortakhesap.cache.baska-grup'))).toBeNull();
  await fill('baska-uygulama');
  await page.getByRole('button', { name: 'Harcama ekle' }).click();
  await page.getByLabel('Tutar (TL)').fill('80');
  await page.getByLabel('Açıklama').fill('E2E sığmaz');
  await page.getByRole('button', { name: 'Harcamayı kaydet' }).click();
  await ok(page, 'Cihazın hafızası dolu');
  await expect(page.getByLabel('Açıklama')).toHaveValue('E2E sığmaz');
  // Dolu depoda bile bekleyen kayıt bir kez gider ve kuyruktan çıkar.
  await reopen(page, () => context.setOffline(false));
  await expect.poll(() => amounts(page, 'E2E dolu')).toEqual([7000]);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ortakhesap.queue'))).toBe('[]');
});
