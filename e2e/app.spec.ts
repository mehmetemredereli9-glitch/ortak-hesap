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

test('gizlilik sayfası giriş yapmadan okunur', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Gizlilik' }).click();
  await expect(page.getByText('Hangi bilgiler saklanır?')).toBeVisible();
});

test('giriş yapmayan kişi grup ekranını göremez', async ({ page }) => {
  await page.goto('/groups');
  await expect(page).toHaveURL(/\/login$/);
});
