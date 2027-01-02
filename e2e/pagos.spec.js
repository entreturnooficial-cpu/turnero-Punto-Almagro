import { test, expect, USERS, loginByApi } from './support/fixtures.js';
import { H, adminBook, fmtDateShort } from './support/data.js';
import { dialog, toasts } from './support/pages.js';

test('Yanina registra juntos dos saldos que le pagaron en la mano, y los ve en «Lo que entró»', async ({
  page,
  adminApi,
  freeDay,
}) => {
  // Martín deja la mitad de dos turnos de ese día.
  const turn = { email: USERS.martin, box: 'Box 2', date: freeDay, charge: 'sena' };
  const first = await adminBook(adminApi, { ...turn, start: H(8), end: H(12) });
  const second = await adminBook(adminApi, { ...turn, start: H(12), end: H(16) });
  const day = fmtDateShort(freeDay);
  const names = [`${day}, 8 a 12 h · Box 2`, `${day}, 12 a 16 h · Box 2`];

  await loginByApi(page, USERS.yanina);
  await page.goto('/admin/pagos');
  const his = page.getByRole('article', { name: 'Martín Ruiz' });
  for (const name of names) await his.getByRole('checkbox', { name: `${name}, $20.000` }).check();
  await his.getByRole('button', { name: /^Registrar (los )?2 .*\$40\.000$/ }).click();

  const ask = dialog(page, 'Registrar el pago');
  await expect(ask).toContainText('¿Confirmás que Martín Ruiz te pagó en efectivo $40.000, por 2 turnos?');
  await ask.getByRole('button', { name: 'Registrar', exact: true }).click();
  await expect(toasts(page)).toContainText('Registraste $40.000 de Martín Ruiz. Se le avisó por mail.');
  await expect(ask).toBeHidden();
  for (const name of names) await expect(his.getByRole('checkbox', { name })).toBeHidden();

  // Entraron juntos: van en un renglón, que dice cuáles eran. Cada uno abre su detalle.
  const ledger = page.getByRole('region', { name: 'Lo que entró y lo que se devolvió' });
  const entry = ledger.getByRole('button', { name: new RegExp(`Saldo de 2 turnos desde el ${day}`, 'i') });
  await expect(entry).toContainText(/Martín Ruiz Entró \+ \$40\.000 .* · Efectivo/);
  await entry.click();
  await ledger.getByRole('button', { name: `${names[1]} $20.000` }).click();
  const detail = dialog(page, 'Reserva de Martín Ruiz');
  await expect(detail).toContainText('Seña $20.000 · Efectivo + Saldo $20.000 · Efectivo');
  await expect(detail).toContainText('$40.000 de $40.000');

  for (const { id } of [first, second]) {
    const { reservation } = await (await adminApi.get(`/api/bookings/${id}`)).json();
    expect(reservation).toMatchObject({ status: 'confirmada', paid: 40000, balance: 0 });
  }
});
