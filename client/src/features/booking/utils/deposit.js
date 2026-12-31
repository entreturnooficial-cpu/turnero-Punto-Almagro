import { money } from '../../../shared/utils/format.js';

/**
 * Por qué esa reserva no se puede dejar con seña ('' si se puede). Son las reglas del servidor, para decirlo antes de
 * reservar:
 *  - depositFrom: desde cuántos turnos juntos (1 = siempre, null = nunca). asked: los que pidió, contando las semanas
 *    de un turno fijo que se saltean por estar ocupadas o cerradas. Uno solo es siempre un turno suelto.
 *  - maxBalances: cuántos turnos puede deber. Si la seña es para varios juntos, esos cuentan como uno.
 *  - depositCap: hasta qué monto, sumando lo que ya debe.
 * turns: los que se reservan; total: lo que sale cada uno; owed: lo que ya debe (reservations: owedSummary).
 */
export function whyNoDeposit(settings, { turns, asked = turns, total, owed }) {
  const { depositFrom = 1, maxBalances: limit, depositCap: cap } = settings;
  if (depositFrom === null) return 'Las reservas se pagan completas';
  if (depositFrom > 1 && turns === 1 && asked > 1) return 'Quedó un solo turno libre: se paga completo';
  if ((turns > 1 ? asked : turns) < depositFrom) return `Reservando ${depositFrom} turnos o más juntos`;

  const together = depositFrom > 1;
  const owing = together ? owed.bookings : owed.turns;
  const adding = together ? 1 : turns;
  if (limit === 0 && owing) return 'Primero terminá de pagar lo que tenés pendiente, en Mis reservas';
  if (limit === 0 && adding > 1) return 'Con seña se reserva un turno por vez: estos se pagan completos';
  if (limit && owing + adding > limit) {
    const noun = together ? ['reserva', 'reservas'] : ['turno', 'turnos'];
    const already = owing ? ` (ya tenés ${owing})` : '';
    return `Con seña podés tener hasta ${limit} ${noun[limit > 1 ? 1 : 0]} con saldo pendiente${already}: esta reserva se paga completa`;
  }

  if (cap === null || cap === undefined || owed.amount + total * turns <= cap) return '';
  return owed.amount
    ? `Con seña, lo que tenés sin terminar de pagar puede sumar hasta ${money(cap)} (ya tenés ${money(owed.amount)}): esta reserva se paga completa`
    : `Las reservas de más de ${money(cap)} se pagan completas`;
}
