import mongoose from 'mongoose';
import { Reservation } from './models/reservation.model.js';

const BOX = { path: 'box', select: 'name' };
const TENANT = { path: 'tenant', select: 'name email phone profession status' };
const TENANT_SHORT = { path: 'tenant', select: 'name profession' };

/** Filtro de "ocupa el horario" (equivale a isActive de utils/reservation.util.js). */
const active = (instant) => ({
  $or: [{ status: 'confirmada' }, { status: 'pendiente_pago', holdUntil: { $gt: instant } }],
});
/** Por delante: ocupa el horario y todavía no terminó (now = localNow(instant)). */
const ahead = (now, instant) => ({
  $and: [active(instant), { $or: [{ date: { $gt: now.date } }, { date: now.date, end: { $gte: now.min } }] }],
});

class ReservationMongoDao {
  /* ---------- Lecturas para la agenda ---------- */

  findActiveByBoxDate(boxId, date, instant, session = null) {
    return Reservation.find({ box: boxId, date, ...active(instant) }).session(session);
  }

  findActiveInRange(from, to, instant, { withTenant = false } = {}) {
    const q = Reservation.find({ date: { $gte: from, $lte: to }, ...active(instant) });
    return withTenant ? q.populate(TENANT_SHORT) : q;
  }

  /** Reserva activa que se superpone con el rango (para no bloquear encima). */
  findActiveClash(boxId, date, start, end, instant, session = null) {
    return Reservation.findOne({
      box: boxId,
      date,
      ...active(instant),
      start: { $lt: end },
      end: { $gt: start },
    })
      .populate('tenant', 'name')
      .session(session);
  }

  countActiveHolds(tenantId, instant) {
    return Reservation.countDocuments({
      tenant: tenantId,
      status: 'pendiente_pago',
      holdUntil: { $gt: instant },
    });
  }

  /** Los turnos de una profesional que esperan el pago en ese box y horario, con el plazo en pie. */
  findHeld(tenantId, { boxId, start, end }, instant) {
    return Reservation.find({
      tenant: tenantId,
      box: boxId,
      start,
      end,
      status: 'pendiente_pago',
      holdUntil: { $gt: instant },
    })
      .populate(BOX)
      .sort({ date: 1 });
  }

  /** Los turnos de una profesional que esperan el pago. */
  findUnpaid(tenantId) {
    return Reservation.find({ tenant: tenantId, status: 'pendiente_pago' }).sort({ date: 1 });
  }

  /** Lo que retuvo desde ese momento y no pagó: vencidas, con el plazo pasado, o que soltó ella. */
  findUnpaidHoldsSince(tenantId, since, instant) {
    return Reservation.find({
      tenant: tenantId,
      heldFrom: { $gt: since },
      paid: 0,
      $or: [
        { status: 'vencida' },
        { status: 'pendiente_pago', holdUntil: { $lte: instant } },
        { status: 'cancelada', 'cancel.by': 'tenant' },
      ],
    }).select('status heldFrom groupId cancel.at');
  }

  existsForBox(boxId) {
    return Reservation.exists({ box: boxId });
  }

  /** Las reservas que un box tiene por delante, de la primera a la última. */
  findAheadForBox(boxId, now, instant) {
    return Reservation.find({ box: boxId, ...ahead(now, instant) })
      .select('date start end')
      .sort({ date: 1, start: 1 });
  }

  /** Cuántas reservas tiene por delante cada profesional. */
  countAheadByTenant(now, instant) {
    return Reservation.aggregate([
      { $match: ahead(now, instant) },
      { $group: { _id: '$tenant', count: { $sum: 1 } } },
    ]);
  }

  /** Cuántas de las que están por delante llevan cada máquina (alquilada dos veces en un turno, cuenta una). */
  countAheadByMachine(now, instant) {
    return Reservation.aggregate([
      { $match: ahead(now, instant) },
      { $unwind: '$machines' },
      { $group: { _id: '$machines.machine', turns: { $addToSet: '$_id' } } },
      { $project: { count: { $size: '$turns' } } },
    ]);
  }

  /* ---------- Altas ---------- */

  createMany(list, session = null) {
    return Reservation.create(list, { session, ordered: true });
  }

  populateBox(docs) {
    return Reservation.populate(docs, BOX);
  }

  /* ---------- Consultas ---------- */

  findById(id) {
    return Reservation.findById(id).populate(BOX).populate(TENANT);
  }

  findByIds(ids, session = null) {
    return Reservation.find({ _id: { $in: ids } })
      .populate(BOX)
      .sort({ date: 1, start: 1 })
      .session(session);
  }

  /** Las de una profesional, sin los turnos que se le habían cargado por error (removeLate): es como si no hubieran estado. */
  findByTenant(tenantId) {
    return Reservation.find({ tenant: tenantId, $nor: [{ late: true, status: 'cancelada' }] })
      .populate(BOX)
      .sort({ date: 1, start: 1 });
  }

