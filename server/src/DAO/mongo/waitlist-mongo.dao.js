import { WaitlistEntry } from './models/waitlist.model.js';

class WaitlistMongoDao {
  /** Anota a la persona en esos horarios de un box: [{ date, start, end }]. Los que ya esperaba quedan como estaban. */
  async add({ userId, boxId }, slots) {
    const filters = slots.map((slot) => ({ user: userId, box: boxId, ...slot }));
    try {
      await WaitlistEntry.bulkWrite(
        filters.map((filter) => ({ updateOne: { filter, update: {}, upsert: true } })),
        { ordered: false },
      );
    } catch (err) {
      if (err?.code !== 11000) throw err; // doble clic: ya quedó anotada
    }
  }

  /** Saca a la persona de la lista de ese horario. Devuelve cuántas esperas borró: 0 si no estaba. */
  async remove({ userId, boxId }, { date, start, end }) {
    const { deletedCount } = await WaitlistEntry.deleteOne({ user: userId, box: boxId, date, start, end });
    return deletedCount;
  }

  /** Lo mismo con todo lo que espera en ese box entre dos fechas. */
  async removeBetween({ userId, boxId }, { from, to }) {
    const filter = { user: userId, box: boxId, date: { $gte: from, $lte: to } };
    return (await WaitlistEntry.deleteMany(filter)).deletedCount;
  }

  findByUser(userId) {
    return WaitlistEntry.find({ user: userId }).sort({ date: 1, start: 1 });
  }

  findByUserInRange(userId, from, to) {
    return WaitlistEntry.find({ user: userId, date: { $gte: from, $lte: to } });
  }

  findByBoxDate(boxId, date) {
    return WaitlistEntry.find({ box: boxId, date });
  }

  /** Los días, desde una fecha, en los que alguien espera un horario de ese box. */
  async findDates(boxId, from) {
    return (await WaitlistEntry.distinct('date', { box: boxId, date: { $gte: from } })).sort();
  }

  /** Los boxes y días, desde una fecha, en los que alguien espera un horario: [{ box, date }]. */
  async findDays(from) {
    const groups = await WaitlistEntry.aggregate([
      { $match: { date: { $gte: from } } },
      { $group: { _id: { box: '$box', date: '$date' } } },
      { $sort: { '_id.date': 1 } },
    ]);
    return groups.map((g) => g._id);
  }

  /** Borra la entrada para avisar una sola vez. Devuelve null si otro proceso ya la tomó. */
  claim(id) {
    return WaitlistEntry.findOneAndDelete({ _id: id });
  }
}

export const waitlistDao = new WaitlistMongoDao();
