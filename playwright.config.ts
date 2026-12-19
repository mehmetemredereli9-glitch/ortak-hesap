import { defineConfig, devices } from '@playwright/test';

// Çalışan bir siteye karşı koşar (CI'da yayına giden Docker imajı): BASE_URL=http://localhost:8080 npm run e2e
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { ...devices['Pixel 7'], baseURL: process.env.BASE_URL ?? 'http://localhost:8080', locale: 'tr-TR', timezoneId: 'Europe/Istanbul' },
});
