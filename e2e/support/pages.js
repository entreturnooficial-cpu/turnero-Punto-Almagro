import { expect } from '@playwright/test';
import { shortRange } from '../../client/src/shared/utils/format.js';
import { cardHeading, fmtDate, fmtDateShort } from './data.js';

/**
 * Los horarios de un box para la inquilina, en un día (?dia= es lo que usa la app para recordarlo): elige el box en la
 * portada, como cualquiera.
 */
export async function openTenantAgenda(page, date, box = 'Box 1') {
  await page.goto(`/agenda?dia=${date}`);
  await page.getByRole('link', { name: `${box}: ver turnos` }).click();
  await expect(page.getByRole('heading', { level: 1, name: box })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(date) })).toBeVisible();
  await expect(page.getByRole('list', { name: box })).toBeVisible();
}

/** Agenda de la administradora en un día, con todos los boxes juntos. */
export async function openAdminAgenda(page, date) {
  await page.goto(`/admin/agenda?dia=${date}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Agenda de consultorios' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: fmtDate(date) })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Box 1' })).toBeVisible();
}

/** Día, Semana o Mes, arriba de la agenda. */
export const viewButton = (page, name) =>
  page.getByRole('group', { name: 'Vista' }).getByRole('button', { name });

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

/**
 * Muestra en Facturación una profesional por cada estado de su factura: acá ARCA está apagado y no hay facturas.
 * Solo cambia lo que ve esta página.
 */
export async function showInvoices(page) {
  const invoice = (status, more) => ({
    id: status,
    status,
    period: '2026-11',
    from: '2026-11-01',
    to: '2026-11-30',
    pointOfSale: 4,
    number: 12,
    notes: [],
    reservations: ['r1'],
    ...more,
  });
  const items = Array.from({ length: 8 }, (_, day) => ({
    date: `2026-11-${String(day * 3 + 2).padStart(2, '0')}`,
    space: 'Box 1',
    start: 480,
    end: 720,
    hours: 4,
    amount: 140000,
  }));
  const rows = [
    ['Maximiliano Fernández Etcheverry', {}],
    ['Diego Sosa', { missing: 'CUIT y domicilio fiscal' }],
    [
      'Sofía Medina',
      {
        invoice: invoice('rechazada', {
          notes: [{ codigo: 10015, mensaje: 'La CUIT del receptor no figura activa en el padrón de ARCA.' }],
        }),
      },
    ],
    ['Nicolás Herrera', { reservations: [], invoice: invoice('incierta') }],
    ['Carla Benítez', { reservations: [], invoice: invoice('emitida', { cae: '86471000000117' }) }],
    ['Valeria Paz', { amount: 400000, allAmount: 1120000, billed: [invoice('emitida', { id: 'otra' })] }],
  ].map(([name, more], index) => ({
    tenant: { id: String(index), name, cuit: '27123456780', ivaCondition: 'monotributo' },
    amount: 1120000,
    hours: 32,
    reservations: ['r2'],
    items,
    missing: null,
    invoice: null,
    billed: [],
    ...more,
  }));
  await page.route(/\/api\/invoices\?/, (route) => route.fulfill({ json: { mode: 'prueba', rows } }));
  return rows;
}

/** Tarjeta de una reserva en Mis reservas. */
export function reservationCard(page, box, date, start, end) {
  return page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: cardHeading(box, date, start, end) }) });
}

/** Su renglón en el historial de Mis reservas: al tocarlo se abre la tarjeta. */
export function historyRow(page, box, date, start, end) {
  const where = `${box} · ${shortRange(start, end)}`;
  return page.getByRole('button', { name: new RegExp(`^${fmtDateShort(date)}(/\\d\\d)? ${where}`) });
}

/** Abre «Alquilar» de una máquina y elige en qué turno se usa. Devuelve la ventana. */
export async function openRentMachine(page, machine, { box, date }) {
  await page.goto('/equipos');
  await page.getByRole('button', { name: `Alquilar ${machine}` }).click();
  const rent = dialog(page, `Alquilar ${machine}`);
  const turns = rent.getByLabel('¿En qué turno lo vas a usar?');
  await expect(turns).toBeVisible();
  // Con un solo turno ya viene elegido; con más, se busca por fecha y box.
  const option = turns.locator('option', { hasText: ` ${fmtDateShort(date).split(' ').at(-1)} · ${box} ·` });
  await turns.selectOption(await option.getAttribute('value'));
  return rent;
}

/** El diálogo abierto con ese título. */
export const dialog = (page, name) => page.getByRole('dialog', { name });

/** El área de avisos (toasts). */
export const toasts = (page) => page.locator('#toasts');
