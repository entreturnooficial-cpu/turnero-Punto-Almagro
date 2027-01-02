import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { emptyPastSlot, fmtDate, range } from './support/data.js';
import { dialog, openAdminAgenda, toasts } from './support/pages.js';

/** Dos toques seguidos en el mismo lugar: el segundo cae en lo que haya quedado ahí. */
async function doubleTap(page, button) {
  await button.click({ trial: true }); // espera a que esté quieto y se pueda tocar
  const { x, y, width, height } = await button.boundingBox();
  const at = [x + width / 2, y + height / 2];
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(150);
  await page.touchscreen.tap(...at);
}

// Con las animaciones apagadas, también: que el botón no tome toques apenas aparece no es movimiento.
for (const [how, reducedMotion, weeksAgo] of [
  ['', 'no-preference', 10],
  [', con menos movimiento', 'reduce', 11],
]) {
  test.describe(`celular${how}`, () => {
    test.use({ reducedMotion });

    test('carga un turno que ya pasó, y para sacarlo hay que contestar: con dos toques seguidos no alcanza', async ({
      page,
      adminApi,
    }, { repeatEachIndex }) => {
      const box = 'Box 3';
      const week = weeksAgo + 2 * repeatEachIndex; // una distinta para cada prueba y cada repetición
      const { date, start, end } = await emptyPastSlot(adminApi, { box, weeksAgo: week });
      const when = range(start, end);
      await loginByApi(page, USERS.yanina);
      await openAdminAgenda(page, date);

      const empty = page.getByRole('button', { name: `Cargar turno en ${box} de ${when}` });
      await empty.tap();
      const form = dialog(page, 'Cargar un turno que ya pasó');
      await expect(form).toContainText(`${box} · ${fmtDate(date)}`);
      // Por su tipo y no por la etiqueta: mientras cargan, «Cargando profesionales…» también la tiene.
      const who = form.getByRole('combobox', { name: /^Profesional/ });
      await who.selectOption({ label: 'Martín Ruiz · Nutricionista' });
      await form.getByText('Todo · $40.000').tap();
      await form.getByRole('button', { name: 'Cargarlo' }).tap();
      await expect(toasts(page)).toContainText('Turno cargado para Martín Ruiz. Se le avisó por mail.');
      await expect(form).toBeHidden();

      await page.getByRole('button', { name: `${box} de ${when}: reserva de Martín Ruiz` }).tap();
      const detail = dialog(page, 'Reserva de Martín Ruiz');
      await doubleTap(page, detail.getByRole('button', { name: 'Sacar este turno' }));
      const ask = dialog(page, 'Sacar este turno');
      await page.waitForTimeout(600); // lo que tardaba en irse, si el segundo toque contestaba que sí
      await expect(ask).toContainText('Los $40.000 en efectivo que le anotaste dejan de contar.');

      await ask.getByRole('button', { name: 'Sacar este turno' }).tap();
      await expect(toasts(page)).toContainText('Turno sacado. Se le avisó por mail.');
      await expect(ask).toBeHidden();
      await expect(empty).toBeVisible(); // y se le puede cargar a quien era
    });
  });
}
