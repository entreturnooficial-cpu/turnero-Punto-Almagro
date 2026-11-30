import { fmtDate, money, range } from '../../../shared/utils/format.js';

/** Qué cubre un pago: los turnos y el monto. */
export function CheckoutSummary({ checkout, reservations }) {
  return (
    <div className="pay-summary">
      <ul>
        {reservations.map((r) => (
          <li key={r.id}>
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
