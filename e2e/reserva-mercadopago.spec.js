import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, fmtDate } from './support/data.js';
import { dialog, openTenantAgenda, reservationCard } from './support/pages.js';

test('Laura reserva un horario libre con seña por Mercado Pago (pago de prueba) y queda confirmada', async ({
  page,
  freeDay,
}) => {
  await loginByApi(page, USERS.laura);
  await openTenantAgenda(page, freeDay);

  await page.getByRole('button', { name: /^Reservar Box 1 de 08:00 a 12:00 por \$40\.000/ }).click();
  const booking = dialog(page, 'Reservar turno');
  await expect(booking).toBeVisible();
  await expect(booking).toContainText(fmtDate(freeDay));

  // Paso 1: cuánto pagar.
  await booking.getByRole('button', { name: /Seña del 50%/ }).click();
  // Paso 2: confirmar aceptando los términos. El único medio de pago es Mercado Pago.
  await expect(booking.getByRole('heading', { name: 'Revisá y confirmá' })).toBeVisible();
  await expect(booking.getByRole('button', { name: /Transferencia/ })).toHaveCount(0);
  const pay = booking.getByRole('button', { name: 'Pagar $20.000 con Mercado Pago' });
  await expect(pay).toBeDisabled();
  await booking.getByRole('checkbox', { name: /Acepto los/ }).check();
  await pay.click();

  // Checkout simulado (la API de e2e no tiene credenciales de Mercado Pago).
  await expect(page).toHaveURL(/\/pago\/simulado\?checkout=/);
  await expect(page.getByRole('heading', { name: 'Pagar reserva' })).toBeVisible();
  await expect(page.getByText('$20.000').first()).toBeVisible();
  await page.getByRole('button', { name: 'Aprobar el pago' }).click();

  await expect(page).toHaveURL(/\/pago\/resultado\?checkout=.*status=approved/);
  await expect(page.getByRole('heading', { name: '¡Turno reservado!' })).toBeVisible();

  await page.getByRole('link', { name: 'Ver mis reservas' }).click();
  await expect(page.getByRole('heading', { name: 'Mis reservas', level: 1 })).toBeVisible();
  const card = reservationCard(page, 'Box 1', freeDay, H(8), H(12));
  await expect(card).toContainText('Confirmada');
  await expect(card).toContainText('Seña · Mercado Pago');
  await expect(card).toContainText('$20.000 de $40.000');
  await expect(card.getByRole('button', { name: 'Pagar saldo $20.000' })).toBeVisible();

  // En la agenda el horario ahora figura como suyo.
  await openTenantAgenda(page, freeDay);
  await expect(page.getByRole('button', { name: /^Tu turno en Box 1 de 08:00 a 12:00/ })).toBeVisible();
});