  findMany({ status, boxId, tenantId, from, to }, limit = 500) {
    const filter = {};
    if (status) filter.status = status;
    if (boxId) filter.box = boxId;
    if (tenantId) filter.tenant = tenantId;
    if (from || to) filter.date = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
    return Reservation.find(filter).populate(BOX).populate(TENANT).sort({ date: 1, start: 1 }).limit(limit);
  }

  /** Las reservas que se hicieron juntas (semanas o días sumados) en un estado (con box y tenant). */
  findGroup(groupId, status) {
    return Reservation.find({ groupId, status }).populate(BOX).populate(TENANT).sort({ date: 1 });
  }

  countGroup(groupId) {
    return Reservation.countDocuments({ groupId });
  }

  /** Los que se reservaron juntos con seña y siguen sin pagar pasan a pagarse enteros. */
  payGroupInFull(groupId) {
    return Reservation.updateMany(
      { groupId, status: 'pendiente_pago', payType: 'sena', paid: 0 },
      { $set: { payType: 'total' } },
    );
  }

  findInDateRange(from, to) {
    return Reservation.find({ date: { $gte: from, $lte: to } });
  }

  /** Turnos confirmados sin terminar de pagar, también los que ya pasaron (los más viejos primero). */
  findWithBalance() {
    return Reservation.find({
      status: 'confirmada',
      $expr: { $lt: ['$paid', '$total'] },
    })
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ date: 1, start: 1 });
  }

  findPendingRefunds() {
    return Reservation.find({ status: 'cancelada', 'cancel.refund': { $gt: 0 }, 'cancel.refunded': false })
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ 'cancel.at': 1 });
  }

  /** Canceladas en ese lapso de las que el consultorio se quedó con algo (la seña o una parte). */
  findKept(since, until) {
    return Reservation.find({
      status: 'cancelada',
      'cancel.at': { $gte: since, $lt: until },
      $expr: { $gt: ['$paid', { $ifNull: ['$cancel.refund', 0] }] },
    })
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ 'cancel.at': 1 });
  }

  /**
   * Las que tienen algún pago que entró en ese lapso, estén como estén hoy: la plata de una que después se canceló
   * también entró. Traen todos sus pagos, no solo esos.
   */
  findPaidBetween(since, until) {
    return Reservation.find({
      payments: { $elemMatch: { status: 'aprobado', at: { $gte: since, $lt: until } } },
    })
      .select('tenant box date start end payments')
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ date: 1, start: 1 });
  }

  findUpcoming(from, to) {
    return Reservation.find({ date: { $gte: from, $lte: to }, status: 'confirmada' })
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ date: 1, start: 1 });
  }

  /* ---------- Cambios de estado (condicionales: si otro pedido cambió la reserva, no hacen nada) ---------- */

  /**
   * r: la reserva como se leyó (si en el medio cambió de estado o entró o salió plata, no hace nada: la
   * devolución ya no sería esa). boxChange: lo que queda anotado si esperaba que confirmara un cambio de box.
   */
  cancel(r, cancelData, boxChange = null) {
    return Reservation.findOneAndUpdate(
      { _id: r._id, status: r.status, paid: r.paid },
      {
        $set: { status: 'cancelada', cancel: cancelData, ...(boxChange && { boxChange }) },
        $unset: { holdUntil: 1 },
      },
      { returnDocument: 'after' },
    ).populate(BOX);
  }

  /**
   * Saca un turno que la administradora cargó por error y que ya empezó: queda cancelado y lo que se había anotado que pagó,
   * anulado. late: para que no figure en ningún lado, aunque lo haya cargado antes de la hora. Como al cancelar, solo si no
   * cambió desde que se leyó; y nunca si entró un pago por Mercado Pago.
   */
  removeLate(r, cancelData, session = null) {
    const gone = { status: 'cancelada', late: true, paid: 0, cancel: cancelData };
    return Reservation.findOneAndUpdate(
      { _id: r._id, byAdmin: true, status: 'confirmada', paid: r.paid, 'payments.method': { $ne: 'mp' } },
      { $set: { ...gone, 'payments.$[].status': 'anulado' } },
      { session, returnDocument: 'after' },
    ).populate(BOX);
  }

  markRefunded(id) {
    return Reservation.findOneAndUpdate(
      { _id: id, status: 'cancelada', 'cancel.refunded': false },
      { $set: { 'cancel.refunded': true } },
      { returnDocument: 'after' },
    )
      .populate(BOX)
      .populate(TENANT);
  }

  /** Pago aprobado por Mercado Pago para la seña o el total. */
  confirmPaid(ids, amountEach, payment, session = null) {
    return Reservation.updateMany(
      { _id: { $in: ids } },
      {
        $set: { status: 'confirmada' },
        $unset: { holdUntil: 1 },
        $inc: { paid: amountEach },
        $push: { payments: payment },
      },
      { session },
    );
  }

  /**
   * Suma el saldo pagado por Mercado Pago, solo si todavía se debe: si la reserva se canceló o el saldo ya se
   * pagó (en efectivo, con otro link, o es este mismo pago), no hace nada y devuelve null.
   */
  payBalance(id, payment) {
    return Reservation.findOneAndUpdate(
      {
        _id: id,
        status: 'confirmada',
        'payments.mpPaymentId': { $ne: payment.mpPaymentId },
        $expr: { $lte: [{ $add: ['$paid', payment.amount] }, '$total'] },
      },
      { $inc: { paid: payment.amount }, $push: { payments: payment } },
      { returnDocument: 'after' },
    );
  }

  /** Saldo registrado a mano: solo si nadie lo cambió (ni lo pagado ni el precio) desde que se leyó. */
  settleBalance(id, expectedPaid, total, payment, session = null) {
    return Reservation.findOneAndUpdate(
      { _id: id, status: 'confirmada', paid: expectedPaid, total },
      { $set: { paid: total }, $push: { payments: payment } },
      { session, returnDocument: 'after' },
    ).populate(BOX);
  }

  /**
   * Corre fn(session) en una transacción: queda todo o no queda nada. Si otro cambia en el medio una reserva que fn también
   * cambia, MongoDB la deshace y la repite desde el principio, con lo nuevo.
   */
  inTransaction(fn) {
    return mongoose.connection.transaction(fn);
  }

  /* ---------- Tareas automáticas ---------- */

  findExpiredHolds(instant) {
    return Reservation.find({ status: 'pendiente_pago', holdUntil: { $lte: instant } });
  }

  expire(id, instant) {
    return Reservation.findOneAndUpdate(
      { _id: id, status: 'pendiente_pago', holdUntil: { $lte: instant } },
      { $set: { status: 'vencida' } },
    );
  }

  findNeedingReminder(date) {
    return Reservation.find({ date, status: 'confirmada', reminderSentAt: null })
      .populate(BOX)
      .populate('tenant', 'name email');
  }

  claimReminder(id, instant) {
    return Reservation.findOneAndUpdate(
      { _id: id, reminderSentAt: null },
      { $set: { reminderSentAt: instant } },
    );
  }

  /** El mail no salió: queda sin avisar, para poder mandarlo de nuevo. */
  releaseReminder(id, instant) {
    return Reservation.updateOne({ _id: id, reminderSentAt: instant }, { $set: { reminderSentAt: null } });
  }

  /* ---------- Reglas nuevas: bloqueos semanales, máquinas, saldos y cambios de día ---------- */

  /** Reservas activas de un box desde una fecha que se superponen con ese horario (cualquier día). */
  findActiveFromDate(boxId, fromDate, start, end, instant, session = null) {
    return Reservation.find({
      box: boxId,
      date: { $gte: fromDate },
      ...active(instant),
      start: { $lt: end },
      end: { $gt: start },
    })
      .populate('tenant', 'name')
      .session(session);
  }

  /** Reservas activas de un día que tienen alguna de esas máquinas (a qué hora: utils/machine.util.js). */
  findWithMachines(machineIds, date, instant, session = null) {
    return Reservation.find({
      'machines.machine': { $in: machineIds },
      date,
      ...active(instant),
    }).session(session);
  }

  /**
   * Suma a un turno una máquina alquilada por horas, ya pagada, si el turno sigue como se leyó (si no, null).
   * waiting: la pasaron de box y no respondió; lo que pagó también cuenta en el precio del turno que tenía.
   */
  addMachine(r, machine, payment, session = null, { waiting = false } = {}) {
    const { amount } = machine;
    return Reservation.findOneAndUpdate(
      { _id: r._id, status: 'confirmada', date: r.date, start: r.start, end: r.end },
      {
        $push: { machines: machine, payments: payment },
        $inc: { total: amount, paid: amount, ...(waiting && { 'boxChange.from.total': amount }) },
      },
      { session, returnDocument: 'after' },
    ).populate(BOX);
  }

  /** Quita de un turno una máquina alquilada por horas, con lo que se pagó por ella (si ya no está, null). */
  removeMachine(r, { machine, start, amount }, session = null, { waiting = false } = {}) {
    return Reservation.findOneAndUpdate(
      { _id: r._id, status: 'confirmada', machines: { $elemMatch: { machine, start, amount } } },
      {
        $pull: { machines: { machine, start } },
        $inc: { total: -amount, paid: -amount, ...(waiting && { 'boxChange.from.total': -amount }) },
      },
      { session, returnDocument: 'after' },
    ).populate(BOX);
  }

  /** Reservas de una profesional que todavía deben algo (confirmadas con saldo, o señadas esperando el pago). */
  findOwing(tenantId, instant) {
    return Reservation.find({
      tenant: tenantId,
      $or: [
        { status: 'confirmada', $expr: { $lt: ['$paid', '$total'] } },
        { status: 'pendiente_pago', payType: 'sena' },
      ],
    }).then((list) =>
      list.filter((r) => r.status !== 'pendiente_pago' || !r.holdUntil || r.holdUntil > instant),
    );
  }

  /**
   * Cuánto debe cada profesional (saldos de turnos confirmados), y cuánto de eso es de turnos que ya pasaron: también los de
   * hoy, apenas terminan (now = localNow(); la misma cuenta que isPast).
   */
  debts(now) {
    const owed = { $subtract: ['$total', '$paid'] };
    const endedToday = { $and: [{ $eq: ['$date', now.date] }, { $lt: ['$end', now.min] }] };
    const isOver = { $or: [{ $lt: ['$date', now.date] }, endedToday] };
    return Reservation.aggregate([
      { $match: { status: 'confirmada', $expr: { $lt: ['$paid', '$total'] } } },
      {
        $group: {
          _id: '$tenant',
          debt: { $sum: owed },
          overdue: { $sum: { $cond: [isOver, owed, 0] } },
          count: { $sum: 1 },
        },
      },
    ]);
  }

  /**
   * Cambiar de día: mueve la reserva si sigue en el estado y la fecha que se leyó (si no, null).
   * price: { total, pricePerHour, deposit, paidBefore, paid } si también cambia el precio; solo si no entró otro pago
   * mientras tanto.
   * noticeFrom: la fecha que tenía, si la administradora se lo adelantó sin que lo pidiera (si no, se borra la que había).
   * boxChange: el cambio de box que tiene que confirmar la profesional, o lo que respondió (null = se borra;
   * undefined = queda como estaba).
   * machines: las que tiene, con las horas corridas; solo si mientras tanto no se sumó ni se quitó ninguna.
   */
  moveTo(
    id,
    from,
    to,
    entry,
    { policyFrom, noticeFrom = null, countIt, price = null, boxChange, machines },
    session = null,
  ) {
    const gone = { ...(!noticeFrom && { noticeFrom: 1 }), ...(boxChange === null && { boxChange: 1 }) };
    return Reservation.findOneAndUpdate(
      {
        _id: id,
        status: 'confirmada',
        box: from.box,
        date: from.date,
        start: from.start,
        ...(price && { paid: price.paidBefore }),
        $expr: { $eq: [{ $size: { $ifNull: ['$machines', []] } }, machines.length] },
      },
      {
        $set: {
          box: to.box,
          date: to.date,
          start: to.start,
          end: to.end,
          machines,
          policyFrom,
          reminderSentAt: null,
          ...(price && {
            total: price.total,
            pricePerHour: price.pricePerHour,
            deposit: price.deposit,
            paid: price.paid,
          }),
          ...(noticeFrom && { noticeFrom }),
          ...(boxChange && { boxChange }),
        },
        ...(Object.keys(gone).length > 0 && { $unset: gone }),
        $push: { reschedules: entry },
        ...(countIt && { $inc: { rescheduleCount: 1 } }),
      },
      { session, returnDocument: 'after' },
    );
  }

  /** Confirma el cambio de box que vio (at): si ya respondió o se lo volvieron a mover, null. */
  confirmBoxChange(id, at, answeredAt) {
    return Reservation.findOneAndUpdate(
      { _id: id, status: 'confirmada', 'boxChange.status': 'pendiente', 'boxChange.at': at },
      { $set: { 'boxChange.status': 'confirmado', 'boxChange.answeredAt': answeredAt } },
      { returnDocument: 'after' },
    ).populate(BOX);
  }

  /** Los que pasaron de box por un imprevisto y todavía no respondieron, desde una fecha. */
  findAwaitingAnswer(from) {
    return Reservation.find({
      status: 'confirmada',
      date: { $gte: from },
      'boxChange.status': 'pendiente',
    })
      .populate(BOX)
      .populate(TENANT_SHORT)
      .sort({ date: 1, start: 1 });
  }

  /** Reservas confirmadas de un mes (para facturar). */
  findConfirmedInMonth(ym) {
    return this.findConfirmedInRange(ym + '-01', ym + '-31');
  }

  findConfirmedInRange(from, to) {
    return Reservation.find({ status: 'confirmada', date: { $gte: from, $lte: to } })
      .populate('tenant', 'name email cuit ivaCondition address')
      .populate('box', 'name')
      .sort({ date: 1, start: 1 });
  }
}

export const reservationDao = new ReservationMongoDao();
