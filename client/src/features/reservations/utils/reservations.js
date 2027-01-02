import {
  daysBetween,
  fmtDate,
  isPast,
  localNow,
  minToStr,
  money,
  range,
} from '../../../shared/utils/format.js';

/** La regla le habla a quien canceló («Cancelás con…»): a la administradora se le cuenta, igual que en su mail. */
export const ruleForAdmin = (rule) =>
  rule
    .replace(/^Cancelás\b/, 'Canceló')
    .replace('y pagaste el total', 'y había pagado el total')
    .replace('no habías abonado', 'no había abonado');

/** Una reserva que todavía ocupa el turno (la que espera el pago, solo mientras dura la retención). */
export function isActive(r, now = Date.now()) {
  if (r.status === 'confirmada') return true;
  return r.status === 'pendiente_pago' && new Date(r.holdUntil).getTime() > now;
}

/**
 * Las reservas que todavía no se terminaron de pagar: las confirmadas con saldo y las señadas que esperan el pago
 * (mientras dura la retención). Es lo que cuenta el tope de turnos con saldo, igual que el servidor.
 * turns: cuántos turnos son; bookings: lo mismo, contando como uno los que se reservaron juntos; overdue: si alguno ya pasó.
 */
export function owedSummary(list, now = Date.now()) {
  const owing = list.filter(
    (r) =>
      (r.status === 'confirmada' && r.paid < r.total) ||
      (r.status === 'pendiente_pago' && r.payType === 'sena' && (!r.holdUntil || isActive(r, now))),
  );
  return {
    turns: owing.length,
    bookings: new Set(owing.map((r) => r.groupId ?? r.id)).size,
    overdue: owing.some((r) => r.fulfilled),
  };
}

/** Estado para la etiqueta: suma "cumplida" y "venció el plazo de pago". */
export function statusKey(r, now = Date.now()) {
  if (r.fulfilled) return 'cumplida';
  if (r.status === 'pendiente_pago' && !isActive(r, now)) return 'vencida';
  return r.status;
}

/** Arriba de todo hasta que termina el turno, también mientras está en curso. La que espera el pago, mientras dure el plazo. */
const isCurrent = (r, now) => isActive(r, now) && (r.status === 'pendiente_pago' || !isPast(r.date, r.end));

/**
 * Próximas (activas que no terminaron), owing (las que ya pasaron y todavía deben el saldo, la más vieja
 * primero) e historial (el resto, lo más nuevo primero).
 */
export function splitReservations(list, now = Date.now()) {
  const upcoming = list
    .filter((r) => isCurrent(r, now))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const owing = list
    .filter((r) => r.status === 'confirmada' && r.balance > 0 && !upcoming.includes(r))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const rest = list
    .filter((r) => !upcoming.includes(r) && !owing.includes(r))
    .sort((a, b) => b.date.localeCompare(a.date) || b.start - a.start);
  return { upcoming, owing, rest };
}

/** Desde qué fecha se cuenta la anticipación para cambiarlo de día: la que tenía, si se lo adelantó la administración. */
export const noticeOf = (r) => (r.noticeFrom?.date ? r.noticeFrom : r);

/**
 * Los cambios de día de un turno: cuántos le quedan (left), hasta cuántos días antes se puede (days) y si ya es tarde
 * (late). Las mismas reglas que la API.
 */
export function moveRules(r, settings) {
  const { rescheduleMax: max = 0, rescheduleDaysBefore: days = 0 } = settings ?? {};
  const now = localNow();
  const { date, start } = noticeOf(r);
  return {
    left: Math.max(0, max - (r.rescheduleCount ?? 0)),
    days,
    late: daysBetween(now.date, date) + (start - now.min) / 1440 < days,
  };
}

/** Por dónde se pagó, o por dónde volvió la plata. */
export const METHOD = { mp: 'Mercado Pago', efectivo: 'Efectivo' };
const KIND = { sena: 'Seña', total: 'Pago total', saldo: 'Saldo' };
/** Sin los anulados: los de un turno que se cargó por error y se sacó. */
const paymentsOf = (r) => (r.payments ?? []).filter((p) => p.status !== 'anulado');

/**
 * Lo que se pagó del turno y por dónde: "Seña · Mercado Pago", "Seña $30.000 · Mercado Pago + Saldo $30.000 · Efectivo".
 * Sale de los pagos, no de cómo se cargó: la que cargó la administración sin cobrar se puede pagar después por Mercado
 * Pago. Los equipos alquilados van en su renglón. Si todavía no pagó, dice cómo lo va a hacer.
 */
export function payLabel(r) {
  const by = r.byAdmin ? ' · cargada por la administración' : '';
  const paid = paymentsOf(r).filter((p) => KIND[p.kind]);
  if (paid.length > 1)
    return paid.map((p) => `${KIND[p.kind]} ${money(p.amount)} · ${METHOD[p.method]}`).join(' + ') + by;
  if (!paid.length && r.byAdmin && (r.paid === 0 || r.payments?.length))
    return `Cargada por la administración${r.status === 'cancelada' ? '' : ' · a cobrar'}`;
  const { kind, method } = paid[0] ?? { kind: r.payType, method: r.method };
  // Un saldo solo es el turno entero, pagado de una vez.
  return `${kind === 'sena' ? KIND.sena : KIND.total} · ${METHOD[method] ?? method}${by}`;
}

/**
 * Si cancela la administradora, por dónde vuelve lo que pagó: mp vuelve solo y cash (lo que cobró ella en efectivo) lo
 * tiene que devolver en mano. exact: si no se devolvió nada antes, esos montos son los que se van a devolver.
 */
export function refundParts(r) {
  const sum = (method) =>
    paymentsOf(r)
      .filter((p) => p.method === method)
      .reduce((total, p) => total + p.amount, 0);
  const [mp, cash] = [sum('mp'), sum('efectivo')];
  return { mp, cash, exact: mp + cash === r.paid };
}

/** "Box 1 · Martes 25 de noviembre · 08:00 a 12:00" */
export const reservationText = (r) =>
  `${r.box?.name ?? 'Consultorio'} · ${fmtDate(r.date)} · ${range(r.start, r.end)}`;

/** Link para agregar el turno al Google Calendar de la inquilina. */
export function gcalUrl(r) {
  const stamp = (min) => `${r.date.replace(/-/g, '')}T${minToStr(min).replace(':', '')}00`;
  const box = r.box?.name ?? 'Consultorio';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Turno ${box} · Punto Almagro`,
    dates: `${stamp(r.start)}/${stamp(r.end)}`,
    ctz: 'America/Argentina/Buenos_Aires',
    details: `Reserva de ${box}. Recordá dejar el espacio limpio y ordenado al terminar.`,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}
