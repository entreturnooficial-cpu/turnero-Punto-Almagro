import bcrypt from 'bcryptjs';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { catalogDao, legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { siteDao } from '../DAO/mongo/site-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { AppError, conflict, notFound, unauthorized } from '../handlers/errors/custom-error.js';
import { DEFAULT_SETTINGS } from '../utils/constants/settings.constants.js';
import * as T from '../utils/mail-templates.util.js';
import { newTrial, planState } from '../utils/plan.util.js';
import { signEntry } from '../utils/session.util.js';
import { requireSite, runInSite, runUnscoped } from '../utils/site-context.util.js';
import { localNow } from '../utils/time.util.js';
import { DUMMY_HASH, hashPassword } from './auth.service.js';
import { ADDRESS_GAP } from '../utils/constants/settings.constants.js';
import { privacyTextFor } from './site-import.service.js';

/** Con qué arranca quien no armó nada antes: lo cambia en Ajustes. */
const FIRST_BOXES = [{ name: 'Box 1', desc: '', pricePerHour: DEFAULT_SETTINGS.pricePerHour }];

/** ¿Se puede anotar alguien? Hace falta a quién avisarle y que salgan los mails. */
export const signupIsOpen = (env) => Boolean(env.SIGNUP_OWNER) && (env.features.resend || !env.isProd);

/**
 * El alta de un consultorio que se anota solo, y la prueba gratis. Es el «Crear ahora» de entreturno.com.ar/alquiler: la página
 * arranca con lo que armó ahí (boxes, precios, horarios, seña, reglamento, color…) y entra a su panel en el momento.
 * Cuando termina la prueba deja de tomar reservas nuevas; no se borra nada (utils/plan.util.js).
 */
export function createSignupService({
  env,
  logger,
  clock,
  mailer,
  notifier,
  sitesService,
  addressService,
  authService,
  coverService,
}) {
  const today = () => localNow(clock()).date;

  /** Un mail de Entreturno, no de un consultorio. */
  const tellEntreturno = ([subject, text, look]) =>
    mailer.send({ to: env.SIGNUP_OWNER, subject, text, look }).catch((err) => {
      logger.error({ err }, 'No se pudo avisar a Entreturno');
    });

  /** La dirección de su panel, con un pase para entrar sin volver a escribir la contraseña. Va después del #: no queda en ningún registro. */
  const entryTo = (site, user) => `${sitesService.urlOf(site)}/entrar#${signEntry(env, user)}`;

  /** Las cuentas de administración con ese mail, en consultorios que siguen activos. */
  async function ownersOf(email) {
    const users = await runUnscoped(() => userDao.findAdminsByEmail(email));
    const pages = await Promise.all(
      users.map(async (user) => ({ user, site: await sitesService.findById(user.site) })),
    );
    return pages.filter(({ site }) => site?.active);
  }

  async function fill(site, { name, email, password, phone, setup }) {
    const { settings = {}, machines = [], contact = {} } = setup;
    const boxes = setup.boxes?.length ? setup.boxes : FIRST_BOXES;
    const base = Math.min(...boxes.map((b) => b.pricePerHour));
    const saved = await settingsDao.getOrCreate({
      ...DEFAULT_SETTINGS,
      depositCap: null, // en la página de prueba no hay tope: que no aparezca uno que no puso
      ...settings,
      pricePerHour: base,
      priceByCategory: false, // se prende en Ajustes → Boxes
      billing: { ...DEFAULT_SETTINGS.billing, ...settings.billing },
      privacyText: privacyTextFor({ responsible: name, address: contact.address || ADDRESS_GAP, email }),
    });
    await legalDao.saveTermsVersion(saved.termsVersion, saved.terms);
    await catalogDao.createCategory({ name: 'Profesionales', pricePerHour: base, order: 1 });
    for (const [i, b] of boxes.entries()) await boxDao.create({ ...b, order: i + 1 });
    for (const [i, m] of machines.entries()) await catalogDao.createMachine({ ...m, order: i + 1 });
    return userDao.create({
      role: 'admin',
      status: 'aprobado',
      name,
      email,
      phone,
      emailVerified: true,
      passwordHash: await hashPassword(password),
    });
  }

  /**
   * exact: la dirección la escribió, así que es esa o ninguna. Si salió sola del nombre y está ocupada, va una parecida.
   * Devuelve a dónde ir.
   */
  async function start({ slug, exact, business, setup, ...who }) {
    if (!signupIsOpen(env)) throw notFound('Por ahora no se puede empezar una prueba desde acá.');
    if ((await ownersOf(who.email)).length) {
      throw new AppError(409, 'YA_TIENE_PAGINA', 'Ya hay una página con ese mail. Entrá con tu contraseña.');
    }
    const cuit = setup.settings?.billing?.cuit;
    if (cuit && (await settingsDao.cuitInUse(cuit))) {
      throw conflict(
        'El CUIT que pusiste ya está en otro consultorio. Cambialo o borralo en la página de prueba y tocá «Crear ahora» de nuevo.',
      );
    }
    if (exact) await addressService.assertUsable(slug);
    const address =
      exact || (await addressService.isUsable(slug)) ? slug : await addressService.similarTo(slug);
    const site = await sitesService
      .create({
        slug: address,
        name: business,
        subtitle: setup.subtitle,
        theme: setup.theme,
        contact: { phone: who.phone, ...setup.contact },
        plan: newTrial(today()),
      })
      .catch((err) => {
        throw err.code === 11000 ? conflict('Esa dirección se acaba de ocupar. Elegí otra.') : err;
      });
    return runInSite(site, async () => {
      let user;
      try {
        user = await fill(site, { ...who, setup });
      } catch (err) {
        await sitesService.discard(site); // a medio hacer no sirve: que la dirección quede libre y pruebe de nuevo
        throw err;
      }
      if (setup.cover) {
        // Si la foto falla, la página se crea igual: la sube de nuevo en Ajustes.
        await coverService
          .save(site, Buffer.from(setup.cover.split(',')[1], 'base64'))
          .catch((err) => logger.warn({ err, site: site.slug }, 'No se pudo guardar la foto de la entrada'));
      }
      const url = sitesService.urlOf(site);
      await notifier.notify(user, ...T.bienvenida(user, site, url));
      await tellEntreturno(T.pruebaNueva({ ...who, business: site.name, url, until: site.plan.until }));
      return { url: entryTo(site, user) };
    });
  }

  /** Iniciar sesión sin acordarse de la dirección: con el mail y la contraseña del panel. Devuelve las páginas en las que entra. */
  async function enter({ email, password }) {
    const owners = await ownersOf(email);
    const mine = [];
    for (const { user, site } of owners) {
      if (await bcrypt.compare(password, user.passwordHash)) {
        mine.push({ name: site.name, address: sitesService.urlOf(site), url: entryTo(site, user) });
      }
    }
    if (!owners.length) await bcrypt.compare(password, DUMMY_HASH); // que tarde lo mismo haya o no una cuenta
    if (!mine.length) throw unauthorized('El mail o la contraseña no son correctos.');
    return { pages: mine };
  }

  /** «Olvidé mi contraseña»: le llega el link de cada página. Contesta igual haya o no una con ese mail. */
  async function forgot({ email }) {
    for (const { site } of await ownersOf(email)) {
      await runInSite(site, () => authService.forgotPassword({ email }));
    }
  }

  /** Una vez por día, en cada consultorio: avisa que se termina la prueba y que se terminó. Cada aviso sale una sola vez. */
  async function warn() {
    const site = await siteDao.findById(requireSite('Avisar por la prueba')._id);
    const { state, daysLeft, until, paid } = planState(site.plan, today());
    const key =
      state === 'pausado' ? 'terminado' : state === 'prueba' && daysLeft <= 1 ? 'por_terminar' : null;
    if (!key || !(await siteDao.takePlanNotice(site._id, `${key}:${until}`))) return 0;
    await notifier.notifyAdmins(...T.avisoDelPlan(key, { until, paid }));
    if (key === 'terminado' && env.SIGNUP_OWNER) {
      await tellEntreturno(T.pruebaTerminada({ name: site.name, url: sitesService.urlOf(site), paid }));
    }
    return 1;
  }

  return { start, enter, forgot, warn };
}
