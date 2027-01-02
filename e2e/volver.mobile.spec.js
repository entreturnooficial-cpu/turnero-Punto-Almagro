import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { adminBook, H } from './support/data.js';
import { dialog } from './support/pages.js';

/*
 * «Atrás» con una ventana abierta, recién abierta la página (desde un mail, WhatsApp o el ícono del celular): todavía no hay
 * otra pantalla nuestra antes, y en vez de cerrar la ventana se iba. Acá, con el historial de un navegador de verdad.
 */
const BEFORE = 'data:text/html,<h1>La de antes</h1>';
const back = (page) => page.goBack({ waitUntil: 'commit' });
/** Ya sin ventana: un «atrás» más en la misma pantalla y el otro sale. */
async function leaves(page) {
  await back(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await back(page);
  await expect(page.getByRole('heading', { name: 'La de antes' })).toBeVisible();
}

test('recién abierta la página, «atrás» cierra la ventana y no se va; después, se puede salir', async ({
  page,
}) => {
  await loginByApi(page, USERS.yanina);
  await page.goto(BEFORE);
  await page.goto('/admin/pagos');
  await page.getByRole('button', { name: 'Tu cuenta' }).tap();
  await expect(dialog(page, 'Tu cuenta')).toBeVisible();
  await back(page);
  await expect(dialog(page, 'Tu cuenta')).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/pagos$/);
  await leaves(page);
});

test('la reserva que abre el botón de un mail también se cierra con «atrás», y no se vuelve a abrir', async ({
  page,
  adminApi,
  freeDay,
}) => {
  const slot = { email: USERS.laura, box: 'Box 1', date: freeDay, start: H(8), end: H(12) };
  const { id } = await adminBook(adminApi, slot);
  await loginByApi(page, USERS.yanina);
  await page.goto(BEFORE);
  await page.goto(`/admin/agenda?dia=${freeDay}&turno=${id}`);
  await expect(dialog(page, 'Reserva de Laura Gómez')).toContainText('Box 1');
  await expect(page).toHaveURL(new RegExp(`/admin/agenda/todos\\?dia=${freeDay}$`));
  await back(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/admin/agenda/todos\\?dia=${freeDay}$`));
  await leaves(page);
});
