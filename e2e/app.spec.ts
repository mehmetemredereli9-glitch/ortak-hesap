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

test('gizlilik sayfası giriş yapmadan okunur', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Gizlilik' }).click();
  await expect(page.getByText('Hangi bilgiler saklanır?')).toBeVisible();
});

test('giriş yapmayan kişi grup ekranını göremez', async ({ page }) => {
  await page.goto('/groups');
  await expect(page).toHaveURL(/\/login$/);
});
