/* global document, window -- el código de page.evaluate corre en el navegador */
import { test, expect, USERS, loginByApi, loginByForm } from './support/fixtures.js';
import { adminBook, H } from './support/data.js';
import { dialog, openTenantAgenda } from './support/pages.js';

/**
 * Sin scroll horizontal: ni el documento ni #app (el contenedor que se desplaza en la app logueada)
 * son más anchos que la ventana. Ojo: en un celular (isMobile), si algo se desborda Chrome agranda
 * el viewport de layout y window.innerWidth crece hasta el ancho del contenido (la página se ve
 * alejada), así que scrollWidth <= innerWidth solo no alcanza: también se compara con clientWidth,
 * que queda en el ancho del dispositivo.
 */
async function expectNoHorizontalScroll(page) {
  const m = await page.evaluate(() => {
    const app = document.getElementById('app');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: Math.min(window.innerWidth, document.documentElement.clientWidth),
      appScroll: app?.scrollWidth ?? 0,
      appClient: app?.clientWidth ?? 0,
    };
  });
  expect(
    m.scrollWidth,
    `documento: scrollWidth ${m.scrollWidth} > innerWidth ${m.innerWidth}`,
  ).toBeLessThanOrEqual(m.innerWidth);
  expect(m.appScroll, `#app: scrollWidth ${m.appScroll} > clientWidth ${m.appClient}`).toBeLessThanOrEqual(
    m.appClient,
  );
}

/**
 * La página se desplaza solo dentro de #app. Si el documento también tiene de dónde desplazarse, aparece una
 * segunda barra y se puede arrastrar toda la app hasta dejar un hueco en blanco.
 */
async function expectNoOuterScroll(page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
  );
  expect(extra, `${page.url()}: el documento sobra ${extra} px por fuera de #app`).toBeLessThanOrEqual(1);
}

test.use({ reducedMotion: 'reduce' }); // la hoja aparece sin la animación de entrada

test('celular: ingresar, agenda sin scroll horizontal y la reserva se abre como hoja', async ({
  page,
  freeDay,
}) => {
  await page.goto('/ingresar');
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await loginByForm(page, USERS.laura);
  await expect(page.getByRole('heading', { name: 'Reservá tu box' })).toBeVisible();

  await openTenantAgenda(page, freeDay);
  await expectNoHorizontalScroll(page);
  // En el celular la navegación es la barra de pestañas de abajo.
  const tabs = page.getByRole('navigation', { name: 'Secciones' });
  await expect(tabs).toHaveCount(1);
  await expect(tabs.getByRole('link', { name: 'Mis reservas' })).toBeVisible();

  await page.getByRole('button', { name: /^Reservar Box 2 de 08:00 a 12:00/ }).tap();
  const sheet = dialog(page, 'Reservar turno');
  await expect(sheet).toBeVisible();

  // Hoja: ocupa todo el ancho y queda pegada abajo de la pantalla.
  const viewport = page.viewportSize();
  await expect
    .poll(async () => {
      const box = await sheet.boundingBox();
      return box && [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)];
    })
    .toEqual([0, viewport.width, viewport.height]);
  await expectNoHorizontalScroll(page);

  // Se cierra con la X.
  await sheet.getByRole('button', { name: 'Cerrar' }).tap();
  await expect(sheet).toBeHidden();
});

test('celular: las pantallas de la administradora no tienen scroll horizontal', async ({ page }) => {
  await loginByApi(page, USERS.yanina);
  for (const [path, title] of [
    ['/admin/agenda', 'Agenda de boxes'],
    ['/admin/agenda?vista=semana', 'Agenda de boxes'],
    ['/admin/agenda?vista=mes', 'Agenda de boxes'],
    ['/admin/pagos', 'Pagos'],
    ['/admin/resumen', null],
    ['/admin/ajustes', null],
  ]) {
    await page.goto(path);
    const h1 = page.getByRole('heading', { level: 1 });
    await (title ? expect(h1).toHaveText(title) : expect(h1).toBeVisible());
    await expect(page.getByRole('status', { name: /^Cargando/ })).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  }
});

