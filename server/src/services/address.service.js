import { AppError, conflict } from '../handlers/errors/custom-error.js';

/** Una dirección con el nombre de una marca o de un organismo sirve para engañar: no se da a quien se anota solo. */
const BRANDS = new Set(
  [
    'banco bancos galicia santander bbva macro nacion provincia hsbc icbc supervielle brubank uala naranja',
    'visa mastercard amex cabal paypal modo mercado mercadopago mercadolibre pagofacil rapipago',
    'afip arca anses pami renaper gob gobierno argentina',
    'google gmail facebook instagram whatsapp telegram tiktok netflix apple microsoft amazon',
  ].flatMap((line) => line.split(' ')),
);
const looksLikeBrand = (slug) => slug.split('-').some((word) => BRANDS.has(word));
const TRIES = 30;

/**
 * La dirección que elige quien se anota: si está libre y, si no, una parecida. Las de la Agenda son del mismo dominio
 * (<dirección>.entreturno.com.ar): con AGENDA_URL se le pregunta a la Agenda si la tiene alguien. Si no contesta, no se da ninguna:
 * peor es que dos páginas queden con la misma.
 */
export function createAddressService({ env, logger, sitesService, fetchFn = fetch }) {
  async function assertFreeInAgenda(slug) {
    if (!env.AGENDA_URL) return;
    let answer;
    try {
      const res = await fetchFn(`${env.AGENDA_URL}/api/signup/address?slug=${encodeURIComponent(slug)}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`La Agenda respondió ${res.status}`);
      answer = await res.json();
    } catch (err) {
      logger.error({ err }, 'No se pudo revisar la dirección en la Agenda');
      throw new AppError(
        503,
        'SIN_REVISAR',
        'No pudimos revisar esa dirección. Probá de nuevo en un momento.',
      );
    }
    if (!answer.free) throw conflict(`La dirección "${slug}" ya la usa otra página.`);
  }

  async function assertUsable(slug) {
    if (looksLikeBrand(slug)) throw conflict('Esa dirección se presta a confusión: elegí otra.');
    await sitesService.assertFreeSlug(slug);
    await assertFreeInAgenda(slug);
  }

  /** Por qué no se puede usar, o null si está libre. */
  const problemWith = (slug) =>
    assertUsable(slug).then(
      () => null,
      (err) => {
        if (err instanceof AppError && err.status < 500) return err.message;
        throw err;
      },
    );
  const isUsable = async (slug) => !(await problemWith(slug));

  /** Una parecida que esté libre: consultorio-sur-2, consultorio-sur-3… */
  async function similarTo(slug) {
    const base =
      looksLikeBrand(slug) || slug.length < 2 ? 'consultorio' : slug.slice(0, 36).replace(/-+$/, '');
    for (let n = 2; n < TRIES; n++) if (await isUsable(`${base}-${n}`)) return `${base}-${n}`;
    throw conflict('Esa dirección ya la usan muchos: elegí otra.');
  }

  /** Mientras la escribe: { free, message, similar }. */
  async function check(slug) {
    const message = await problemWith(slug);
    return message ? { free: false, message, similar: await similarTo(slug) } : { free: true };
  }

  return { assertUsable, isUsable, similarTo, check };
}
