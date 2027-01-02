/* global document, requestAnimationFrame */
import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { emptyPastSlot, range } from './support/data.js';
import { dialog, openAdminAgenda, toasts } from './support/pages.js';

/* Un toque que no le pega a lo que se ve: el que es para sacar un aviso, y el segundo de dos seguidos. */

test('tocar un aviso lo saca: no le pega a lo que está detrás, tampoco con una ventana abierta', async ({
  page,
  adminApi,
}, { repeatEachIndex }) => {
  const box = 'Box 3';
  const { date, start, end } = await emptyPastSlot(adminApi, { box, weeksAgo: 30 + repeatEachIndex });
  const when = range(start, end);
  await loginByApi(page, USERS.yanina);
  await openAdminAgenda(page, date);
  await page.getByRole('button', { name: `Cargar turno en ${box} de ${when}` }).tap();
  const form = dialog(page, 'Cargar un turno que ya pasó');
  await form
    .getByRole('combobox', { name: /^Profesional/ })
    .selectOption({ label: 'Martín Ruiz · Nutricionista' });
  await form.getByText('Todo · $40.000').tap();
  await form.getByRole('button', { name: 'Cargarlo' }).tap();

  // El aviso dice qué mes elegir en Facturación: dura, y con otra ventana abierta queda arriba, sobre el fondo.
  const notice = toasts(page).getByText('Turno cargado para Martín Ruiz.');
  await expect(notice).toBeVisible();
  await page.getByRole('button', { name: `${box} de ${when}: reserva de Martín Ruiz` }).tap();
  const detail = dialog(page, 'Reserva de Martín Ruiz');
  await expect(detail.getByRole('button', { name: 'Sacar este turno' })).toBeVisible();
  await page.waitForTimeout(600); // recién abierta, tocar el fondo tampoco la cierra
  await notice.tap();
  await expect(notice).toHaveCount(0);
  await expect(detail).toBeVisible();
});

test('con dos toques en la cruz, el segundo no le pega a lo que está detrás', async ({ page }) => {
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/pagos');
  await page.getByRole('button', { name: /^Avisos/ }).tap();
  const cross = dialog(page, 'Avisos').getByRole('button', { name: 'Cerrar' });
  await cross.click({ trial: true });
  const { x, y, width, height } = await cross.boundingBox();
  const at = [x + width / 2, y + height / 2];
  // Algo que se toca, en toda la pantalla, detrás de la ventana.
  await page.evaluate(() => {
    const behind = document.createElement('button');
    behind.id = 'behind';
    behind.style.cssText = 'position: fixed; inset: 0; z-index: 1';
    behind.onclick = () => behind.setAttribute('data-hit', '');
    document.getElementById('app').append(behind);
  });
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(...at);
  await expect(dialog(page, 'Avisos')).toBeHidden();
  await page.waitForTimeout(500);
  await expect(page.locator('#behind[data-hit]')).toHaveCount(0);
  await page.touchscreen.tap(...at); // y un rato después, sí
  await expect(page.locator('#behind[data-hit]')).toHaveCount(1);
});

test('recién cerrada una ventana, la barra de abajo se queda con el toque: ni cambia de sección ni pasa a lo que tapa', async ({
  page,
}) => {
  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/profesionales');
  await page.getByRole('button', { name: /^Avisos/ }).tap();
  const done = dialog(page, 'Avisos').getByRole('button', { name: 'Listo' });
  await done.click({ trial: true }); // espera a que la ventana termine de subir
  const button = await done.boundingBox();
  const bar = await page.getByRole('navigation', { name: 'Secciones' }).last().boundingBox();
  expect(button.y + button.height / 2, 'el botón queda justo arriba de la barra').toBeGreaterThan(bar.y);
  // Qué recibe el toque en ese lugar un instante después: se mira adentro de la página, para no depender de cuánto tarda.
  const hit = await done.evaluate(async (button) => {
    const { x, y, width, height } = button.getBoundingClientRect();
    button.click();
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const there = document.elementFromPoint(x + width / 2, y + height / 2);
    return { bar: Boolean(there?.closest('.tabbar')), section: Boolean(there?.closest('.tab')) };
  });
  expect(hit).toEqual({ bar: true, section: false });
});
