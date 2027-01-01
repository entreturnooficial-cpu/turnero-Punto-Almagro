import { Settings } from './models/settings.model.js';

/** Las fechas que se habían cerrado de a una y quedan adentro: pasan a ser de este cierre, para abrirlas juntas. */
const loose = ({ from, to }) => ({ closedDates: { $gte: from, $lte: to } });

class SettingsMongoDao {
  /** Devuelve el único documento de ajustes; si no existe, lo crea con los valores dados. */
  getOrCreate(defaults) {
    return Settings.findOneAndUpdate(
      { key: 'main' },
      { $setOnInsert: { key: 'main', ...defaults } },
      { upsert: true, returnDocument: 'after' },
    );
  }

  update(patch) {
    return this.#change({}, { $set: patch });
  }

  /** Cambia los ajustes si cumplen el filtro. Devuelve cómo quedaron, o null si no lo cumplen. */
  #change(filter, change) {
    return Settings.findOneAndUpdate({ key: 'main', ...filter }, change, { returnDocument: 'after' });
  }

  /* Días cerrados. Cada cambio es un solo paso: desde el celular y la compu a la vez, no se pisan. */

  /** Cierra unos días. Si esos mismos ya estaban cerrados (dos toques seguidos), les queda el último cartel. */
  async addClosure({ from, to, message }) {
    const same = { $elemMatch: { from, to } };
    return (
      (await this.#change(
        { closures: { $not: same } },
        { $push: { closures: { from, to, message } }, $pull: loose({ from, to }) },
      )) ?? this.#change({ closures: same }, { $set: { 'closures.$.message': message } })
    );
  }

  updateClosure(id, { from, to, message }) {
    return this.#change(
      { 'closures._id': id },
      {
        $set: { 'closures.$.from': from, 'closures.$.to': to, 'closures.$.message': message },
        $pull: loose({ from, to }),
      },
    );
  }

  removeClosure(id) {
    return this.#change({}, { $pull: { closures: { _id: id } } });
  }
}

export const settingsDao = new SettingsMongoDao();
