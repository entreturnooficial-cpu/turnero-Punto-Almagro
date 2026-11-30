import { Settings } from './models/settings.model.js';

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
    return Settings.findOneAndUpdate({ key: 'main' }, { $set: patch }, { returnDocument: 'after' });
  }
}

export const settingsDao = new SettingsMongoDao();
