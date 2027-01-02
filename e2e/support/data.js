/* global Buffer */
import { expect } from '@playwright/test';
import {
  addDays,
  fmtDate,
  fmtDateShort,
  range,
  shortRange,
  startOfWeek,
  today,
} from '../../client/src/shared/utils/format.js';

/*
 * Preparar datos por la API real (como la administradora) y armar los textos que muestra la UI.
 * Las fechas son 'AAAA-MM-DD' y las horas, minutos desde las 00:00 (igual que la app).
 */

export const H = (h) => h * 60;

/** Busca el id de un inquilino por mail y el de un box por nombre. */
export async function ids(adminApi, { email, box }) {
  const out = {};
  if (email) {
    const res = await adminApi.get('/api/users');
    expect(res.ok()).toBeTruthy();
    out.tenantId = (await res.json()).users.find((u) => u.email === email)?.id;
    expect(out.tenantId, `inquilino ${email}`).toBeTruthy();
  }
  if (box) {
    const res = await adminApi.get('/api/boxes');
    expect(res.ok()).toBeTruthy();
    out.boxId = (await res.json()).boxes.find((b) => b.name === box)?.id;
    expect(out.boxId, `box ${box}`).toBeTruthy();
  }
  return out;
}

/** Reserva cargada por la administradora (cobrada en efectivo) para un inquilino. */
export async function adminBook(adminApi, { email, box, date, start, end, charge = 'total' }) {
  const { tenantId, boxId } = await ids(adminApi, { email, box });
  const res = await adminApi.post('/api/bookings/admin', {
    data: { tenantId, boxId, date, start, end, charge, method: 'efectivo' },
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).reservation;
}

/** Un turno de ese box que ya pasó y que nadie usó, de una semana de hace weeksAgo: { date, start, end }. */
export async function emptyPastSlot(adminApi, { box, weeksAgo }) {
  const { boxId } = await ids(adminApi, { box });
  const from = addDays(startOfWeek(today()), -7 * weeksAgo);
  const res = await adminApi.get(`/api/agenda?from=${from}&to=${addDays(from, 6)}`);
  expect(res.ok(), await res.text()).toBeTruthy();
  for (const { date, boxes } of (await res.json()).days) {
    const slot = boxes[boxId].find((it) => it.kind === 'libre' && it.past);
    if (slot) return { date, start: slot.start, end: slot.end };
  }
  throw new Error(`En la semana del ${from}, el ${box} no tiene ningún turno vacío`);
}

/** Bloqueo ("lo uso yo") cargado por la API. */
export async function addBlock(adminApi, { box, date, start, end, note }) {
  const { boxId } = await ids(adminApi, { box });
  const res = await adminApi.post('/api/agenda/blocks', {
    data: { boxId, date, start, end, ...(note && { note }) },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return res.json();
}

/** "Box 1 · Lunes 14 de diciembre · 08:00 a 12:00" (como reservationText de la app). */
export const reservationText = (box, date, start, end) => `${box} · ${fmtDate(date)} · ${range(start, end)}`;

/** Título accesible de una tarjeta de Mis reservas: "Lunes 14 de diciembre · Box 1 · 8 a 12 h". */
export const cardHeading = (box, date, start, end) => `${fmtDate(date)} · ${box} · ${shortRange(start, end)}`;

export { addDays, fmtDate, fmtDateShort, range, shortRange };

/** PNG válido de 1×1 (la API reconoce el tipo por el contenido, no por el nombre). */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
