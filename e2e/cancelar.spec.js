import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook } from './support/data.js';
import { dialog, historyRow, reservationCard, toasts } from './support/pages.js';

test('Laura cancela una reserva viendo la devolución y queda en el historial como cancelada', async ({
  page,
  adminApi,
  freeDay,
}) => {
  // Reserva pagada en efectivo, cargada por la administradora (a más de 7 días: devolución total).
  await adminBook(adminApi, { email: USERS.laura, box: 'Box 3', date: freeDay, start: H(16), end: H(20) });

  await loginByApi(page, USERS.laura);
  await page.goto('/mis-reservas');
  const card = reservationCard(page, 'Box 3', freeDay, H(16), H(20));
  await expect(card).toContainText('Confirmada');
  await card.getByRole('button', { name: 'Cancelar' }).click();

  const confirm = dialog(page, 'Cancelar reserva');
  await expect(confirm).toContainText(
    'Cancelás con 7 días o más de anticipación: se devuelve todo lo abonado.',
  );
  await expect(confirm.getByText('Te devolvemos')).toBeVisible();
  await expect(confirm).toContainText('$40.000');

  // "No, mantener" no cambia nada.
  await confirm.getByRole('button', { name: 'No, mantener' }).click();
  await expect(confirm).toBeHidden();
  await expect(card).toContainText('Confirmada');

  await card.getByRole('button', { name: 'Cancelar' }).click();
  await confirm.getByRole('button', { name: 'Sí, cancelar' }).click();
  await expect(confirm).toBeHidden();
  await expect(toasts(page)).toContainText('Reserva cancelada. Te devolvemos $40.000');

  // Pasa al historial, en un renglón. Al tocarlo se ve la tarjeta, cancelada y sin acciones.
  const history = page.getByRole('heading', { name: /^Historial/, level: 2 });
  await expect(history).toBeVisible();
  const row = historyRow(page, 'Box 3', freeDay, H(16), H(20));
  await expect(row).toContainText('Cancelada');
  await expect(card).toBeHidden();
  await row.click();
  await expect(card).toContainText('Devolución: $40.000 (en proceso).');
  await expect(card.getByRole('button')).toHaveCount(0);
  // Está debajo del título "Historial".
  const [h, c] = await Promise.all([history.boundingBox(), card.boundingBox()]);
  expect(c.y).toBeGreaterThan(h.y);
});
