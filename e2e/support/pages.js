import { expect } from '@playwright/test';
import { cardHeading, fmtDate } from './data.js';

/** Agenda de la inquilina en un día (?dia= es lo que usa la app para recordar el día). */
export async function openTenantAgenda(page, date) {
  await page.goto(`/agenda?dia=${date}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Reservá tu box' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(date) })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Box 1' })).toBeVisible();
}

/** Agenda de la administradora en un día. */
export async function openAdminAgenda(page, date) {
  await page.goto(`/admin/agenda?dia=${date}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda de boxes' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(date) })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Box 1' })).toBeVisible();
}

/**
 * Cambia cómo se llaman los boxes solo en esta página: en la base siguen siendo Box 1, 2 y 3, que usan las otras pruebas.
 *   await renameBoxes(page, { 'Box 1': 'Consultorio 1' });
 */
export async function renameBoxes(page, names) {
  await page.route(/\/api\/(agenda|stats)(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/Box [123]/g, (name) => names[name] ?? name);
    await route.fulfill({ response, body });
  });
}

/** Tarjeta de una reserva en Mis reservas. */
export function reservationCard(page, box, date, start, end) {
  return page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: cardHeading(box, date, start, end) }) });
}

/** El diálogo abierto con ese título. */
export const dialog = (page, name) => page.getByRole('dialog', { name });

/** El área de avisos (toasts). */
export const toasts = (page) => page.locator('#toasts');
