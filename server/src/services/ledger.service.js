import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { refundDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { monthRange } from '../utils/invoice-range.util.js';
import { addDays, startOfDay } from '../utils/time.util.js';

const person = (u) => (u ? { id: String(u._id), name: u.name } : null);
/**
 * Los pagos con la misma clave van en un solo renglón, porque fueron un solo pago: el mismo de Mercado Pago o, en efectivo,
 * los que la administradora registró juntos (misma persona y misma hora).
 */
function paymentKey(r, p, i) {
  if (p.mpPaymentId) return p.mpPaymentId;
  return p.method === 'efectivo' ? `${r.tenant?._id}-${p.at.getTime()}` : `${r._id}-${i}`;
}

/** Un turno del renglón. amount: lo que se pagó por él, si en ese pago había varios. */
const turnOf = (r, amount) => ({
  id: String(r._id),
  date: r.date,
  start: r.start,
  end: r.end,
  box: { name: r.box?.name },
  ...(amount !== undefined && { amount }),
});

/**
 * Lo que entró y lo que se devolvió, mes por mes (Pagos). Cuenta por el día en que se movió la plata, en hora de
 * Argentina, aunque el turno sea de otro mes: así se puede comparar con Mercado Pago. El Resumen y la facturación, en
 * cambio, cuentan por la fecha del turno.
 */
export function createLedgerService() {
  /** Los pagos de los turnos que entraron en ese lapso. */
  async function paymentsIn(since, until) {
    const entries = new Map();
    for (const r of await reservationDao.findPaidBetween(since, until)) {
      for (const [i, p] of r.payments.entries()) {
        if (p.status !== 'aprobado' || p.at < since || p.at >= until) continue;
        const id = `pago-${paymentKey(r, p, i)}`;
        const entry = entries.get(id) ?? {
          id,
          type: 'in',
          what: p.kind,
          method: p.method,
          amount: 0,
          at: p.at,
          tenant: person(r.tenant),
          turns: [],
        };
        entry.amount += p.amount;
        entry.turns.push(turnOf(r, p.amount));
        entries.set(id, entry);
      }
    }
    return [...entries.values()];
  }

  /** Un renglón de una devolución, o del pago que no correspondía cuando entró. */
  const refundEntry = (x, data) => ({
    id: `${data.type === 'in' ? 'de-mas' : 'devolucion'}-${x._id}`,
    what: x.reason,
    method: x.method === 'mp' ? 'mp' : 'efectivo',
    amount: x.amount,
    tenant: person(x.tenant),
    turns: x.reservation ? [turnOf(x.reservation)] : [],
    ...data,
  });

  /**
   * month: «2027-01». entries, lo más nuevo primero: { type: 'in' | 'out', what (qué se pagó o por qué se devolvió),
   * method, amount, at, tenant, turns }. Un pago que no correspondía no está en ningún turno, pero la plata entró y después
   * salió: va las dos veces.
   */
  async function history(month) {
    const { from, to } = monthRange(month);
    const [since, until] = [startOfDay(from), startOfDay(addDays(to, 1))];
    const [paid, surplus, done] = await Promise.all([
      paymentsIn(since, until),
      refundDao.findSurplusBetween(since, until),
      refundDao.findDoneBetween(since, until),
    ]);
    const entries = [
      ...paid,
      ...surplus.map((x) => refundEntry(x, { type: 'in', at: x.createdAt })),
      ...done.map((x) => refundEntry(x, { type: 'out', at: x.doneAt })),
    ].sort((a, b) => b.at - a.at);
    const sum = (type) => entries.filter((e) => e.type === type).reduce((total, e) => total + e.amount, 0);
    return { month, in: sum('in'), out: sum('out'), entries };
  }

  return { history };
}
