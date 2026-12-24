import crypto from 'node:crypto';
import { siteDao } from '../DAO/mongo/site-mongo.dao.js';
import { BRAND_RE, RESERVED_SLUGS, SLUG_RE } from '../DAO/mongo/schemas/site.schema.js';
import { requireSite, runInSite } from '../utils/site-context.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';

/** Cuánto se recuerda de quién es una dirección (se consulta en cada pedido). */
const CACHE_MS = 30 * 1000;

const sameSecret = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Los consultorios: de quién es cada dirección, qué dirección tiene cada uno y el alta.
 *
 * Cada consultorio entra por su dirección: <slug>.<SITE_DOMAIN> (por ejemplo puntoalmagro.entreturno.com.ar).
 * La página y la API se ven en la misma dirección: un proxy le pasa a este servidor los pedidos a /api y le
 * dice desde qué dirección se entró (cabecera X-Site-Host). Con PROXY_SECRET, solo se le cree a ese proxy.
 * En la compu sirven las direcciones <slug>.localhost, y DEFAULT_SITE cubre las que no nombran a ninguno
 * (localhost a secas, la dirección de prueba del hosting).
 */
export function createSitesService({ env, logger }) {
  const cache = new Map(); // slug → { site, until }

  /** "puntoalmagro.entreturno.com.ar:443" → "puntoalmagro". Solo un nivel: a.b.entreturno.com.ar no vale. */
  function slugFromHost(host) {
    const name = String(host ?? '')
      .trim()
      .toLowerCase()
      .replace(/:\d+$/, '')
      .replace(/\.$/, '');
    for (const domain of [env.SITE_DOMAIN, 'localhost']) {
      if (!domain || !name.endsWith(`.${domain}`)) continue;
      const label = name.slice(0, -domain.length - 1);
      return SLUG_RE.test(label) ? label : null;
    }
    return null;
  }

  const viaProxy = (req) =>
    Boolean(env.PROXY_SECRET) && sameSecret(req.get('x-proxy-secret'), env.PROXY_SECRET);

  /** Desde qué dirección se entró, o undefined si el pedido no vino por donde tiene que venir. */
  function hostOf(req) {
    if (env.PROXY_SECRET) return viaProxy(req) ? (req.get('x-site-host') ?? '') : undefined;
    return req.get('x-site-host') ?? req.get('x-forwarded-host') ?? req.get('host') ?? '';
  }

  /** La IP de quien hizo el pedido (detrás del proxy de la página, la que él informa). */
  const clientIp = (req) => (viaProxy(req) && req.get('x-client-ip')) || req.ip;

  /** El consultorio de una dirección: la vigente o, si no, una que tuvo antes (solo si es de uno solo). */
  async function resolve(slug, now = Date.now()) {
    const hit = cache.get(slug);
    if (hit && hit.until > now) return hit.site;
    let site = await siteDao.findBySlug(slug);
    if (!site) {
      const old = await siteDao.findByOldSlug(slug);
      site = old.length === 1 ? old[0] : null;
    }
    if (site && !site.active) site = null;
    cache.set(slug, { site, until: now + CACHE_MS });
    return site;
  }

  async function fromRequest(req) {
    const host = hostOf(req);
    if (host === undefined) return null;
    const slug = slugFromHost(host) ?? env.DEFAULT_SITE ?? null;
    return slug ? resolve(slug) : null;
  }

  /** La dirección completa de un consultorio (para los enlaces de los mails y las vueltas de Mercado Pago). */
  const urlOf = (site) => env.SITE_URL.replaceAll('{slug}', site.slug);
  const currentUrl = () => urlOf(requireSite('Armar un enlace'));

  /** Lo que cualquiera puede saber de un consultorio: es lo que muestra la página antes de entrar. */
  const publicInfo = (site) => ({
    slug: site.slug,
    name: site.name,
    subtitle: site.subtitle ?? '',
    tagline: site.tagline ?? '',
    accreditation: site.accreditation ?? '',
    brand: site.brand ?? '',
    theme: { color: site.theme?.color ?? '', letter: site.theme?.letter ?? 'moderna' },
    // Cambia con cada foto, para que el navegador no muestre la anterior. Vacío: no tiene.
    cover: site.cover?.key?.match(/-([0-9a-f]{8})\.\w+$/)?.[1] ?? '',
    contact: {
      address: site.contact?.address ?? '',
      phone: site.contact?.phone ?? '',
      instagram: site.contact?.instagram ?? '',
    },
    url: urlOf(site),
  });

  /** Corre fn adentro de cada consultorio activo. Lo que falle en uno no frena a los demás. */
  async function forEachSite(name, fn) {
    const results = [];
    for (const site of await siteDao.findActive()) {
      try {
        results.push(await runInSite(site, () => fn(site)));
      } catch (err) {
        logger.error({ err, site: site.slug }, `Falló "${name}" en ${site.slug}`);
      }
    }
    return results;
  }

  async function assertFreeSlug(slug, exceptId = null) {
    if (!SLUG_RE.test(slug)) {
      throw badRequest('La dirección lleva solo letras, números y guiones (de 2 a 40), sin espacios.');
    }
    if (RESERVED_SLUGS.has(slug)) throw badRequest(`"${slug}" es una dirección reservada: elegí otra.`);
    const taken = [await siteDao.findBySlug(slug), ...(await siteDao.findByOldSlug(slug))].filter(Boolean);
    if (taken.some((s) => String(s._id) !== String(exceptId))) {
      throw conflict(`La dirección "${slug}" ya es (o fue) de otro consultorio.`);
    }
  }

  const cleanSlug = (slug) =>
    String(slug ?? '')
      .trim()
      .toLowerCase();

  /** La carpeta del logo: vacía (marca genérica) o /marcas/<algo>. */
  function cleanBrand(brand) {
    const clean = String(brand ?? '')
      .trim()
      .replace(/\/+$/, '');
    if (!BRAND_RE.test(clean)) {
      throw badRequest('La carpeta del logo tiene que ser /marcas/<nombre>, con letras, números y guiones.');
    }
    return clean;
  }

  /** Los textos y el logo, limpios. Lo que no viene queda como está (undefined). */
  const brandPatch = ({ subtitle, tagline, accreditation, brand }) => ({
    ...(subtitle !== undefined && { subtitle: String(subtitle).trim() }),
    ...(tagline !== undefined && { tagline: String(tagline).trim() }),
    ...(accreditation !== undefined && { accreditation: String(accreditation).trim() }),
    ...(brand !== undefined && { brand: cleanBrand(brand) }),
  });

  /** oldSlugs: direcciones que el consultorio ya usaba antes (siguen entrando y llevan a la vigente). */
  async function create({
    slug,
    name,
    subtitle = '',
    tagline = '',
    accreditation = '',
    brand = '',
    oldSlugs = [],
    theme,
    contact,
    plan = null,
  }) {
    const clean = cleanSlug(slug);
    const old = [...new Set(oldSlugs.map(cleanSlug))].filter((s) => s !== clean);
    for (const s of [clean, ...old]) await assertFreeSlug(s);
    if (!String(name ?? '').trim()) throw badRequest('Falta el nombre del consultorio.');
    const site = await siteDao.create({
      slug: clean,
      oldSlugs: old,
      name: String(name).trim(),
      ...brandPatch({ subtitle, tagline, accreditation, brand }),
      theme,
      contact,
      plan,
    });
    cache.clear();
    return site;
  }

  /** Nombre, descripción corta, lema, habilitaciones, carpeta del logo, color, letra y contacto. */
  async function update(site, { name, theme = {}, contact = {}, ...rest }) {
    const patch = brandPatch(rest);
    for (const [k, v] of Object.entries(theme)) patch[`theme.${k}`] = v;
    for (const [k, v] of Object.entries(contact)) patch[`contact.${k}`] = v;
    if (name !== undefined) {
      if (!String(name).trim()) throw badRequest('El consultorio tiene que tener un nombre.');
      patch.name = String(name).trim();
    }
    const updated = Object.keys(patch).length ? await siteDao.update(site._id, patch) : site;
    cache.clear();
    return updated;
  }

  /** Le pone hasta cuándo tiene cubierta la página, o null para no cobrarle (scripts/site-plan.js). */
  async function setPlan(site, plan) {
    const updated = await siteDao.update(site._id, { plan });
    cache.clear();
    return updated;
  }

  async function setCover(site, cover) {
    const updated = await siteDao.update(site._id, { cover });
    cache.clear();
    return updated;
  }

  /** Deshace un alta que quedó a medio hacer. */
  async function discard(site) {
    await siteDao.discard(site._id);
    cache.clear();
  }

  /** Cambia la dirección. La anterior sigue entrando y la página lleva a la nueva. */
  async function rename(site, newSlug) {
    const clean = String(newSlug ?? '')
      .trim()
      .toLowerCase();
    if (clean === site.slug) return site;
    await assertFreeSlug(clean, site._id);
    const updated = await siteDao.rename(site._id, site.slug, clean);
    if (!updated) throw conflict('El consultorio cambió mientras lo renombrabas. Probá de nuevo.');
    cache.clear();
    return updated;
  }

  return {
    slugFromHost,
    fromRequest,
    resolve,
    clientIp,
    urlOf,
    currentUrl,
    publicInfo,
    forEachSite,
    create,
    update,
    rename,
    setPlan,
    setCover,
    discard,
    assertFreeSlug,
    findBySlug: (slug) => siteDao.findBySlug(slug),
    findById: (id) => siteDao.findById(id),
    list: () => siteDao.findAll(),
    forget: () => cache.clear(),
  };
}
