import crypto from 'node:crypto';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';
import { DEFAULT_SETTINGS, PRIVACY_TEMPLATE } from '../utils/constants/settings.constants.js';
import { addDays, localNow } from '../utils/time.util.js';

const MAX_AHEAD = 730; // hasta cuántos días adelante se puede cerrar

export const textHash = (text) =>
  crypto
    .createHash('sha256')
    .update(String(text ?? ''))
    .digest('hex');

export function createSettingsService({ clock = () => new Date() } = {}) {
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

  /* ---------- Días cerrados ---------- */

  function assertClosable({ from, to }) {
    const today = localNow(clock()).date;
    if (to < today) throw badRequest('Esos días ya pasaron.');
    if (from > addDays(today, MAX_AHEAD))
      throw badRequest('Revisá el año: se puede cerrar hasta dos años adelante.');
  }

  /** Cierra unos días: { from, to, message }. Lo que ya estaba reservado sigue en pie. */
  async function addClosure(closure) {
    assertClosable(closure);
    await get(); // la primera vez los crea
    return settingsDao.addClosure(closure);
  }

  async function updateClosure(id, closure) {
    assertClosable(closure);
    const same = (x) => x.from === closure.from && x.to === closure.to && String(x._id) !== id;
    if ((await get()).closures.some(same)) throw conflict('Esos mismos días ya los cerraste.');
    const updated = await settingsDao.updateClosure(id, closure);
    if (!updated) throw notFound('Esos días ya estaban abiertos: cerralos de nuevo.');
    return updated;
  }

  /** Vuelve a abrir esos días. Si ya estaban abiertos (dos toques seguidos), queda igual. */
  async function removeClosure(id) {
    await get();
    return settingsDao.removeClosure(id);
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

  return { get, update, addClosure, updateClosure, removeClosure, termsText, privacy };
}
