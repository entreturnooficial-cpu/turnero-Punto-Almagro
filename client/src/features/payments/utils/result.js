import { machinesApi } from '../../machines/index.js';
import { paymentsApi } from '../api/payments.api.js';

/**
 * Lo que cambia en la vuelta de Mercado Pago según qué se pagó:
 *  - title y text: cuando se acreditó (n: cuántos turnos eran);
 *  - pending: si lo que no se pudo pagar todavía se puede pagar;
 *  - failed y closed: qué se dice si no se aprobó, y si además ya no se puede pagar;
 *  - again: pide otro link para lo mismo.
 */
const RESULT = {
  // Una reserva sin pagar, solo mientras está por venir.
  reserva: {
    title: (n) => (n > 1 ? `¡${n} turnos reservados!` : '¡Turno reservado!'),
    text: 'Te mandamos la confirmación por mail.',
    pending: (r) => r.status === 'pendiente_pago' && r.upcoming,
    failed:
      'Mercado Pago no aprobó el pago. El turno sigue guardado unos minutos: podés intentarlo de nuevo con otro medio.',
    closed: 'Mercado Pago no aprobó el pago y el turno ya se liberó. Podés elegir otro horario en la agenda.',
    again: (_checkout, r) => paymentsApi.checkoutForBooking(r.id),
  },
  // El saldo se puede pagar también después del turno.
  saldo: {
    title: () => '¡Saldo pagado!',
    text: 'Ya está todo abonado.',
    pending: (r) => r.status === 'confirmada' && r.balance > 0,
    failed: 'Mercado Pago no aprobó el pago del saldo. Podés intentarlo de nuevo.',
    closed: 'Mercado Pago no aprobó el pago, pero ese saldo ya no está pendiente: no tenés que pagarlo.',
    again: (_checkout, r) => paymentsApi.balance(r.id),
  },
  // La máquina no se suma al turno hasta que se paga: si no se aprueba, el turno queda como estaba.
  maquina: {
    title: () => '¡Máquina alquilada!',
    text: 'La sumamos a tu turno. Te mandamos el detalle por mail.',
    pending: (r) => r.status === 'confirmada',
    failed: 'Mercado Pago no aprobó el pago y la máquina no quedó alquilada. Tu turno sigue igual.',
    closed: 'Mercado Pago no aprobó el pago y la máquina no quedó alquilada.',
    again: ({ rental }, r) =>
      machinesApi.rent({ turnId: r.id, machineId: rental.machine, start: rental.start, end: rental.end }),
  },
};

export const resultFor = (checkout) => RESULT[checkout.kind] ?? RESULT.reserva;
