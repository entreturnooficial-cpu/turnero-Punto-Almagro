/* global document, window -- el código de page.evaluate corre en el navegador */
import { test, expect, USERS, loginByApi, loginByForm } from './support/fixtures.js';
import { H, TINY_PNG, adminBook } from './support/data.js';
import { dialog, openRentMachine, openTenantAgenda, renameBoxes, showInvoices } from './support/pages.js';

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

/** El texto entra en su lugar: ni cortado ni encima de lo que tiene al lado. */
async function expectWholeText(locator, name) {
  await expect(locator).toBeVisible();
  const extra = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect().right - el.getBoundingClientRect().right;
  });
  expect(extra, `«${name}» se sale ${extra} px`).toBeLessThanOrEqual(1);
}

/** Ninguna palabra quedó partida en dos renglones (los nombres de la portada se achican para que no pase). */
async function expectWholeWords(locator, name) {
  const cut = await locator.evaluate((el) => {
    const text = el.firstChild;
    return [...text.data.matchAll(/\S+/g)]
      .filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text, index);
        range.setEnd(text, index + word.length);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      })
      .map(([word]) => word);
  });
  expect(cut, `«${name}»: palabras partidas`).toEqual([]);
}

test.use({ reducedMotion: 'reduce' }); // la hoja aparece sin la animación de entrada

test('celular: con fotos del lugar, al ingresar se ven y el formulario entra sin bajar', async ({ page }) => {
  const covers = [
    { id: 'aaaaaaaa', title: 'Recepción' },
    { id: 'bbbbbbbb', title: 'Una sala de espera con un nombre largo' },
    { id: 'cccccccc', title: '' },
  ];
  const branding = { url: '', color: '', logo: null, covers };
  await page.route('**/api/public/branding', (route) => route.fulfill({ json: branding }));
  await page.route('**/api/public/covers/*', (route) =>
    route.fulfill({ contentType: 'image/png', body: TINY_PNG }),
  );
  await page.goto('/ingresar');
  await expect(page.getByText('Recepción')).toBeVisible();
  await page.getByRole('button', { name: /^Foto 2/ }).tap();
  await expect(page.getByText(covers[1].title)).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);
  const button = await page.getByRole('button', { name: 'Ingresar' }).boundingBox();
  expect(button.y + button.height).toBeLessThanOrEqual(page.viewportSize().height);
});

