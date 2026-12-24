import crypto from 'node:crypto';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';
import { ADDRESS_GAP, DEFAULT_SETTINGS, PRIVACY_TEMPLATE } from '../utils/constants/settings.constants.js';
import { currentSite } from '../utils/site-context.util.js';

export const textHash = (text) =>
  crypto
    .createHash('sha256')
    .update(String(text ?? ''))
    .digest('hex');

export function createSettingsService() {
  /**
   * Devuelve los ajustes. La primera vez los crea; si se agregaron ajustes nuevos al sistema,
   * les pone su valor inicial (así una base vieja sigue andando).
   */
  async function get() {
    const s = await settingsDao.getOrCreate({ ...DEFAULT_SETTINGS, privacyText: PRIVACY_TEMPLATE });
    const missing = {};
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      if (s[k] === undefined) missing[k] = v;
    }
    if (!s.privacyText) missing.privacyText = PRIVACY_TEMPLATE;
    if (!s.billing?.cuit && s.billing?.cuit !== '') missing.billing = DEFAULT_SETTINGS.billing;
    return Object.keys(missing).length ? settingsDao.update(missing) : s;
  }

  async function update(patch) {
    const s = await get();
    const next = { ...s.toObject(), ...patch };
    if (next.closeMin <= next.openMin) {
      throw badRequest('La hora de cierre tiene que ser posterior a la de apertura.');
    }
    if (next.closeMin - next.openMin < next.slotHours * 60) {
      throw badRequest('El horario de atención es más corto que un turno.');
    }
    const changes = { ...patch };
    if (patch.billing) {
      // Dato por dato: la pantalla los guarda de a uno.
      delete changes.billing;
      for (const [key, value] of Object.entries(patch.billing)) changes[`billing.${key}`] = value;
      const changed = (key) => key in patch.billing && patch.billing[key] !== s.billing?.[key];
      // Con otra CUIT u otro punto de venta, la conexión con ARCA se prueba de nuevo.
      if (changed('cuit') || changed('pointOfSale')) changes['billing.testedAt'] = null;
    }
    const cuit = String(patch.billing?.cuit ?? '').trim();
    if (cuit && cuit !== s.billing?.cuit && (await settingsDao.cuitTakenElsewhere(cuit))) {
      throw conflict(
        'Esa CUIT ya está cargada para facturar en otro consultorio. Si es la tuya, escribinos a soporte.',
      );
    }
    if (patch.terms !== undefined && patch.terms.trim() !== s.terms.trim()) {
      // Cambiaron los términos: nueva versión. Cada reserva guarda la versión que aceptó (RN05)
      // y se guarda el texto de cada versión para poder mostrar qué aceptó.
      await legalDao.saveTermsVersion(s.termsVersion ?? 1, s.terms);
      changes.termsVersion = (s.termsVersion ?? 1) + 1;
      await legalDao.saveTermsVersion(changes.termsVersion, patch.terms.trim());
    }
    if (patch.privacyText !== undefined && patch.privacyText.trim() !== (s.privacyText ?? '').trim()) {
      // Aviso de datos personales nuevo: todas lo tienen que aceptar de nuevo al reservar.
      changes.privacyVersion = (s.privacyVersion ?? 1) + 1;
    }
    return settingsDao.update(changes);
  }

  /** El texto de una versión del reglamento (la vigente sale de los ajustes). */
  async function termsText(version) {
    const s = await get();
    if (version === s.termsVersion) return s.terms;
    return (await legalDao.findTermsVersion(version))?.text ?? null;
  }

  /**
   * Lo que se muestra del aviso de datos personales (también sin sesión). No se edita en Ajustes: el domicilio, si no
   * se puso al crear la página, sale del de «Tu consultorio», y mientras no haya ninguno no se nombra.
   */
  async function privacy() {
    const s = await get();
    const address = currentSite()?.contact?.address?.trim();
    const text = address
      ? s.privacyText.replaceAll(ADDRESS_GAP, () => address)
      : s.privacyText.replaceAll(`, con domicilio en ${ADDRESS_GAP}`, '');
    return { version: s.privacyVersion, text, hash: textHash(text) };
  }

  return { get, update, termsText, privacy };
}
