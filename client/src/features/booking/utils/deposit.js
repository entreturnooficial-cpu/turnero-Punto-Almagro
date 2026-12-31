const PAY_FIRST = 'Primero terminá de pagar lo que tenés pendiente, en Mis reservas';

/**
 * Por qué no puede reservar nada más, ni pagándolo entero ('' si puede). Son las reglas del servidor: con tope de saldos,
 * si debe el de un turno que ya pasó; y con «hasta pagar no reserva otro» (maxBalances en 0), si debe cualquiera.
 */
export function whyNoBooking({ maxBalances: limit }, owed) {
  if (limit === null || limit === undefined) return '';
  if (owed.overdue) return 'Primero pagá el saldo del turno que ya pasó, en Mis reservas';
  return limit === 0 && owed.turns ? PAY_FIRST : '';
}

/**
 * Por qué esa reserva no se puede dejar con seña ('' si se puede). Son las reglas del servidor, para decirlo antes de
 * reservar:
 *  - depositFrom: desde cuántos turnos juntos (1 = siempre, null = nunca). asked: los que pidió, contando las semanas
 *    de un turno fijo que se saltean por estar ocupadas o cerradas. Uno solo es siempre un turno suelto.
 *  - maxBalances: cuántos turnos puede deber. Si la seña es para varios juntos, esos cuentan como uno.
 * turns: los que se reservan; owed: cuántos ya debe (reservations: owedSummary).
 */
export function whyNoDeposit(settings, { turns, asked = turns, owed }) {
  const { depositFrom = 1, maxBalances: limit } = settings;
  if (depositFrom === null) return 'Las reservas se pagan completas';
  if (depositFrom > 1 && turns === 1 && asked > 1) return 'Queda un solo turno: se paga completo';
  if ((turns > 1 ? asked : turns) < depositFrom) return `Reservando ${depositFrom} turnos o más juntos`;

  const together = depositFrom > 1;
  const owing = together ? owed.bookings : owed.turns;
  const adding = together ? 1 : turns;
  if (limit === 0 && owing) return PAY_FIRST;
  if (limit === 0 && adding > 1) return 'Con seña se reserva un turno por vez: estos se pagan completos';
  if (limit && owing + adding > limit) {
    const noun = together ? ['reserva', 'reservas'] : ['turno', 'turnos'];
    const already = owing ? ` (ya tenés ${owing})` : '';
    return `Con seña podés tener hasta ${limit} ${noun[limit > 1 ? 1 : 0]} con saldo pendiente${already}: esta reserva se paga completa`;
  }
  return '';
}
