import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook, fmtDateShort } from './support/data.js';
import { dialog, openTenantAgenda, toasts } from './support/pages.js';

test('Laura toca un horario ocupado y se anota en la lista de espera (y puede salir)', async ({
  page,
  adminApi,
  freeDay,
}) => {
  // Otro inquilino ocupa el Box 1 de 8 a 12 ese día.
  await adminBook(adminApi, { email: USERS.martin, box: 'Box 1', date: freeDay, start: H(8), end: H(12) });

  await loginByApi(page, USERS.laura);
  await openTenantAgenda(page, freeDay);
  await page.getByRole('button', { name: 'Box 1 de 08:00 a 12:00: ocupado. Avisame si se libera' }).click();

  // Si otra prueba ocupó algo esa semana, pregunta además si le sirve cualquiera: viene elegido solo ese horario.
  const busy = page.getByRole('dialog');
  await expect(busy).toContainText('Si alguien cancela, te mandamos un mail y un aviso');
  await busy.getByRole('button', { name: 'Avisame si se libera' }).click();
  await expect(busy).toBeHidden();
  await expect(toasts(page)).toContainText('Listo: te avisamos si se libera.');

  // El horario queda marcado y, al recargar, sigue anotada.
  const waiting = page.getByRole('button', {
    name: 'Box 1 de 08:00 a 12:00: ocupado. Ya te avisamos si se libera',
  });
  await expect(waiting).toBeVisible();
  await page.reload();
  await expect(waiting).toBeVisible();

  // Puede salir de la lista.
  await waiting.click();
  await expect(busy).toContainText('Ya estás en la lista de espera');
  await busy.getByRole('button', { name: 'Salir de la lista' }).click();
  await expect(toasts(page)).toContainText('Saliste de la lista de espera.');
  await expect(
    page.getByRole('button', { name: 'Box 1 de 08:00 a 12:00: ocupado. Avisame si se libera' }),
  ).toBeVisible();
});

test('si el horario se libera, Laura recibe el aviso, lo toca y lo puede reservar', async ({
  page,
  adminApi,
  freeDay,
}) => {
  const taken = await adminBook(adminApi, {
    email: USERS.martin,
    box: 'Box 3',
    date: freeDay,
    start: H(12),
    end: H(16),
  });

  await loginByApi(page, USERS.laura);
  await openTenantAgenda(page, freeDay, 'Box 3');
  await page.getByRole('button', { name: 'Box 3 de 12:00 a 16:00: ocupado. Avisame si se libera' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Avisame si se libera' }).click();
  await expect(toasts(page)).toContainText('Listo: te avisamos si se libera.');

  // Abre la campanita para dejar todo leído (Laura acumula avisos de otros tests).
  await page.getByRole('button', { name: /^Avisos/ }).click();
  const inbox = dialog(page, 'Avisos');
  await inbox.getByRole('button', { name: 'Listo' }).click();
  await expect(inbox).toBeHidden();

  // La administración cancela el turno del otro inquilino.
  const res = await adminApi.post(`/api/bookings/${taken.id}/cancel`);
  expect(res.ok(), await res.text()).toBeTruthy();

  await page.reload();
  await page.getByRole('button', { name: /^Avisos \(\d+ sin leer\)$/ }).click();
  const notice = `¡Se liberó un horario que esperabas! · ${fmtDateShort(freeDay)}, 12 a 16 h`;
  await expect(inbox.getByRole('listitem').filter({ hasText: `Nuevo: ${notice}` })).toBeVisible();
  await inbox.getByRole('link', { name: `Reservarlo: ${notice}` }).click();
  await expect(dialog(page, 'Reservar turno')).toContainText('12:00 a 16:00');
  await expect(page).toHaveURL(new RegExp(`\\?dia=${freeDay}$`)); // al recargar no se vuelve a abrir
});
