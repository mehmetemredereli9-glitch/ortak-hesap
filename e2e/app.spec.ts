import { expect, test } from '@playwright/test';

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
  await expect(page.getByText(/Tutar: 12,50\s₺ → 20,00\s₺/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('oturumu geçersiz kalan kişi boş grup değil giriş ekranını görür', async ({ page, context }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await expect(page.getByRole('button', { name: 'Harcama ekle' })).toBeVisible();
  await context.clearCookies();
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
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

test('internetsiz eklenip düzenlenen harcama bağlantı gelince son hâliyle kaydedilir', async ({ page, context }) => {
  page.on('dialog', (d) => d.accept());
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
  const row = page.getByRole('button', { name: /E2E internetsiz/ });
  await expect(row).toContainText('100,00');
  await row.click();
  await page.getByRole('button', { name: 'Düzenle' }).click();
  await page.getByLabel('Tutar (TL)').last().fill('150');
  await page.getByRole('button', { name: 'Değişiklikleri kaydet' }).click();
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

test('donan bağlantı kaydı bekletmez: harcama cihazda tutulur', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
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

test('borcun bir kısmı ödenir, kalan borç doğru görünür', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Demo olarak dene' }).click();
  await page.getByRole('button', { name: 'Ödendi' }).first().click();
  await expect(page.getByLabel('Ödenen tutar (TL)')).toHaveValue(/\d/);
  await page.getByLabel('Ödenen tutar (TL)').fill('10');
  await expect(page.getByText(/kadarı kalır/)).toBeVisible();
  await page.getByRole('button', { name: 'Ödemeyi kaydet' }).click();
  await expect(page.getByRole('button', { name: /ödeme.*10,00/s })).toBeVisible();
});

test('davet bağlantısıyla gelen, adı ekliyse o kişi olarak katılır; kuran onu çıkarabilir', async ({ browser }) => {
  const signUp = async (path: string, name: string) => {
    const page = await (await browser.newContext()).newPage();
    page.on('dialog', (d) => d.accept());
    await page.goto(path);
    await page.getByRole('button', { name: 'Hesabım yok, kayıt ol' }).click();
    await page.getByLabel('Adınız').fill(name);
    await page.getByLabel('E-posta').fill(`e2e-${crypto.randomUUID()}@ornek.com`);
    await page.getByLabel('Şifre', { exact: true }).fill(crypto.randomUUID());
    await page.getByRole('button', { name: 'Kayıt ol', exact: true }).click();
    await expect(page.getByText('Davet koduyla katıl')).toBeVisible();
    return page;
  };
  const ali = await signUp('/login', 'Ali');
  await ali.getByLabel('Yeni grubun adı').fill('E2E Ev');
  await ali.getByRole('button', { name: 'Oluştur' }).click();
  await ali.getByLabel('Eklenecek kişinin adı').fill('Ayşe');
  await ali.getByRole('button', { name: 'Ekle', exact: true }).click();
  await expect(ali.getByRole('button', { name: /Ayşe/ })).toBeVisible();
  await ali.getByRole('button', { name: 'Arkadaş davet et' }).click();
  await expect(ali.getByRole('button', { name: 'Daveti paylaş' })).toBeVisible();
  const code = await ali.getByText(/^[A-Z2-9]{10}$/).innerText();

  const ayse = await signUp('/groups?code=' + code, 'Ayşe Y.');
  await expect(ayse.getByLabel('Davet kodu')).toHaveValue(code);
  await ayse.getByRole('button', { name: 'Katıl', exact: true }).click();
  await ayse.getByRole('button', { name: 'Ayşe', exact: true }).click();
  await expect(ayse.getByText('Ayşe (sen)')).toBeVisible();
  await expect(ayse.getByText('2 kişi')).toBeVisible();

  await ali.reload();
  await ali.getByRole('button', { name: /Ayşe/ }).click();
  await ali.getByRole('button', { name: 'Gruptan çıkar' }).click();
  await expect(ali.getByText('Ayşe (ayrıldı)').filter({ visible: true }).first()).toBeVisible();
  await ayse.goto('/');
  await expect(ayse).toHaveURL(/\/groups$/);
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