test('celular: ingresar, agenda sin scroll horizontal y la reserva se abre como hoja', async ({
  page,
  freeDay,
}) => {
  await page.goto('/ingresar');
  await expect(page.getByRole('heading', { name: 'Ingresar' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await loginByForm(page, USERS.laura);
  await expect(page.getByRole('heading', { name: /^¿Dónde vas a atender/ })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);

  await openTenantAgenda(page, freeDay, 'Box 2');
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
    ['/admin/agenda', /^¿Cuál querés ver/],
    ['/admin/agenda/todos', 'Agenda de consultorios'],
    ['/admin/agenda?vista=semana', 'Agenda de consultorios'],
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

test('celular: la semana y el mes entran a lo ancho, en Reservar y en la Agenda de Yanina', async ({
  page,
  openAs,
}) => {
  await loginByApi(page, USERS.laura);
  const yanina = await openAs(USERS.yanina);
  for (const [who, path] of [
    [page, '/agenda'],
    [yanina, '/admin/agenda'],
  ]) {
    await who.setViewportSize({ width: 360, height: 740 });
    for (const [view, day] of [
      ['semana', /^Ver /],
      ['mes', /: \d+ libres?/],
    ]) {
      await who.goto(`${path}?vista=${view}`);
      // La de Yanina, además de un box solo, con todos juntos.
      const agendas = path === '/agenda' ? ['Box 1: ver turnos'] : ['Todos', 'Box 1'];
      for (const name of agendas) {
        await who.getByRole('link', { name, exact: true }).tap();
        await expect(who.getByRole('button', { name: day }).last()).toBeVisible();
        await expectNoHorizontalScroll(who);
        const extra = await who.locator('.cal').evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(extra, `${who.url()} por ${view} sobra ${extra} px`).toBe(0);
      }
    }
  }
});

test('celular: Profesionales no tiene scroll horizontal', async ({ page }) => {
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/profesionales');
  await expect(page.getByRole('table')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('celular: en Facturación se ven el monto, el estado y los botones sin correr la tabla', async ({
  page,
}) => {
  const rows = await showInvoices(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/facturacion');
  const table = page.locator('.table-wrap');
  await expect(table.getByRole('button', { name: 'Facturar' })).toHaveCount(5);
  await expect(table.locator('.badge')).toHaveCount(rows.length);
  await expectNoHorizontalScroll(page);
  expect(await table.evaluate((el) => el.scrollWidth - el.clientWidth), 'la tabla se corre').toBe(0);
  const { x: left, width } = await table.boundingBox();
  for (const el of await table.locator('.badge, button, .invoice-amount').all()) {
    const box = await el.boundingBox();
    const name = await el.innerText();
    expect(box.x, `«${name}» empieza afuera`).toBeGreaterThanOrEqual(left);
    expect(box.x + box.width, `«${name}» termina afuera`).toBeLessThanOrEqual(left + width);
  }
});

test('celular: alquilar una máquina por horas entra en la pantalla y se toca bien', async ({
  page,
  adminApi,
  freeDay,
}) => {
  await adminBook(adminApi, { email: USERS.laura, box: 'Box 3', date: freeDay, start: H(8), end: H(12) });
  await page.setViewportSize({ width: 320, height: 640 });
  await loginByApi(page, USERS.laura);
  const sheet = await openRentMachine(page, 'Radiofrecuencia', { box: 'Box 3', date: freeDay });
  await sheet.getByRole('button', { name: /^8 a 9 h/ }).tap();
  await sheet.getByRole('button', { name: /^11 a 12 h/ }).tap();
  await expect(sheet.getByRole('button', { name: 'Pagar $12.000 con Mercado Pago' })).toBeEnabled();
  expect((await sheet.boundingBox()).width).toBe(320);
  for (const hour of await sheet.locator('.hour').all())
    expect((await hour.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);
});

test('el nombre de cada consultorio se lee entero en la portada y en la agenda, en celular y en tablet', async ({
  page,
  openAs,
  freeDay,
}) => {
  const names = {
    'Box 1': 'Consultorio 1',
    'Box 2': 'Consultorio de kinesiología',
    'Box 3': 'Consultorio 3',
  };
  const yanina = await openAs(USERS.yanina);
  await renameBoxes(page, names);
  await renameBoxes(yanina, names);
  await loginByApi(page, USERS.laura);
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto('/agenda');
    for (const name of Object.values(names)) {
      const door = page
        .getByRole('article')
        .filter({ has: page.getByRole('link', { name: `${name}: ver` }) });
      await expectWholeText(door.getByRole('heading', { name }), name);
      await expectWholeWords(door.getByRole('heading', { name }), name);
    }
    await expectNoHorizontalScroll(page);
    await yanina.setViewportSize({ width, height: 740 });
    await yanina.goto(`/admin/agenda?dia=${freeDay}`);
    for (const name of Object.values(names)) {
      await expectWholeText(yanina.getByRole('button', { name: `Qué tiene ${name}` }).getByText(name), name);
    }
  }
});

test('celular: con dos consultorios, las puertas van lado a lado y los nombres se leen enteros', async ({
  page,
}) => {
  const names = { 'Box 1': 'Consultorio de kinesiología', 'Box 2': 'Otorrinolaringología' };
  await page.route(/\/api\/(agenda|boxes)(\?|$)/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.boxes = json.boxes.slice(0, 2).map((b) => ({ ...b, name: names[b.name] ?? b.name }));
    await route.fulfill({ response, json });
  });
  await loginByApi(page, USERS.laura);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/agenda');
  await expect(page.locator('.doors')).toHaveAttribute('data-count', '2');
  for (const name of Object.values(names)) {
    const title = page.getByRole('heading', { level: 2, name }).first();
    await expectWholeText(title, name);
    await expectWholeWords(title, name);
  }
  await expectNoHorizontalScroll(page);
  await expectNoOuterScroll(page);
});

test('celular: en «Ingresos por consultorio» un nombre largo no pisa la barra de al lado', async ({
  page,
}) => {
  await renameBoxes(page, { 'Box 1': 'Otorrinolaringología' });
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/resumen');
  const row = page.locator('.bar-row').first();
  await expectWholeText(row.getByText('Otorrinolaringología'), 'Otorrinolaringología');
});

test('celular: ninguna pantalla se desplaza por fuera del marco', async ({ page, openAs, freeDay }) => {
  await loginByApi(page, USERS.laura);
  await page.goto('/mis-reservas');
  await expect(page.getByRole('article').first()).toBeVisible();
  await expectNoOuterScroll(page);
  await openTenantAgenda(page, freeDay);
  await expectNoOuterScroll(page);

  const yanina = await openAs(USERS.yanina);
  await yanina.goto('/admin/ajustes');
  await expect(yanina.getByRole('heading', { name: 'Consultorios', exact: true })).toBeVisible();
  await expectNoOuterScroll(yanina);
  await yanina.goto('/admin/profesionales');
  await expect(yanina.getByRole('table')).toBeVisible();
  await expectNoOuterScroll(yanina);
});
