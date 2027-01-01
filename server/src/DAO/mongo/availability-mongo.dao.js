import mongoose from 'mongoose';
import { addDays, weekday } from '../../utils/time.util.js';
import { Block } from './models/block.model.js';
import { Window } from './models/window.model.js';
import { BoxDay } from './models/box-day.model.js';

/** Bloqueos de Yanina, ratos libres publicados y el candado por box y día. */
class AvailabilityMongoDao {
  /* ---------- Candado ---------- */

  /**
   * Corre fn dentro de una transacción que toma el candado de uno o más box+día (ver BoxDay).
   * Si otra escritura sobre el mismo box y día confirma primero, MongoDB aborta esta y
   * withTransaction la reintenta: fn vuelve a leer el estado y valida de nuevo.
   */
  async withBoxDayLocks(keys, fn) {
    const unique = [...new Map(keys.map((k) => [`${k.boxId}|${k.date}`, k])).values()].sort((a, b) =>
      `${a.boxId}|${a.date}`.localeCompare(`${b.boxId}|${b.date}`),
    );
    const session = await mongoose.startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        for (const { boxId, date } of unique) {
          await BoxDay.findOneAndUpdate({ box: boxId, date }, { $inc: { v: 1 } }, { upsert: true, session });
        }
        result = await fn(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  /* ---------- Bloqueos ---------- */

  /** Bloqueos de un box en un día: los de ese día y los semanales que caen ese día. */
  async findBlocks(boxId, date, session = null) {
    const [single, weekly] = await Promise.all([
      Block.find({ box: boxId, date, recurring: { $ne: true } }).session(session),
      Block.find({ box: boxId, recurring: true, weekday: weekday(date), fromDate: { $lte: date } }).session(
        session,
      ),
    ]);
    return [...single, ...weekly.filter((b) => !b.exceptions?.includes(date)).map((b) => expand(b, date))];
  }

  /** Bloqueos de un rango de días, con los semanales desplegados en cada día que les toca. */
  async findBlocksInRange(from, to) {
    const [single, weekly] = await Promise.all([
      Block.find({ date: { $gte: from, $lte: to }, recurring: { $ne: true } }),
      Block.find({ recurring: true, fromDate: { $lte: to } }),
    ]);
    const out = [...single];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      for (const b of weekly) {
        if (b.weekday === weekday(d) && b.fromDate <= d && !b.exceptions?.includes(d)) out.push(expand(b, d));
      }
    }
    return out;
  }

  /** Bloqueos semanales de un box (para revisar choques al crear uno nuevo). */
  findWeeklyBlocks(boxId, session = null) {
    return Block.find({ box: boxId, recurring: true }).session(session);
  }

  /** Bloqueos sueltos de un box, desde una fecha, que pisan ese horario (cualquier día). */
  findLooseBlocks(boxId, from, start, end, session = null) {
    return Block.find({
      box: boxId,
      recurring: { $ne: true },
      date: { $gte: from },
      start: { $lt: end },
      end: { $gt: start },
    })
      .sort({ date: 1 })
      .session(session);
  }

  /** "Liberar solo este día" de un bloqueo semanal. forget: ya no tapa los ratos publicados que tenía anotados. */
  addBlockException(id, date, session = null, { forget = false } = {}) {
    return Block.findOneAndUpdate(
      { _id: id, recurring: true },
      { $addToSet: { exceptions: date }, ...(forget && { $set: { replacedWindows: [] } }) },
      { session, returnDocument: 'after' },
    );
  }

  /** Ese día vuelve a estar bloqueado con los demás. Null si el bloqueo ya no existe o no lo tenía liberado. */
  removeBlockException(id, date, session = null) {
    return Block.findOneAndUpdate(
      { _id: id, recurring: true, exceptions: date },
      { $pull: { exceptions: date } },
      { session, returnDocument: 'after' },
    );
  }

  findBlockById(id) {
    return Block.findById(id);
  }

  async createBlock(data, session = null) {
    const [block] = await Block.create([data], { session });
    return block;
  }

  deleteBlock(id, session = null) {
    return Block.findOneAndDelete({ _id: id }, { session });
  }

  existsBlockForBox(boxId) {
    return Block.exists({ box: boxId });
  }

  /* ---------- Ratos libres ---------- */

  findWindows(boxId, date, session = null) {
    return Window.find({ box: boxId, date }).session(session);
  }

  findWindowsInRange(from, to) {
    return Window.find({ date: { $gte: from, $lte: to } });
  }

  async createWindow(data, session = null) {
    const [w] = await Window.create([data], { session });
    return w;
  }

  createWindows(list, session = null) {
    return Window.create(list, { session, ordered: true });
  }

  deleteWindows(ids, session = null) {
    return Window.deleteMany({ _id: { $in: ids } }, { session });
  }

  deleteWindow(id) {
    return Window.findByIdAndDelete(id);
  }

  deleteWindowsForBox(boxId) {
    return Window.deleteMany({ box: boxId });
  }
}

export const availabilityDao = new AvailabilityMongoDao();

/** Un bloqueo semanal visto en un día concreto (con la fecha puesta, como uno común). */
function expand(b, date) {
  const o = b.toObject();
  return {
    ...o,
    _id: b._id,
    date,
    recurring: true,
    toJSON: () => ({ ...o, id: String(b._id), box: String(o.box), date }),
  };
}
