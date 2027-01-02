import { fmtTime, money } from '../../../shared/utils/format.js';
import { machinesApi } from '../../machines/index.js';
import { paymentsApi } from '../api/payments.api.js';

const isConfirmed = (r) => r.status === 'confirmada';
const isCancelled = (r) => r.status === 'cancelada';
/** Espera el pago, o se le venció el plazo para pagar. */
const isUnpaid = (r) => ['pendiente_pago', 'vencida'].includes(r.status);
const isHeld = (r, now) => r.status === 'pendiente_pago' && Date.parse(r.holdUntil) > now;

/** El servidor anota cuándo tomó el pago y cuándo terminó de aplicarlo (los de antes no traen ninguna de las dos). */
const isSettled = ({ takenAt, settledAt }) => !takenAt || Boolean(settledAt);
/** ¿Ya tiene alquilada esa máquina, a esas horas? */
const hasRental = (r, { machine, start, end }) =>
  (r.machines ?? []).some((m) => m.machine === machine && m.start === start && m.end === end);

const BACK = 'Te lo devolvemos entero por Mercado Pago; puede tardar unos días en verse.';
const ALREADY = { kind: 'ok', text: 'No hace falta pagarlo de nuevo.' };
const CANCELLED = {
  kind: 'warn',
  title: 'Esa reserva está cancelada',
  text: 'No la tenés que pagar. Si el pago se llega a aprobar, te lo devolvemos entero.',
};
const bookedTitle = (n) =>
  n > 1 ? 'Esos turnos ya están pagados y confirmados' : 'Ese turno ya está pagado y confirmado';

/**
 * Lo que cambia en la vuelta de Mercado Pago según qué se pagó:
 *  - title y text: cuando se acreditó (rs: los turnos que siguen en pie);
 *  - applied: si lo que se acreditó ya pasó a la reserva (son segundos, salvo que el servidor se haya cortado justo);
 *  - pending: si lo que no se pudo pagar todavía se puede pagar;
 *  - failed: qué se dice si no se aprobó y se puede probar de nuevo;
 *  - closed: cómo está cuando ya no hay nada que pagar (null si solo se venció el plazo);
 *  - again: pide otro link para lo mismo.
 */
const RESULT = {
  // Una reserva sin pagar, mientras dure el plazo: también si el turno acaba de empezar.
  reserva: {
    title: (rs) => (rs.length > 1 ? `¡${rs.length} turnos reservados!` : '¡Turno reservado!'),
    text: () => 'Te mandamos la confirmación por mail.',
    applied: (_checkout, rs) => !rs.some(isUnpaid),
    pending: (r, _checkout, now) => isHeld(r, now),
    failed: (rs) =>
      `Mercado Pago no aprobó el pago. ${rs.length > 1 ? 'Los turnos siguen guardados' : 'El turno sigue guardado'} hasta las ${fmtTime(rs[0].holdUntil)}: podés intentarlo de nuevo con otro medio.`,
    closed: (rs) => (rs.every(isConfirmed) ? { ...ALREADY, title: bookedTitle(rs.length) } : null),
    again: (_checkout, r) => paymentsApi.checkoutForBooking(r.id),
  },
  // El saldo se puede pagar también después del turno.
  saldo: {
    // Si mientras pagaba el turno pasó a salir más, todavía le falta la diferencia.
    title: ([r]) => (r?.balance > 0 ? '¡Recibimos tu pago!' : '¡Saldo pagado!'),
    text: ([r]) =>
      r?.balance > 0
        ? `Todavía quedan ${money(r.balance)} por pagar: el precio del turno cambió.`
        : 'Ya está todo abonado.',
    applied: isSettled,
    pending: (r) => isConfirmed(r) && r.balance > 0,
    failed: () => 'Mercado Pago no aprobó el pago del saldo. Podés intentarlo de nuevo.',
    closed: () => ({ ...ALREADY, title: 'Ese saldo ya está pagado' }),
    again: (_checkout, r) => paymentsApi.balance(r.id),
  },
  // La máquina no se suma al turno hasta que se paga: si no se aprueba, el turno queda como estaba.
  maquina: {
    title: () => '¡Equipo alquilado!',
    text: () => 'Lo sumamos a tu turno. Te mandamos el detalle por mail.',
    applied: isSettled,
    pending: (r, { rental }) => isConfirmed(r) && !hasRental(r, rental),
    failed: () => 'Mercado Pago no aprobó el pago y el equipo no quedó alquilado. Tu turno sigue igual.',
    closed: () => ({ ...ALREADY, title: 'Ese equipo ya está alquilado' }),
    again: ({ rental }, r) =>
      machinesApi.rent({ turnId: r.id, machineId: rental.machine, start: rental.start, end: rental.end }),
  },
};

export const resultFor = (checkout) => RESULT[checkout.kind] ?? RESULT.reserva;

