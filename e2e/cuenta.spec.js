import { test, expect, API_URL, loginByForm } from './support/fixtures.js';
import { dialog, toasts } from './support/pages.js';

const BEFORE = 'clave-segura-1';
const AFTER = 'otra-clave-2';

/** Una cuenta nueva con el mail confirmado, que queda adentro en esta página. Las del seed las usan las otras pruebas. */
async function newAccount(page, testInfo) {
  const email = `cuenta.${Date.now()}${testInfo.repeatEachIndex}${testInfo.workerIndex}@e2e.test`;
  const { privacy } = await (await page.request.get('/api/public/signup')).json();
  const res = await page.request.post('/api/auth/register', {
    data: {
      name: 'Carla Cuenta',
      email,
      password: BEFORE,
      phone: '11 5555-9999',
      profession: 'Masajista',
      cuit: '20-12345678-6',
      ivaCondition: 'monotributo',
      acceptPrivacy: true,
      privacyVersion: privacy.version,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const inbox = `${API_URL}/__e2e/mails?to=${encodeURIComponent(email)}`;
  const [mail] = await (await page.request.get(inbox)).json();
  await page.goto(mail.text.match(/\/confirmar\?token=[\w-]+/)[0]);
  await expect(page).toHaveURL(/\/cuenta$/);
  return email;
}

/** En «Tu cuenta», elige otra contraseña. No espera a que conteste. */
async function changePassword(account) {
  await account.getByRole('button', { name: /^Cambiarla/ }).click();
  await account.getByLabel('Contraseña actual').fill(BEFORE);
  await account.getByLabel('Contraseña nueva').fill(AFTER);
  await account.getByRole('button', { name: 'Guardar la contraseña' }).click();
}

test('cambia su teléfono y su contraseña: acá sigue adentro, también en la otra pestaña, y en el otro dispositivo no', async ({
  page,
  openAs,
}, testInfo) => {
  const email = await newAccount(page, testInfo);
  const tab = await page.context().newPage();
  await tab.goto('/cuenta');
  const other = await openAs(null, 'otro dispositivo');
  await loginByForm(other, email, BEFORE);

  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  const account = dialog(page, 'Tu cuenta');
  await account.getByLabel('Teléfono').fill('11 4444-7777');
  await account.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(toasts(page)).toContainText('Listo: guardamos tus datos.');

  await changePassword(account);
  await expect(toasts(page)).toContainText('Listo: tu contraseña quedó cambiada.');

  // La cookie nueva es la misma para las dos pestañas: ninguna tuvo que recargarse ni ingresar de nuevo.
  await account.getByRole('button', { name: 'Cerrar' }).click();
  for (const p of [page, tab]) {
    await p.getByRole('button', { name: 'Revisar si ya me aprobaron' }).click();
    await expect(toasts(p)).toContainText('Todavía no hay novedades.');
  }
  await other.reload();
  await expect(other).toHaveURL(/\/ingresar/);
  await loginByForm(other, email, AFTER);
  await other.getByRole('button', { name: 'Tu cuenta' }).click();
  await expect(dialog(other, 'Tu cuenta').getByLabel('Teléfono')).toHaveValue('11 4444-7777');
});

test('si toca «Salir» mientras se guarda la contraseña, sale y no vuelve a entrar sola', async ({
  page,
}, testInfo) => {
  const email = await newAccount(page, testInfo);
  const answered = page.waitForResponse('**/api/auth/password'); // trae una cookie nueva
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  const account = dialog(page, 'Tu cuenta');
  await changePassword(account);
  await account.getByRole('button', { name: 'Cerrar' }).click();
  await page.getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/\/ingresar/);
  await answered;
  await page.waitForTimeout(500);
  await page.goto('/');
  await expect(page).toHaveURL(/\/ingresar/);
  await loginByForm(page, email, AFTER);
  await expect(page).toHaveURL(/\/cuenta/);
});
