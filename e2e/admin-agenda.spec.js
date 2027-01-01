import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, addBlock, addDays, adminBook, fmtDate } from './support/data.js';
import { dialog, openAdminAgenda, toasts } from './support/pages.js';

test.describe('Agenda de Yanina', () => {
  test.beforeEach(async ({ page }) => {
    await loginByApi(page, USERS.yanina);
  });

  test('"Lo uso yo" bloquea un horario y "Deshacer" lo vuelve a dejar libre', async ({ page, freeDay }) => {
    await openAdminAgenda(page, freeDay);
    const free = page.getByRole('button', { name: 'Box 2 de 08:00 a 12:00: libre' });
    await expect(free).toBeVisible();

    await page.getByRole('button', { name: 'Lo uso yo' }).click();
    const form = dialog(page, 'Bloquear horario');
    // Las píldoras de boxes: Box 1 viene marcado; se cambia por Box 2.
    await form.getByText('Box 1', { exact: true }).click();
    await form.getByText('Box 2', { exact: true }).click();
    await expect(form.getByRole('checkbox', { name: 'Box 1' })).not.toBeChecked();
    await expect(form.getByRole('checkbox', { name: 'Box 2' })).toBeChecked();
    await expect(form.getByLabel('Día')).toHaveValue(freeDay);
    await form.getByLabel('Desde').fill('08:00');
    await form.getByLabel('Hasta').fill('12:00');
    await form.getByLabel('Nota (solo la ves vos)').fill('Pacientes propios e2e');
    await form.getByRole('button', { name: 'Bloquear' }).click();
    await expect(form).toBeHidden();

    const blocked = page.getByRole('button', { name: 'Box 2 de 08:00 a 12:00: uso propio' });
    await expect(blocked).toBeVisible();
    await expect(blocked).toContainText('Pacientes propios e2e');

    // El aviso trae "Deshacer" (dura 6 segundos).
    const notice = toasts(page).locator('.toast').filter({ hasText: 'Horario bloqueado en Box 2.' });
    await notice.getByRole('button', { name: 'Deshacer' }).click();
    await expect(toasts(page)).toContainText('Listo, se deshizo el bloqueo.');
    await expect(blocked).toBeHidden();
    await expect(free).toBeVisible();
  });

  test('publica un horario que quedó sin publicar', async ({ page, adminApi, freeDay }) => {
    // Bloquea 8 a 10 en el Box 3: el rato de 10 a 12 queda sin publicar.
    await addBlock(adminApi, { box: 'Box 3', date: freeDay, start: H(8), end: H(10) });
    await openAdminAgenda(page, freeDay);
    await expect(page.getByRole('button', { name: 'Box 3 de 08:00 a 10:00: uso propio' })).toBeVisible();

    await page.getByRole('button', { name: 'Publicar Box 3 de 10:00 a 12:00' }).click();
    await expect(toasts(page)).toContainText('Publicado: 10:00 a 12:00. Ya se puede reservar.');
    const published = page.getByRole('button', { name: 'Box 3 de 10:00 a 12:00: libre' });
    await expect(published).toBeVisible();

    // Al tocarlo figura como horario extra publicado por ella. Un toque pegado al de «Publicar» es un doble toque, y no lo
    // abre: una persona tarda más.
    const slot = dialog(page, 'Box 3 · 10:00 a 12:00');
    await expect(async () => {
      await published.click();
      await expect(slot).toBeVisible({ timeout: 400 });
    }).toPass();
    await expect(slot).toContainText('horario extra publicado por vos');
    await expect(slot.getByRole('button', { name: /Quitar publicación/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(slot).toBeHidden();
  });

  test('vista Semana: muestra la semana y lleva al día elegido', async ({ page, adminApi, freeWeek }) => {
    // Una semana entera para este test, así las fichas no se mezclan con las de otros.
    const freeDay = addDays(freeWeek, 2); // miércoles
    await addBlock(adminApi, { box: 'Box 1', date: freeDay, start: H(8), end: H(12) });
    await adminBook(adminApi, { email: USERS.laura, box: 'Box 2', date: freeDay, start: H(12), end: H(16) });
    await openAdminAgenda(page, freeDay);

    const views = page.getByRole('group', { name: 'Vista' });
    await views.getByRole('button', { name: 'Semana' }).click();
    await expect(page).toHaveURL(/vista=semana/);
    await expect(views.getByRole('button', { name: 'Semana' })).toHaveAttribute('aria-pressed', 'true');

    const dayButton = page.getByRole('button', { name: `Ver ${fmtDate(freeDay)}` });
    await expect(dayButton).toBeVisible();
    await expect(page.getByRole('button', { name: /^Ver / })).toHaveCount(7);
    // Fichas de ese día: el bloqueo ("Vos") y la reserva de Laura.
    await expect(page.getByRole('button', { name: '8 a 12 h Vos' })).toBeVisible();
    await expect(page.getByRole('button', { name: '12 a 16 h Laura' })).toBeVisible();

    await dayButton.click();
    await expect(page).not.toHaveURL(/vista=semana/);
    await expect(page.getByRole('heading', { level: 2, name: fmtDate(freeDay) })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Box 2 de 12:00 a 16:00: reserva de Laura Gómez' }),
    ).toBeVisible();
  });
});
