import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { availabilityDao } from '../DAO/mongo/availability-mongo.dao.js';
import { buildDayItems } from '../utils/agenda.util.js';
import { isActive, netIncome } from '../utils/reservation.util.js';
import { addDays, isPast, monthName, startOfWeek } from '../utils/time.util.js';

/** Resumen de la administradora (stats() de la demo). */
export function createStatsService({ settingsService, availabilityService, bookingsService, clock }) {
  async function summary() {
    const now = availabilityService.now();
    const instant = clock();
    const ym = now.date.slice(0, 7);
    const week = startOfWeek(now.date);
    const weekEnd = addDays(week, 6);

    const [
      settings,
      allBoxes,
      monthRes,
      weekRes,
      blocks,
      windows,
      pendingUsers,
      balances,
      refunds,
      next,
      debts,
      awaiting,
    ] = await Promise.all([
      settingsService.get(),
      boxDao.findAll({ includeInactive: true }),
      reservationDao.findInDateRange(`${ym}-01`, `${ym}-31`),
      reservationDao.findInDateRange(week, weekEnd),
      availabilityDao.findBlocksInRange(week, weekEnd),
      availabilityDao.findWindowsInRange(week, weekEnd),
      userDao.findPendingTenants(),
      reservationDao.findWithBalance(),
      reservationDao.findPendingRefunds(),
      reservationDao.findUpcoming(now.date, addDays(now.date, 6)),
      reservationDao.debts(now.date),
      reservationDao.findAwaitingAnswer(now.date),
    ]);

    // Lo que se cobró en el mes cuenta aunque después se haya desactivado el box: en ese caso también se muestra.
    const boxes = allBoxes.filter((box) => box.active);
    const byBox = allBoxes
      .map((box) => ({
        box,
        income: monthRes
          .filter((r) => String(r.box) === String(box._id))
          .reduce((a, r) => a + netIncome(r), 0),
      }))
      .filter(({ box, income }) => box.active || income > 0);

    // Ocupación de la semana: horas reservadas sobre horas ofrecidas (libres + reservadas).
    let offered = 0;
    let booked = 0;
    for (let i = 0; i < 7; i++) {
      const date = addDays(week, i);
      for (const box of boxes) {
        const same = (x) => String(x.box) === String(box._id) && x.date === date;
        const items = buildDayItems({
          settings,
          date,
          now,
          reservations: weekRes.filter((r) => same(r) && isActive(r, instant)),
          blocks: blocks.filter(same),
          windows: windows.filter(same),
        });
        for (const it of items) {
          const mins = it.end - it.start;
          if (it.kind === 'libre') offered += mins;
          if (it.kind === 'reserva') {
            offered += mins;
            booked += mins;
          }
        }
      }
    }

    const toDtos = (list) => list.map(bookingsService.toDto);
    const notOver = (r) => !isPast(r.date, r.end, now);
    return {
      monthLabel: monthName(Number(ym.slice(5, 7)) - 1),
      income: byBox.reduce((a, x) => a + x.income, 0),
      byBox,
      count: monthRes.filter((r) => isActive(r, instant)).length,
      occupancy: offered ? Math.round((booked / offered) * 100) : 0,
      pendingUsers,
      balances: toDtos(balances),
      refunds: toDtos(refunds),
      next: toDtos(next.filter(notOver)),
      // Los que pasó de box por un imprevisto y todavía no dijeron si les sirve.
      boxChanges: toDtos(awaiting).filter((r) => r.needsAnswer),
      // Saldos por cobrar de todas las profesionales (y cuánto es de turnos que ya pasaron).
      debtTotal: debts.reduce((a, d) => a + d.debt, 0),
      overdueDebt: debts.reduce((a, d) => a + d.overdue, 0),
    };
  }

  return { summary };
}
