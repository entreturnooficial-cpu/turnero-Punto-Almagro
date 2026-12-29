import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook, fmtDate } from './support/data.js';
import { dialog } from './support/pages.js';

const view = (page, name) => page.getByRole('group', { name: 'Vista' }).getByRole('button', { name });

test('Agenda de la administradora: en el mes ve quién reservó y desde ahí abre la reserva', async ({
  page,
  adminApi,
  freeDay,
}) => {
  await adminBook(adminApi, {
    email: USERS.martin,
    box: 'Box 1',
    date: freeDay,
    start: H(8),
    end: H(12),
  });
  await loginByApi(page, USERS.yanina);
  await page.goto(`/admin/agenda?dia=${freeDay}`);
  await view(page, 'Mes').click();
  const day = page.getByRole('button', {
    name: new RegExp(`^${fmtDate(freeDay)}: \\d+ libres\\..*Martín de 8 a 12 h`),
  });
  await expect(day).toBeVisible();
  await day.click();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(freeDay) })).toBeVisible();
  await page.getByRole('button', { name: /reserva de Martín/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Martín');
  await page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).first().click();

  // La próxima vez la abre como la dejó.
  await page.goto('/admin/agenda');
  await expect(view(page, 'Mes')).toHaveAttribute('aria-pressed', 'true');
});

test('Reservar: del mes al día, y desde la semana hasta el pago', async ({ page, adminApi, freeDay }) => {
  await adminBook(adminApi, {
    email: USERS.martin,
    box: 'Box 1',
    date: freeDay,
    start: H(8),
    end: H(12),
  });
  await loginByApi(page, USERS.laura);
  await page.goto(`/agenda?dia=${freeDay}`);

  await view(page, 'Mes').click();
  await expect(page).toHaveURL(/vista=mes/);
  await page.getByRole('button', { name: new RegExp(`^${fmtDate(freeDay)}: \\d+ libres`) }).click();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(freeDay) })).toBeVisible();

  await view(page, 'Semana').click();
  // El turno de Martín se ve ocupado, sin su nombre.
  await expect(
    page.getByRole('button', { name: new RegExp(`^Box 1 el ${fmtDate(freeDay)} de 08:00 a 12:00: ocupado`) }),
  ).toBeVisible();
  await expect(page.getByText('Martín')).toHaveCount(0);
  await page
    .getByRole('button', { name: new RegExp(`^Reservar Box 2 el ${fmtDate(freeDay)} de 08:00 a 12:00`) })
    .click();
  const form = dialog(page, 'Reservar turno');
  await form.getByRole('button', { name: /Todo ahora/ }).click();
  await form.getByRole('checkbox', { name: /Acepto los/ }).check();
  await form.getByRole('button', { name: /^Pagar .* con Mercado Pago/ }).click();
  await page.getByRole('button', { name: 'Aprobar el pago' }).click();
  await expect(page.getByRole('heading', { name: '¡Turno reservado!' })).toBeVisible();

  // Al volver a Reservar se abre como la dejó, en la semana, y su turno ya figura.
  await page.goto('/agenda');
  await expect(view(page, 'Semana')).toHaveAttribute('aria-pressed', 'true');
  await page.goto(`/agenda?vista=semana&dia=${freeDay}`);
  await expect(
    page.getByRole('button', { name: new RegExp(`^Tu turno en Box 2 el ${fmtDate(freeDay)}`) }),
  ).toBeVisible();
});
