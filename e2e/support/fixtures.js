/* global process */
import { test as base, expect, request as playwrightRequest } from '@playwright/test';

export { expect };

export const API_URL = `http://localhost:${process.env.E2E_API_PORT ?? 4100}`;
/** Contraseña de todos los usuarios del seed (server/src/seed/seed.js). */
export const PASSWORD = 'demo1234';
export const USERS = {
  yanina: 'yanina@demo.com', // administradora
  laura: 'laura@demo.com', // inquilina aprobada
  martin: 'martin@demo.com', // inquilino aprobado
  carolina: 'carolina@demo.com', // pendiente
};

/**
 * Junta los errores de consola (console.error) y las excepciones no atrapadas (pageerror) de una
 * página. Al final del test, fixture `consoleErrors` falla si quedó alguno que no esté permitido.
 */
function watch(page, bucket, label) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') bucket.push({ label, text: msg.text(), where: msg.location()?.url ?? '' });
  });
  page.on('pageerror', (err) => bucket.push({ label, text: `pageerror: ${err.message}`, where: '' }));
}

export const test = base.extend({
  /**
   * Errores de consola que un test puede tolerar, cada uno con su motivo:
   *   test.use({ allowedConsoleErrors: [{ pattern: /…/, reason: '…' }] })
   */
  allowedConsoleErrors: [[], { option: true }],

  consoleErrors: [
    async ({ allowedConsoleErrors }, use) => {
      const bucket = [];
      await use(bucket);
      const unexpected = bucket.filter((e) => !allowedConsoleErrors.some((a) => a.pattern.test(e.text)));
      expect(
        unexpected.map((e) => `[${e.label}] ${e.text}${e.where ? ` (${e.where})` : ''}`),
        'No tiene que haber errores en la consola del navegador',
      ).toEqual([]);
    },
    { auto: true },
  ],

  page: async ({ page, consoleErrors }, use) => {
    watch(page, consoleErrors, 'page');
    await use(page);
  },

  /**
   * Abre otra sesión (otro contexto del navegador, con sus propias cookies) ya logueada.
   *   const yanina = await openAs(USERS.yanina);
   * Sus errores de consola también cuentan.
   */
  openAs: async ({ browser, consoleErrors }, use, testInfo) => {
    const contexts = [];
    const { baseURL, locale, timezoneId, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
      testInfo.project.use;
    await use(async (email, label = email.split('@')[0]) => {
      const context = await browser.newContext({
        baseURL,
        locale,
        timezoneId,
        viewport,
        userAgent,
        deviceScaleFactor,
        isMobile,
        hasTouch,
      });
      contexts.push(context);
      const page = await context.newPage();
      watch(page, consoleErrors, label);
      if (email) await loginByApi(page, email);
      return page;
    });
    await Promise.all(contexts.map((c) => c.close()));
  },

  /** Cliente HTTP de la API logueado como la administradora (para preparar datos). */
  // eslint-disable-next-line no-empty-pattern
  adminApi: async ({}, use) => {
    const ctx = await apiSession(USERS.yanina);
    await use(ctx);
    await ctx.dispose();
  },

  /**
   * Un día futuro sin reservas ni bloqueos, distinto para cada test (lo reparte la API de e2e).
   * Así los tests no dependen de la fecha real ni se pisan entre sí.
   */
  // eslint-disable-next-line no-empty-pattern
  freeDay: async ({}, use) => {
    await use(await allocate('/__e2e/day'));
  },

  /** El lunes de una semana futura entera sin usar (para la vista semanal). */
  // eslint-disable-next-line no-empty-pattern
  freeWeek: async ({}, use) => {
    await use(await allocate('/__e2e/day?week=1'));
  },
});

async function allocate(path) {
  const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
  const res = await ctx.get(path);
  expect(res.ok()).toBeTruthy();
  const { date } = await res.json();
  await ctx.dispose();
  return date;
}

/** Ingresa por la API desde el contexto de la página: la cookie de sesión queda en el navegador. */
export async function loginByApi(page, email) {
  const res = await page.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(res.ok(), `login de ${email}: ${res.status()}`).toBeTruthy();
}

/** Ingresa con el formulario, como una persona. */
export async function loginByForm(page, email, password = PASSWORD) {
  await page.goto('/ingresar');
  await page.getByLabel('Mail').fill(email);
  await page.getByLabel('Contraseña', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page).not.toHaveURL(/\/ingresar/);
}

export async function apiSession(email) {
  const ctx = await playwrightRequest.newContext({ baseURL: API_URL });
  const res = await ctx.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(res.ok(), `login API de ${email}: ${res.status()}`).toBeTruthy();
  return ctx;
}
