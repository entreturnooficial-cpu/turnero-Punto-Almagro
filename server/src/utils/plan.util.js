import { TRIAL_DAYS } from './constants/plan.constants.js';
import { AppError } from '../handlers/errors/custom-error.js';
import { addDays, daysBetween } from './time.util.js';

/*
 * El plan de un consultorio (site.plan). Todo sale de una fecha, `until`: el último día que tiene cubierto, por la prueba o por
 * lo que pagó. Ese día todavía cuenta. Sin plan no se le cobra: son los consultorios que da de alta Entreturno.
 */

export const newTrial = (today) => ({ until: addDays(today, TRIAL_DAYS), paid: false });

/**
 * Cómo está hoy:
 *   sin_cargo  no se le cobra
 *   prueba     en los días de prueba
 *   al_dia     pagó
 *   pausado    se terminó: no toma reservas nuevas. No se borra nada, y las reservas hechas siguen en pie.
 */
export function planState(plan, today) {
  if (!plan?.until) return { state: 'sin_cargo' };
  const daysLeft = daysBetween(today, plan.until);
  const state = daysLeft < 0 ? 'pausado' : plan.paid ? 'al_dia' : 'prueba';
  return { state, until: plan.until, paid: Boolean(plan.paid), daysLeft: Math.max(0, daysLeft) };
}

/** Frena una reserva nueva si al consultorio se le terminó el plan. */
export function assertTakesBookings(site, today, isAdmin) {
  if (planState(site.plan, today).state !== 'pausado') return;
  throw new AppError(
    409,
    'PLAN_TERMINADO',
    isAdmin
      ? 'Se terminó tu prueba: para volver a tomar reservas, elegí un plan en Ajustes.'
      : 'Por ahora no se están tomando reservas nuevas. Comunicate con la administración.',
  );
}
