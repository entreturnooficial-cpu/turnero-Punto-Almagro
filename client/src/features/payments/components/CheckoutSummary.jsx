import { fmtDate, money, range } from '../../../shared/utils/format.js';

/** Qué cubre un pago: los turnos (o la máquina por horas y en qué turno se usa) y el monto. */
export function CheckoutSummary({ checkout, reservations }) {
  const { rental } = checkout;
  return (
    <div className="pay-summary">
      <ul>
        {rental && (
          <li>
            <strong>{rental.name}</strong> · {range(rental.start, rental.end)}
          </li>
        )}
        {reservations.map((r) => (
          <li key={r.id}>
            {rental && 'En tu turno: '}
            <strong>{r.box?.name}</strong> · {fmtDate(r.date)} · {range(r.start, r.end)}
          </li>
        ))}
      </ul>
      <p>
        <span>{checkout.kind === 'saldo' ? 'Saldo' : 'Monto'}</span>
        <strong>{money(checkout.amount)}</strong>
      </p>
    </div>
  );
}
