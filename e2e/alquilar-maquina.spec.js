import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook } from './support/data.js';
import { dialog, openAdminAgenda, openRentMachine, reservationCard, toasts } from './support/pages.js';

const LASER = 'Depiladora láser';

test('Laura alquila una máquina por horas, Yanina la ve en la agenda y Laura la quita', async ({
  page,
  openAs,
  adminApi,
  freeDay,
}) => {
  const [start, end] = [H(8), H(12)];
  await adminBook(adminApi, { email: USERS.laura, box: 'Box 2', date: freeDay, start, end });
  await loginByApi(page, USERS.laura);

  // Elige dos horas de su turno y paga solo eso.
  const rent = await openRentMachine(page, LASER, { box: 'Box 2', date: freeDay });
  await rent.getByRole('button', { name: /^10 a 11 h/ }).click();
  await rent.getByRole('button', { name: /^11 a 12 h/ }).click();
  await rent.getByRole('button', { name: 'Pagar $10.000 con Mercado Pago' }).click();
  await expect(page.getByRole('heading', { name: 'Pagar máquina' })).toBeVisible();
  await page.getByRole('button', { name: 'Aprobar el pago' }).click();
  await expect(page.getByRole('heading', { name: '¡Máquina alquilada!' })).toBeVisible();

  await page.getByRole('link', { name: 'Ver mis reservas' }).click();
  const card = reservationCard(page, 'Box 2', freeDay, start, end);
  await expect(card).toContainText(`Con ${LASER} de 10 a 12 h · $10.000`);
  await expect(card).toContainText('$50.000 de $50.000');

  // Yanina ve en qué box tiene que estar la máquina y a qué hora.
  const yanina = await openAs(USERS.yanina);
  await openAdminAgenda(yanina, freeDay);
  await yanina.getByRole('button', { name: new RegExp(`Box 2 .*Con ${LASER} de 10 a 12 h`) }).click();
  await expect(yanina.getByText(`${LASER} de 10 a 12 h ($10.000)`)).toBeVisible();

  // Falta más de una semana: la puede quitar y el turno sigue en pie.
  await card.getByRole('button', { name: /^Quitar/ }).click();
  const confirm = dialog(page, 'Quitar la máquina');
  await expect(confirm).toContainText('$10.000');
  await confirm.getByRole('button', { name: 'Sí, quitarla' }).click();
  await expect(toasts(page)).toContainText('Te devolvemos $10.000');
  await expect(card).toContainText('Confirmada');
  await expect(card).toContainText('$40.000 de $40.000');
  await expect(card).not.toContainText(LASER);
});
