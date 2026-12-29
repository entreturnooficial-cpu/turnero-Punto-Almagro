import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { adminBook, cardHeading, fmtDate, H } from './support/data.js';
import { dialog, openAdminAgenda } from './support/pages.js';

test('alquilar una máquina por horas: la paga, la ve en su turno y la administradora en la agenda', async ({
  page,
  openAs,
  adminApi,
  freeDay,
}) => {
  const [start, end] = [H(8), H(12)];
  await adminBook(adminApi, { email: USERS.laura, box: 'Box 2', date: freeDay, start, end });

  await loginByApi(page, USERS.laura);
  await page.goto('/maquinas');
  await page.getByRole('button', { name: 'Alquilar Depiladora láser' }).click();
  const rent = dialog(page, 'Alquilar Depiladora láser');
  const [year, month, day] = freeDay.split('-').map(Number);
  expect(year).toBeGreaterThan(2000);
  const select = rent.getByLabel('¿En qué turno la vas a usar?');
  const option = select.locator('option', { hasText: ` ${day}/${month} · Box 2 · 8 a 12 h` });
  await select.selectOption(await option.getAttribute('value'));
  await rent.getByRole('button', { name: /^10 a 11 h/ }).click();
  await rent.getByRole('button', { name: /^11 a 12 h/ }).click();
  await rent.getByRole('button', { name: 'Pagar $10.000 con Mercado Pago' }).click();

  await expect(page.getByRole('heading', { name: 'Pagar máquina' })).toBeVisible();
  await page.getByRole('button', { name: 'Aprobar el pago' }).click();
  await expect(page.getByRole('heading', { name: '¡Máquina alquilada!' })).toBeVisible();

  await page.getByRole('link', { name: 'Ver mis reservas' }).click();
  const card = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: cardHeading('Box 2', freeDay, start, end) }) });
  await expect(card.getByText('Depiladora láser de 10 a 12 h · $10.000')).toBeVisible();
  await expect(card.getByText('$50.000 de $50.000')).toBeVisible();

  const yanina = await openAs(USERS.yanina);
  await openAdminAgenda(yanina, freeDay);
  await yanina
    .getByRole('button', { name: /Box 2 de 08:00 a 12:00: .*Con Depiladora láser de 10 a 12 h/ })
    .click();
  await expect(yanina.getByText('Depiladora láser de 10 a 12 h ($10.000)')).toBeVisible();
  await expect(yanina.getByText(`Box 2 · ${fmtDate(freeDay)} · 08:00 a 12:00`)).toBeVisible();
});
