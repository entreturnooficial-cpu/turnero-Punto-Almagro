import { test, expect, USERS } from './support/fixtures.js';
import { TINY_PNG, ids } from './support/data.js';

const photo = (name) => ({ name, mimeType: 'image/png', buffer: TINY_PNG });
/** La foto llegó al navegador (no quedó el recuadro roto). */
const expectLoaded = (img) =>
  expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBeGreaterThan(0);

test('la administradora sube fotos: se ven en el reglamento y, sin cuenta, al ingresar', async ({
  page,
  openAs,
  adminApi,
}) => {
  const yanina = await openAs(USERS.yanina);
  await yanina.goto('/admin/ajustes');
  const box = yanina.getByRole('region', { name: 'Consultorios' }).getByRole('listitem', { name: 'Box 3' });
  await box.getByLabel('Subir fotos').setInputFiles([photo('una.png'), photo('otra.png')]);
  await expect(box.getByRole('button', { name: /^Elegir la foto/ })).toHaveCount(2);
  const look = yanina.getByRole('region', { name: 'Cómo se ve tu página' });
  await look.getByLabel('Subir fotos').setInputFiles([photo('recepcion.png'), photo('sala.png')]);
  await expect(look.getByRole('button', { name: 'Elegir la foto 2' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  await look.getByLabel('Qué se ve').fill('Sala de espera');
  await look.getByLabel('Qué se ve').press('Enter');
  await expect(yanina.getByText('Guardado.')).toBeVisible();

  const laura = await openAs(USERS.laura);
  await laura.goto('/reglamento');
  const card = laura.getByRole('article').filter({ has: laura.getByRole('heading', { name: 'Box 3' }) });
  await expectLoaded(card.getByRole('img', { name: 'Box 3, foto 1 de 2' }));
  await card.getByRole('button', { name: 'Foto siguiente' }).click();
  await expect(card.getByText('2 de 2')).toBeVisible();
  await card.getByRole('img', { name: 'Box 3, foto 2 de 2' }).click();
  const big = laura.getByRole('dialog', { name: 'Box 3' });
  await expectLoaded(big.getByRole('img', { name: 'Box 3, foto 2 de 2' }));
  await expect(big.getByText('2 de 2')).toBeVisible(); // se abre en la que tocó

  await page.goto('/ingresar');
  await page.getByRole('button', { name: 'Foto 2: Sala de espera' }).click();
  await expectLoaded(page.getByRole('img', { name: 'Sala de espera' }));
  await expect(page.getByText(/habilitados por el Gobierno de la Ciudad/)).toBeVisible();

  // Las otras pruebas comparten estos datos: queda todo como estaba.
  const { boxId } = await ids(adminApi, { box: 'Box 3' });
  const { boxes } = await (await adminApi.get('/api/boxes')).json();
  for (const id of boxes.find((b) => b.id === boxId).photos)
    await adminApi.delete(`/api/catalog/boxes/${boxId}/photos/${id}`);
  const { covers } = await (await adminApi.get('/api/public/branding')).json();
  for (const { id } of covers) await adminApi.delete(`/api/branding/covers/${id}`);
});