test('celular: la semana y el mes de Reservar entran sin correrlos de costado', async ({ page, freeDay }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await loginByApi(page, USERS.laura);
  await page.goto(`/agenda?vista=semana&dia=${freeDay}`);
  await expect(page.getByRole('button', { name: /^Ver / })).toHaveCount(7);
  await expectNoHorizontalScroll(page);
  // Tampoco adentro de la grilla: cada día es un renglón.
  const grid = page.locator('.wk-scroll');
  expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Mes' }).tap();
  await expect(page.getByRole('button', { name: 'Mes siguiente' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);
});

test('celular: en Facturación se ve cómo está cada factura y su botón sin correr la tabla', async ({
  page,
}) => {
  // Una de cada estado, como las manda el servidor (acá no hay turnos del mes pasado para facturar).
  const invoice = (status, more = {}) => ({
    id: status,
    status,
    period: '2026-11',
    pointOfSale: 4,
    number: 12,
    notes: [],
    reservations: ['r'],
    ...more,
  });
  const row = (id, name, more = {}) => ({
    tenant: {
      id,
      name,
      cuit: '27123456780',
      ivaCondition: 'monotributo',
      address: 'Calle de Prueba 100, CABA',
    },
    amount: 1120000,
    hours: 32,
    reservations: ['r1'],
    items: [],
    missing: null,
    invoice: null,
    billed: [],
    ...more,
  });
  const reason = 'La CUIT del receptor no figura activa en el padrón de ARCA.';
  const rows = [
    row('1', 'Maximiliano Fernández Etcheverry'),
    row('2', 'Diego Sosa', { missing: 'CUIT y domicilio fiscal' }),
    row('3', 'Sofía Medina', {
      invoice: invoice('rechazada', { notes: [{ codigo: 10015, mensaje: reason }] }),
    }),
    row('4', 'Nicolás Herrera', { reservations: [], invoice: invoice('incierta') }),
    row('5', 'Carla Benítez', { reservations: [], invoice: invoice('emitida', { cae: '86471000000117' }) }),
    row('6', 'Valeria Paz', {
      amount: 400000,
      allAmount: 1120000,
      billed: [invoice('emitida', { id: 'otra', from: '2026-11-01', to: '2026-11-15' })],
    }),
  ];
  await page.route(/\/api\/invoices\?/, (route) => route.fulfill({ json: { mode: 'prueba', rows } }));
  await page.setViewportSize({ width: 360, height: 740 });
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/facturacion');
  const table = page.locator('.invoice-table');
  await expect(table.getByRole('button', { name: 'Facturar' })).toHaveCount(5);
  await expectNoHorizontalScroll(page);
  expect(
    await page.locator('.table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(0);
  // Todo lo que hay que ver o tocar entra a lo ancho: los estados, los montos y los botones.
  for (const el of await table.locator('.badge, .btn, .link-btn, .invoice-amount').all()) {
    const box = await el.boundingBox();
    expect(box.x, await el.innerText()).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, await el.innerText()).toBeLessThanOrEqual(360);
  }
});

test('celular: Profesionales no tiene scroll horizontal', async ({ page }) => {
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/profesionales');
  await expect(page.getByRole('table')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('celular: el nombre de cada consultorio se lee entero en la agenda', async ({ page, freeDay }) => {
  const names = { 'Box 1': 'Consultorio 1', 'Box 2': 'Gabinete', 'Box 3': 'Consultorio 3' };
  // Solo en esta página: en la base los boxes siguen con su nombre, que usan las otras pruebas.
  await page.route('**/api/agenda**', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/Box [123]/g, (name) => names[name]);
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await loginByApi(page, USERS.laura);
  await page.goto(`/agenda?dia=${freeDay}`);
  for (const name of Object.values(names)) {
    const label = page.getByRole('button', { name: `Qué tiene ${name}` }).getByText(name);
    await expect(label).toBeVisible();
    expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth), `«${name}» cortado`).toBe(false);
  }
});

test('celular: alquilar una máquina por horas entra en la pantalla', async ({ page, adminApi, freeDay }) => {
  await adminBook(adminApi, { email: USERS.laura, box: 'Box 3', date: freeDay, start: H(8), end: H(12) });
  await page.setViewportSize({ width: 360, height: 740 });
  await loginByApi(page, USERS.laura);
  await page.goto('/maquinas');
  await page.getByRole('button', { name: 'Alquilar Radiofrecuencia' }).tap();
  const sheet = dialog(page, 'Alquilar Radiofrecuencia');
  const [, month, day] = freeDay.split('-').map(Number);
  const select = sheet.getByLabel('¿En qué turno la vas a usar?');
  const option = select.locator('option', { hasText: ` ${day}/${month} · Box 3` });
  await select.selectOption(await option.getAttribute('value'));
  await sheet.getByRole('button', { name: /^9 a 10 h/ }).tap();
  await expect(sheet.getByRole('button', { name: 'Pagar $3.000 con Mercado Pago' })).toBeEnabled();
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);
});

test('celular: ninguna pantalla se desplaza por fuera del marco', async ({ page, openAs }) => {
  await loginByApi(page, USERS.laura);
  await page.goto('/mis-reservas');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expectNoOuterScroll(page);

  const yanina = await openAs(USERS.yanina);
  await yanina.goto('/admin/ajustes');
  await expect(yanina.getByRole('heading', { name: 'Fotos de los boxes' })).toBeVisible();
  await expectNoOuterScroll(yanina);
  await yanina.goto('/admin/profesionales');
  await expect(yanina.getByRole('table')).toBeVisible();
  await expectNoOuterScroll(yanina);
});
