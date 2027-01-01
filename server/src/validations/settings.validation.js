import { z } from 'zod';
import { SLOT_HOURS_OPTIONS, PAY_WINDOW_OPTIONS } from '../utils/constants/settings.constants.js';
import { MAX_DATES } from '../utils/constants/reservation.constants.js';
import { isValidCuit } from '../utils/cuit.util.js';
import { daysBetween } from '../utils/time.util.js';
import { waNumber } from '../utils/whatsapp.util.js';
import { emailField, isoDate } from './common.validation.js';

const minutes = (label) =>
  z
    .number({ error: `${label}: ingresá una hora válida.` })
    .int()
    .min(0)
    .max(24 * 60)
    .refine((m) => m % 30 === 0, `${label}: usá horas en punto o y media.`);
const pct = (label) =>
  z
    .number({ error: `${label}: ingresá un número de 0 a 100.` })
    .min(0)
    .max(100);
/** Un número entero con sus topes. Si está mal, dice de qué campo se trata. */
const whole = (label, min, max) =>
  z
    .number({ error: `${label}: ingresá un número entero de ${min} a ${max}.` })
    .int()
    .min(min)
    .max(max);

const dates = z
  .array(isoDate)
  .max(400, 'Son demasiadas fechas.')
  .transform((d) => [...new Set(d)].sort());

const MAX_CLOSED = 200; // días seguidos: alcanza para una licencia, y frena un año mal puesto

/** Unos días cerrados y el cartel que leen las profesionales, en un solo renglón ('' = ninguno). */
export const closureBody = z
  .object({
    from: isoDate,
    to: isoDate,
    message: z
      .string()
      .transform((text) => text.replace(/\s+/g, ' ').trim())
      .pipe(z.string().max(120, 'Acortá el cartel: entran hasta 120 letras.'))
      .default(''),
  })
  .strict()
  .refine((x) => x.to >= x.from, {
    message: 'El último día tiene que ser el mismo que el primero o uno posterior.',
    path: ['to'],
  })
  .refine((x) => daysBetween(x.from, x.to) < MAX_CLOSED, {
    message: `Revisá las fechas: se cierran hasta ${MAX_CLOSED} días seguidos.`,
    path: ['to'],
  });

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
    cancelDays: whole('Anticipación para devolución total (días)', 0, 60),
    lateRefundPct: pct('Devolución si pagó el total y cancela tarde'),
    terms: z
      .string({ error: 'Los términos no pueden quedar vacíos.' })
      .trim()
      .min(1)
      .max(10_000, 'Los términos son demasiado largos: entran hasta 10.000 letras.'),
    bookingWeeksAhead: whole('Se puede reservar hasta (semanas)', 1, 52),
    payWindowMin: z.number().refine((m) => PAY_WINDOW_OPTIONS.includes(m), {
      message: 'El plazo para pagar tiene que ser de 10, 15, 30 o 60 minutos.',
    }),
    maxBalances: whole('Turnos con saldo pendiente', 0, 20).nullable(),
    // El tope de la seña ya no se usa ni se guarda: se acepta para que una pestaña abierta con la versión anterior
    // pueda guardar los Ajustes igual.
    depositCap: z.number().nullable(),
    depositFrom: z
      .number({ error: 'Elegí desde cuántos turnos juntos se puede dejar seña.' })
      .int('Los turnos para dejar seña van en números enteros.')
      .min(1, 'Elegí desde cuántos turnos juntos se puede dejar seña.')
      .max(MAX_DATES, `Se reservan hasta ${MAX_DATES} turnos juntos.`)
      .nullable(),
    depositNonRefundable: z.boolean(),
    rescheduleMax: whole('Cambios de día por turno', 0, 5),
    rescheduleDaysBefore: whole('Cambiar de día hasta (días antes)', 0, 60),
    machineMinHours: z
      .number({ error: 'Elegí el mínimo de horas para alquilar un equipo.' })
      .int('El mínimo para alquilar un equipo va en horas enteras.')
      .min(1, 'Un equipo se alquila por una hora como mínimo.')
      .max(12),
    machinesMove: z.boolean(),
    whatsapp: z
      .string()
      .trim()
      .max(40, 'En el WhatsApp va solo el número, por ejemplo 11 2345-6789.')
      .refine(
        (n) => n === '' || waNumber(n),
        'Revisá el WhatsApp: escribilo con el código de área, por ejemplo 11 2345-6789.',
      ),
    contactEmail: z
      .literal('')
      .or(emailField('Revisá el mail donde te llegan las respuestas: parece incompleto.')),
    privacyText: z
      .string()
      .trim()
      .min(50, 'El aviso de datos personales es demasiado corto.')
      .max(20_000, 'El aviso de datos personales es demasiado largo: entran hasta 20.000 letras.'),
    billing: z
      .object({
        cuit: z
          .string()
          .trim()
          .refine(
            (c) => c === '' || isValidCuit(c),
            'Revisá la CUIT del consultorio: el último número no coincide.',
          ),
        businessName: z.string().trim().max(120, 'Acortá la razón social: entran hasta 120 letras.'),
        address: z.string().trim().max(200, 'Acortá el domicilio comercial: entran hasta 200 letras.'),
        pointOfSale: whole('Punto de venta (web services)', 1, 99998).nullable(),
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
