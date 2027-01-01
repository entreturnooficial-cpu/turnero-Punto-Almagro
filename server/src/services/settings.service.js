import crypto from 'node:crypto';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { badRequest } from '../handlers/errors/custom-error.js';
import { DEFAULT_SETTINGS, PRIVACY_TEMPLATE } from '../utils/constants/settings.constants.js';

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
    // Con una seña de 0 % se ofrecería pagar $ 0, y con 100 % daría lo mismo que el total: para eso está «Nunca». Una
    // base que ya la tuviera así puede seguir cambiando lo demás.
    const isNew = (k) => patch[k] !== undefined && patch[k] !== s[k];
    const usable = next.depositFrom === null || (next.depositPct >= 1 && next.depositPct <= 99);
    if (!usable && (isNew('depositPct') || isNew('depositFrom'))) {
      throw badRequest(
        'La seña va de 1 a 99 %. Si no querés que dejen seña, elegí «Nunca: se paga el total».',
      );
    }
    const changes = { ...patch };
    if (patch.billing)
      changes.billing = { ...(s.billing?.toObject?.() ?? s.billing ?? {}), ...patch.billing };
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

  /** Lo que se muestra del aviso de datos personales (también sin sesión). */
  async function privacy() {
    const s = await get();
    return { version: s.privacyVersion, text: s.privacyText, hash: textHash(s.privacyText) };
  }

  return { get, update, termsText, privacy };
}
