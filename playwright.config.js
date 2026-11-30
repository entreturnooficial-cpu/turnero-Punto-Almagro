/* global process */
import { defineConfig, devices } from '@playwright/test';

/*
 * Tests end-to-end del Turnero (npm run test:e2e).
 * Levanta su propia API (server/scripts/e2e-server.js: MongoDB en memoria con el seed, pagos
 * simulados, sin mails reales ni R2) y un Vite aparte que le apunta. Usa puertos propios para no
 * chocar con el servidor de desarrollo (4000 y 5173).
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5180);
const WEB_URL = `http://localhost:${WEB_PORT}`;
const API_URL = `http://localhost:${API_PORT}`;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: WEB_URL,
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /mobile\.spec\.js/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } },
    },
    {
      name: 'mobile',
      testMatch: /mobile\.spec\.js/,
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: [
    {
      command: 'node server/scripts/e2e-server.js',
      url: `${API_URL}/__e2e/health`,
      env: { E2E_API_PORT: String(API_PORT), E2E_CLIENT_URL: WEB_URL },
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: `npm run dev -w client -- --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      env: { VITE_API_PROXY: API_URL },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
