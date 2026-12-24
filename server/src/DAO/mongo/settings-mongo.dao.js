import { Settings } from './models/settings.model.js';
import { currentSiteId, runUnscoped } from '../../utils/site-context.util.js';

class SettingsMongoDao {
  /** Devuelve el único documento de ajustes del consultorio; si no existe, lo crea con los valores dados. */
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

  /**
   * ¿Algún consultorio, aparte de exceptSite, ya factura con esa CUIT? Mira a todos (sin decir cuál): con un solo
   * certificado de ARCA para todos, una CUIT cargada en dos consultorios dejaría que uno facture a nombre del otro.
   */
  async cuitInUse(cuit, exceptSite = null) {
    const filter = exceptSite
      ? { 'billing.cuit': cuit, site: { $ne: exceptSite } }
      : { 'billing.cuit': cuit };
    return Boolean(await runUnscoped(() => Settings.exists(filter)));
  }

  /** ¿Otro consultorio (no el de ahora) ya factura con esa CUIT? */
  cuitTakenElsewhere(cuit) {
    return this.cuitInUse(cuit, currentSiteId());
  }
}

export const settingsDao = new SettingsMongoDao();
