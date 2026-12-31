import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook, fmtDate } from './support/data.js';
import { dialog, openTenantAgenda, viewButton } from './support/pages.js';

const MORNING = { box: 'Box 1', start: H(8), end: H(12) };

test('Yanina mira el mes, ve quién reservó y desde ahí abre la reserva', async ({
  page,
  adminApi,
  freeDay,
}) => {
  await adminBook(adminApi, { email: USERS.martin, date: freeDay, ...MORNING });
  await loginByApi(page, USERS.yanina);
  await page.goto(`/admin/agenda?dia=${freeDay}`);
  await viewButton(page, 'Mes').click();
  await page.getByRole('button', { name: new RegExp(`^${fmtDate(freeDay)}: .*Martín de 8 a 12 h`) }).click();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(freeDay) })).toBeVisible();
  await page.getByRole('button', { name: /reserva de Martín/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Martín');

  // Un box se abre siempre por semana; todos juntos, como los dejó.
  await page.goto('/admin/agenda');
  await page.getByRole('link', { name: 'Box 2: ver agenda' }).click();
  await expect(viewButton(page, 'Semana')).toHaveAttribute('aria-pressed', 'true');
  await page.goto('/admin/agenda/todos');
  await expect(viewButton(page, 'Mes')).toHaveAttribute('aria-pressed', 'true');
});

test('Laura va del mes al día y reserva desde la semana, hasta el pago', async ({
  page,
  adminApi,
  freeDay,
}) => {
  await adminBook(adminApi, { email: USERS.martin, date: freeDay, ...MORNING });
  await loginByApi(page, USERS.laura);
  await openTenantAgenda(page, freeDay, 'Box 2');
  await viewButton(page, 'Mes').click();
  await page.getByRole('button', { name: new RegExp(`^${fmtDate(freeDay)}: 3 libres`) }).click();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(freeDay) })).toBeVisible();

  await viewButton(page, 'Semana').click();
  const when = `el ${fmtDate(freeDay)} de 08:00 a 12:00`;
  // En el Box 1, el turno de Martín figura ocupado, sin su nombre.
  const rooms = page.getByRole('navigation', { name: 'Consultorios' });
  await rooms.getByRole('link', { name: 'Box 1' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Box 1' })).toBeVisible();
  const that = page.getByRole('button', { name: `Ver ${fmtDate(freeDay)}` });
  await expect(async () => {
    if (!(await that.isVisible())) await page.getByRole('button', { name: 'Semana siguiente' }).click();
    await expect(that).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('button', { name: new RegExp(`^Box 1 ${when}: ocupado`) })).toBeVisible();
  await expect(page.getByText('Martín')).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Box 2' })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`^Reservar Box 2 ${when}`) }).click();
  const form = dialog(page, 'Reservar turno');
  await form.getByRole('button', { name: /Todo ahora/ }).click();
  await form.getByRole('checkbox', { name: /Acepto los/ }).check();
  await form.getByRole('button', { name: /^Pagar .* con Mercado Pago/ }).click();
  await page.getByRole('button', { name: 'Aprobar el pago' }).click();
  await expect(page.getByRole('heading', { name: '¡Turno reservado!' })).toBeVisible();

  await page.goto(`/agenda?vista=semana&dia=${freeDay}`);
  await page.getByRole('link', { name: 'Box 2: ver turnos' }).click();
  await expect(page.getByRole('button', { name: new RegExp(`^Tu turno en Box 2 ${when}`) })).toBeVisible();
});
