import { WaitlistEntry } from './models/waitlist.model.js';

class WaitlistMongoDao {
  /** Saca a la persona de la lista de ese horario. Devuelve la entrada borrada, o null si no estaba. */
  remove({ userId, boxId, date, start, end }) {
    return WaitlistEntry.findOneAndDelete({ user: userId, box: boxId, date, start, end });
  }

  create({ userId, boxId, date, start, end }) {
    return WaitlistEntry.create({ user: userId, box: boxId, date, start, end });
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
