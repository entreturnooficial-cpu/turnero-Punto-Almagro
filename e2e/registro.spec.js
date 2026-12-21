import { test, expect, USERS, loginByForm } from './support/fixtures.js';
import { toasts } from './support/pages.js';

test('registro → confirma el mail → solicitud en revisión → Yanina aprueba → la persona entra', async ({
  page,
  openAs,
  adminApi,
}, testInfo) => {
  const stamp = `${Date.now()}${testInfo.repeatEachIndex}${testInfo.workerIndex}`;
  const person = {
    name: `Paula Prueba ${stamp}`,
    profession: 'Fonoaudióloga',
    email: `paula.${stamp}@e2e.test`,
    phone: '11 5555-9999',
    password: 'clave-segura-1',
  };

  // 1. Pide acceso.
  await page.goto('/ingresar');
  await page.getByRole('link', { name: 'Pedir acceso como profesional' }).click();
  await expect(page.getByRole('heading', { name: 'Pedir acceso' })).toBeVisible();
  await page.getByLabel('Nombre y apellido').fill(person.name);
  await page.getByLabel('Profesión o especialidad').fill(person.profession);
  await page.getByLabel('Mail').fill(person.email);
  await page.getByLabel('Teléfono').fill(person.phone);
  await page.getByLabel('¿En qué categoría entrás?').selectOption({ label: 'Psicólogos y nutricionistas' });
  await page.getByLabel('CUIT').fill('20-12345678-6');
  await page.getByLabel('Condición frente al IVA').selectOption('monotributo');
  await page.getByLabel('Domicilio fiscal').fill('Calle de Prueba 123, CABA');
  await page.getByLabel('Contraseña', { exact: true }).fill(person.password);
  await page.getByRole('checkbox', { name: /Leí y acepto/ }).check();
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();

  // 2. Tiene que confirmar el mail: sin eso no puede entrar.
  await expect(page.getByRole('heading', { name: 'Confirmá tu mail' })).toBeVisible();
  await expect(page.getByText(person.email)).toBeVisible();
  const mails = await (await adminApi.get('/api/notifications/emails')).json();
  const mail = mails.emails.find((m) => m.to === person.email);
  expect(mail, 'llegó el mail para confirmar').toBeTruthy();
  const link = mail.body.match(/\/confirmar\?token=[\w-]+/)?.[0];
  expect(link, 'el mail trae el link').toBeTruthy();
  await page.goto(link);

  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByRole('heading', { name: 'Tu solicitud está en revisión' })).toBeVisible();
  // Sin aprobar no ve las secciones ni puede entrar a la agenda.
  await expect(page.getByRole('navigation', { name: 'Secciones' })).toHaveCount(0);
  await page.goto('/agenda');
  await expect(page).toHaveURL(/\/cuenta$/);
  await expect(page.getByRole('heading', { name: 'Tu solicitud está en revisión' })).toBeVisible();

  // 3. Yanina la aprueba en Profesionales.
  const yanina = await openAs(USERS.yanina);
  await yanina.goto('/admin/profesionales');
  await expect(yanina.getByRole('heading', { name: 'Profesionales', level: 1 })).toBeVisible();
  const request = yanina.getByRole('article').filter({ hasText: person.email });
  await expect(request).toContainText(person.name);
  await request.getByRole('button', { name: 'Aprobar' }).click();
  await expect(toasts(yanina)).toContainText(`Se aprobó la cuenta de ${person.name}`);
  await expect(request).toHaveCount(0);
  await expect(yanina.getByRole('row').filter({ hasText: person.email })).toContainText('Aprobado');

  // 4. La persona (que sigue en la pantalla de espera) toca "Revisar si ya me aprobaron" y pasa a la agenda.
  await page.getByRole('button', { name: 'Revisar si ya me aprobaron' }).click();
  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByRole('heading', { name: 'Reservá tu box' })).toBeVisible();

  // 5. Sale y vuelve a entrar con su mail y contraseña.
  await page.getByRole('button', { name: 'Tu cuenta' }).click();
  await page.getByRole('dialog', { name: 'Tu cuenta' }).getByRole('button', { name: 'Salir' }).click();
  await expect(page).toHaveURL(/\/ingresar/);
  await loginByForm(page, person.email, person.password);
  await expect(page).toHaveURL(/\/agenda/);
  await expect(page.getByRole('heading', { name: 'Reservá tu box' })).toBeVisible();
});
