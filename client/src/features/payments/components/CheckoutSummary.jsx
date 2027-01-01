import { fmtDate, money, range } from '../../../shared/utils/format.js';
import { machineLabel } from '../../settings/index.js';

const machinesOf = (r) => (r.machines ?? []).map(machineLabel).join(' y ');

/** Qué cubre un pago: los turnos con sus equipos (o la máquina por horas y en qué turno se usa) y el monto. */
export function CheckoutSummary({ checkout, reservations }) {
  const { rental } = checkout;
  // Los que se reservan juntos llevan los mismos equipos: se dicen una sola vez.
  const [first, ...rest] = reservations.map(machinesOf);
  const same = first && rest.length > 0 && rest.every((m) => m === first);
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
            {!rental && !same && machinesOf(r) && <small>Con {machinesOf(r)}</small>}
          </li>
        ))}
        {!rental && same && (
          <li>
            <small>Todos con {first}</small>
          </li>
        )}
      </ul>
      <p>
        <span>{checkout.kind === 'saldo' ? 'Saldo' : 'Monto'}</span>
        <strong>{money(checkout.amount)}</strong>
      </p>
    </div>
  );
}
