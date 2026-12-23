import { defineConfig, devices } from '@playwright/test';

// Çalışan bir siteye karşı koşar (CI'da yayına giden Docker imajı): BASE_URL=http://localhost:8080 npm run e2e
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Testler birbirinden bağımsız: her biri kendi hesabını açar.
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  expect: { timeout: 15_000 },
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:8080', locale: 'tr-TR', timezoneId: 'Europe/Istanbul', trace: 'retain-on-failure' },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    // Safari'nin motoru (WebKit). http'de Secure çerezi kabul etmez; bu yüzden CI'da kendinden imzalı sertifikayla https açan ayrı sunucuya bakar.
    { name: 'iphone', use: { ...devices['iPhone 15'], ignoreHTTPSErrors: true, baseURL: process.env.IPHONE_URL ?? process.env.BASE_URL ?? 'http://localhost:8080' } },
  ],
});
