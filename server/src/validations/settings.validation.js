import { z } from 'zod';
import { SLOT_HOURS_OPTIONS, PAY_WINDOW_OPTIONS } from '../utils/constants/settings.constants.js';
import { MAX_DATES } from '../utils/constants/reservation.constants.js';
import { isValidCuit } from '../utils/cuit.util.js';
import { isoDate } from './common.validation.js';

const minutes = (label) =>
  z
    .number({ error: `${label}: ingresá una hora válida.` })
    .int()
    .min(0)
    .max(24 * 60)
    .refine((m) => m % 30 === 0, `${label}: usá horas en punto o y media.`);
const pct = (label) =>
  z
    .number({ error: `${label}: ingresá un número.` })
    .min(0)
    .max(100, `${label}: máximo 100 %.`);

const dates = z
  .array(isoDate)
  .max(400, 'Son demasiadas fechas.')
  .transform((d) => [...new Set(d)].sort());

export const settingsPatchBody = z
  .object({
    pricePerHour: z.number({ error: 'Ingresá el precio por hora.' }).int().min(0).max(10_000_000),
    slotHours: z.number().refine((h) => SLOT_HOURS_OPTIONS.includes(h), {
      message: 'La duración del turno tiene que ser de 1, 2, 3, 4 o 6 horas.',
    }),
    openMin: minutes('Apertura'),
    closeMin: minutes('Cierre'),
    openDays: z
      .array(z.number().int().min(0).max(6))
      .min(1, 'Elegí al menos un día de atención.')
      .transform((d) => [...new Set(d)].sort()),
    openHolidays: dates,
    closedDates: dates,
    depositPct: pct('Seña'),
    cancelDays: z.number().int().min(0).max(60),
    lateRefundPct: pct('Devolución tardía'),
    terms: z.string().trim().min(1, 'Los términos no pueden quedar vacíos.').max(10_000),
    bookingWeeksAhead: z.number().int().min(1, 'Elegí al menos una semana.').max(52),
    payWindowMin: z.number().refine((m) => PAY_WINDOW_OPTIONS.includes(m), {
      message: 'El plazo para pagar tiene que ser de 10, 15, 30 o 60 minutos.',
    }),
    maxBalances: z.number().int().min(0).max(20).nullable(),
    depositCap: z
      .number({ error: 'Ingresá hasta qué monto se puede pagar con seña.' })
      .int('El monto hasta el que se paga con seña va sin centavos.')
      .min(0, 'El monto hasta el que se paga con seña no puede ser negativo.')
      .max(100_000_000)
      .nullable(),
    depositFrom: z
      .number({ error: 'Elegí desde cuántos turnos juntos se puede dejar seña.' })
      .int('Los turnos para dejar seña van en números enteros.')
      .min(1, 'Elegí desde cuántos turnos juntos se puede dejar seña.')
      .max(MAX_DATES, `Se reservan hasta ${MAX_DATES} turnos juntos.`)
      .nullable(),
    depositNonRefundable: z.boolean(),
    rescheduleMax: z.number().int().min(0).max(5),
    rescheduleDaysBefore: z.number().int().min(0).max(60),
    machineMinHours: z
      .number({ error: 'Elegí el mínimo de horas para alquilar un equipo.' })
      .int('El mínimo para alquilar un equipo va en horas enteras.')
      .min(1, 'Un equipo se alquila por una hora como mínimo.')
      .max(12),
    machinesMove: z.boolean(),
    privacyText: z.string().trim().min(50, 'El aviso de datos personales es demasiado corto.').max(20_000),
    billing: z
      .object({
        cuit: z
          .string()
          .trim()
          .refine(
            (c) => c === '' || isValidCuit(c),
            'Revisá la CUIT del consultorio: el último número no coincide.',
          ),
        businessName: z.string().trim().max(120),
        address: z.string().trim().max(200),
        pointOfSale: z.number().int().min(1).max(99998).nullable(),
        // Ya no se usan ni se guardan: se aceptan para que una pestaña abierta con la versión
        // anterior pueda guardar los Ajustes igual.
        grossIncome: z.string().trim().max(40),
        activityStart: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
      })
      .partial()
      .strict(),
  })
  .partial()
  .strict();
