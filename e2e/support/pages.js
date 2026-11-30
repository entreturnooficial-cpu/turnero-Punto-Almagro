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