/** Un pago que iba a confirmar una reserva y se devuelve: ya la había pagado, la canceló, o llegó tarde. */
function returnedBooking({ amount }, rs) {
  const many = rs.length > 1;
  const got = `Recibimos tu pago de ${money(amount)}, pero`;
  if (rs.every(isConfirmed))
    return {
      kind: 'ok',
      title: bookedTitle(rs.length),
      text: `Este pago de ${money(amount)} estaba repetido. ${BACK}`,
    };
  if (!rs.some(isCancelled))
    return {
      kind: 'warn',
      title: 'El pago llegó tarde',
      text: `${got} llegó después de que venciera el tiempo para pagar y ${many ? 'alguno de los turnos' : 'el turno'} ya no estaba disponible. Te vamos a devolver el total; puede tardar unos días en verse.`,
    };
  const all = many ? 'esas reservas ya estaban canceladas' : 'esa reserva ya estaba cancelada';
  const what = rs.every(isCancelled) ? all : 'uno de esos turnos ya estaba cancelado';
  return { kind: 'warn', title: 'Te devolvemos este pago', text: `${got} ${what}. ${BACK}` };
}

/** Lo mismo, con un saldo: se canceló, cambió el precio del turno o ya estaba pagado. */
function returnedBalance({ amount }, r) {
  const got = `Recibimos tu pago de ${money(amount)}, pero`;
  const why = !isConfirmed(r)
    ? `ya no hacía falta: ${r.late ? 'ese turno se había anotado por error' : 'esa reserva ya estaba cancelada'}`
    : r.balance > 0
      ? 'el precio de ese turno cambió mientras pagabas'
      : 'ya no hacía falta: el saldo de ese turno ya estaba pagado';
  const owes =
    isConfirmed(r) && r.balance > 0
      ? ` Ahora el saldo es de ${money(r.balance)}: lo podés pagar en Mis reservas.`
      : '';
  return { kind: 'warn', title: 'Te devolvemos este pago', text: `${got} ${why}. ${BACK}${owes}` };
}

const NOT_APPROVED = ['rejected', 'cancelled', 'failure', 'null'];

/**
 * En qué está un pago. Mira cómo está la reserva ahora: mientras tanto se pudo pagar con otro link, vencer, cancelar o
 * cambiar de precio. mpStatus: con qué volvió de Mercado Pago.
 *  - over: cómo terminó, si no es «se acreditó»: { kind, title, text };
 *  - failed: no se aprobó;
 *  - payable: los turnos que todavía se pueden pagar (sin los que canceló), o null;
 *  - waiting: falta que Mercado Pago lo confirme, o que lo que se cobró pase a la reserva.
 */
export function progressOf({ checkout, reservations: rs }, mpStatus, now = Date.now()) {
  const result = resultFor(checkout);
  if (!rs.length) return { over: null, waiting: false };
  if (checkout.status === 'sin_turno') return { over: returnedBooking(checkout, rs) };
  if (checkout.status === 'saldo_de_mas') return { over: returnedBalance(checkout, rs[0]) };
  const left = rs.filter((r) => !isCancelled(r));
  if (checkout.status === 'aprobado') {
    if (left.length) return { over: null, waiting: !result.applied(checkout, rs) };
    const text = 'La habías pagado. En Mis reservas está cuánto se devuelve.';
    return { over: { kind: 'warn', title: 'Esa reserva se canceló', text } };
  }
  if (checkout.status !== 'abierto') return { over: null, waiting: false };
  if (!left.length) return { over: CANCELLED };
  const payable = left.every((r) => result.pending(r, checkout, now)) ? left : null;
  const over = payable ? null : result.closed(left);
  const failed = NOT_APPROVED.includes(mpStatus) || checkout.lastPaymentStatus === 'rejected';
  return { over, failed, payable, waiting: !over && !failed };
}

/** No se aprobó y el plazo para pagar se venció. */
export const expiredText = (rs) =>
  rs.length > 1
    ? 'Se venció el tiempo para pagar y los turnos se liberaron. Si siguen libres, los podés reservar de nuevo desde la agenda.'
    : 'Se venció el tiempo para pagar y el turno se liberó. Si sigue libre, lo podés reservar de nuevo desde la agenda.';

/** Mientras Mercado Pago no lo aprueba: hasta cuándo está guardado el turno, y qué pasa si se aprueba después. */
export function holdText(rs, now) {
  const unpaid = rs.filter(isUnpaid);
  if (!unpaid.length) return '';
  const many = unpaid.length > 1;
  const until = unpaid.every((r) => isHeld(r, now))
    ? `${many ? 'Los turnos están guardados' : 'El turno está guardado'} hasta las ${fmtTime(unpaid[0].holdUntil)}. Si el pago se acredita después`
    : 'El plazo para pagar ya se venció. Si el pago se acredita';
  return `${until} y ${many ? 'siguen libres, son tuyos' : 'sigue libre, es tuyo'} igual; si no, te lo devolvemos entero.`;
}
