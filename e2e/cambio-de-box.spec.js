import { test, expect, USERS, loginByApi, PASSWORD } from './support/fixtures.js';
import { H, addDays, adminBook, fmtDate } from './support/data.js';
import { dialog, historyRow, openAdminAgenda, reservationCard, toasts } from './support/pages.js';

/** Yanina pasa el turno de 8 a 12 del Box 1 al Box 2, el mismo día, por un imprevisto. */
async function moveToBox2(page, day, who) {
  await openAdminAgenda(page, day);
  await page.getByRole('button', { name: new RegExp(`reserva de ${who}`) }).click();
  await page.getByRole('button', { name: 'Cambiar de día' }).click();
  const move = dialog(page, 'Cambiar de día');
  const sameDay = move.locator('.move-day').filter({ hasText: 'mismo día' });
  await sameDay.getByText('Box 2 · 08:00 a 12:00').click();
  await expect(move.getByRole('button', { name: 'Cambiar', exact: true })).toBeDisabled();
  await move.getByText('Hubo un problema').click();
  await expect(move).toContainText('para que confirme el cambio, elija otro día o cancele');
  await move.getByRole('button', { name: 'Cambiar', exact: true }).click();
  await expect(toasts(page)).toContainText('para que diga si le sirve');
}

/** El link que le llegó por mail. */
async function linkFromMail(adminApi, email, day) {
  const { emails } = await (await adminApi.get('/api/notifications/emails')).json();
  const mail = emails.find(
    (m) =>
      m.to === email && m.subject.startsWith('Te cambiamos de consultorio') && m.body.includes(fmtDate(day)),
  );
  expect(mail, 'mail del cambio de consultorio').toBeTruthy();
  return mail.body.match(/https?:\/\/\S+/)[0];
}

test.describe('Yanina pasa a alguien de consultorio por un imprevisto', () => {
  // Al entrar sin sesión, la consulta de quién es responde 401.
  test.use({ allowedConsoleErrors: [{ pattern: /401/, reason: 'entra al link sin haber ingresado' }] });

  test('Laura entra por el link del mail, ingresa y lo confirma', async ({
    page,
    openAs,
    adminApi,
    freeDay,
  }) => {
    await adminBook(adminApi, { email: USERS.laura, box: 'Box 1', date: freeDay, start: H(8), end: H(12) });
    const yanina = await openAs(USERS.yanina);
    await moveToBox2(yanina, freeDay, 'Laura');

    await page.goto(await linkFromMail(adminApi, USERS.laura, freeDay));
    await page.getByLabel('Mail').fill(USERS.laura);
    await page.getByLabel('Contraseña', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Ingresar' }).click();
    await expect(page).toHaveURL(/\/mis-reservas(\?|$)/); // el link dice además qué turno es

    const card = reservationCard(page, 'Box 2', freeDay, H(8), H(12));
    await expect(card).toContainText(`Antes era Box 1 · ${fmtDate(freeDay)}`);
    await card.getByRole('button', { name: 'Confirmar cambio' }).click();
    await expect(toasts(page)).toContainText('confirmaste el cambio');
    await expect(card.getByRole('button', { name: 'Confirmar cambio' })).toHaveCount(0);

    await openAdminAgenda(yanina, freeDay);
    await yanina.getByRole('button', { name: /reserva de Laura/ }).click();
    await expect(yanina.getByRole('dialog')).toContainText('Confirmó que le sirve.');
  });

  test('a Martín no le sirve: elige otro día en el consultorio que tenía', async ({
    page,
    openAs,
    adminApi,
    freeWeek,
  }) => {
    await adminBook(adminApi, { email: USERS.martin, box: 'Box 1', date: freeWeek, start: H(8), end: H(12) });
    await moveToBox2(await openAs(USERS.yanina), freeWeek, 'Martín');

    await loginByApi(page, USERS.martin);
    await page.goto('/mis-reservas');
    await reservationCard(page, 'Box 2', freeWeek, H(8), H(12))
      .getByRole('button', { name: 'Elegir otro día' })
      .click();
    const move = dialog(page, 'Cambiar de día');
    // El día del problema, su box no se ofrece.
    const sameDay = move.locator('.move-day').filter({ hasText: 'mismo día' });
    await expect(sameDay.getByText(/^Box 2/).first()).toBeVisible();
    await expect(sameDay.getByText(/^Box 1/)).toHaveCount(0);
    const next = addDays(freeWeek, 1);
    await move
      .locator('.move-day')
      .filter({ hasText: fmtDate(next) })
      .getByText('Box 1 · 08:00 a 12:00')
      .click();
    await move.getByRole('button', { name: 'Cambiar', exact: true }).click();
    await expect(move).toBeHidden();
    await expect(reservationCard(page, 'Box 1', next, H(8), H(12))).toContainText('Confirmada');
  });

  test('a Laura no le sirve: lo cancela y se le devuelve todo', async ({
    page,
    openAs,
    adminApi,
    freeDay,
  }) => {
    await adminBook(adminApi, { email: USERS.laura, box: 'Box 1', date: freeDay, start: H(8), end: H(12) });
    await moveToBox2(await openAs(USERS.yanina), freeDay, 'Laura');

    await loginByApi(page, USERS.laura);
    await page.goto('/mis-reservas');
    const card = reservationCard(page, 'Box 2', freeDay, H(8), H(12));
    await card.getByRole('button', { name: 'Cancelar turno' }).click();
    const confirm = dialog(page, 'Cancelar reserva');
    await expect(confirm).toContainText('La administración cambió el consultorio de este turno');
    await expect(confirm).toContainText('$40.000');
    await confirm.getByRole('button', { name: 'Sí, cancelar' }).click();
    await expect(toasts(page)).toContainText('Te devolvemos $40.000');
    await expect(historyRow(page, 'Box 2', freeDay, H(8), H(12))).toContainText('Cancelada');
  });
});
