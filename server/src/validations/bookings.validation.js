import { z } from 'zod';
import { objectId, isoDate, minute, endAfterStart } from './common.validation.js';
import { RESERVATION_STATUS, PAY_TYPES, MAX_DATES } from '../utils/constants/reservation.constants.js';

export const bookBody = z
  .object({
    boxId: objectId,
    dates: z
      .array(isoDate, { error: 'Elegí al menos una fecha.' })
      .min(1, 'Elegí al menos una fecha.')
      .max(MAX_DATES, `Podés reservar hasta ${MAX_DATES} turnos juntos.`)
      .refine((d) => new Set(d).size === d.length, 'Hay fechas repetidas.'),
    start: minute,
    end: minute,
    payType: z.enum(PAY_TYPES, { error: 'Elegí si pagás la seña o el total.' }),
    // Solo Mercado Pago (se acepta el campo por compatibilidad).
    method: z.literal('mp', { error: 'Las reservas se pagan por Mercado Pago.' }).default('mp'),
    acceptTerms: z.literal(true, { error: 'Tenés que aceptar los términos y condiciones para reservar.' }),
    termsVersion: z.number().int().min(1),
    service: z.string().trim().max(120, 'Contá en pocas palabras qué vas a hacer.').optional(),
    machineIds: z.array(objectId).max(10).optional(),
    // Lo que se le mostró que sale cada turno, y su seña: si ya no es eso, no se reserva.
    total: z.number().min(0).optional(),
    deposit: z.number().min(0).optional(),
  })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);

export const adminBookBody = z
  .object({
    tenantId: objectId,
    boxId: objectId,
    date: isoDate,
    start: minute,
    end: minute,
    charge: z.enum(['total', 'sena', 'nada'], { error: 'Indicá si cobraste el total, la seña o nada.' }),
    // Lo que cobró la administradora en persona.
    method: z.literal('efectivo').default('efectivo'),
    service: z.string().trim().max(120).optional(),
    late: z.boolean().optional(), // para cargar uno que ya empezó o ya pasó
    // Lo que se le mostró que sale, y la seña: si ya no es eso, no se carga (sin esto, se carga igual).
    total: z.number().min(0).optional(),
    deposit: z.number().min(0).optional(),
  })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);

/** refund: cuánto se le mostró que se devuelve. Si ya no es eso, no se cancela (sin esto, se cancela igual). */
export const cancelBody = z.object({ refund: z.number().min(0).optional() }).strict();

/** Alquilar una máquina por horas dentro de un turno. */
export const rentMachineBody = z
  .object({ machineId: objectId, start: minute, end: minute })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);

/** Una máquina alquilada de un turno: cuál, y desde qué hora (la misma se puede alquilar dos veces en un turno). */
export const machineParams = z.object({ id: objectId, machineId: objectId });
export const rentalStartQuery = z.object({ start: z.coerce.number().pipe(minute) });
export const rentalStartBody = z.object({ start: minute }).strict();

export const rescheduleBody = z
  .object({
    boxId: objectId,
    date: isoDate,
    start: minute,
    end: minute,
    // Solo la administradora, al pasarlo a otro box: el precio nuevo que vio y eligió. Sin esto, queda el que tenía.
    newTotal: z.number().min(0).optional(),
    // Solo la administradora, al pasarlo a otro box: lo pidió la profesional. Sin esto fue por un imprevisto
    // y a la profesional se le pregunta si le sirve.
    requested: z.boolean().optional(),
  })
  .strict()
  .refine((b) => b.end > b.start, endAfterStart);

/** Confirmar el cambio de box que vio: `at` es cuándo se hizo, por si la administradora lo volvió a mover. */
export const confirmBoxChangeBody = z.object({ at: z.iso.datetime() }).strict();

export const listBookingsQuery = z.object({
  status: z.enum(RESERVATION_STATUS).optional(),
  boxId: objectId.optional(),
  tenantId: objectId.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
