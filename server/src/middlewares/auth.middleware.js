import { unauthorized, forbidden } from '../handlers/errors/custom-error.js';
import { SESSION_COOKIE, verifySession } from '../utils/session.util.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { currentSite } from '../utils/site-context.util.js';
import { catalogDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { User } from '../DAO/mongo/models/index.js';

/**
 * Exige una sesión válida. Lee el usuario de la base en cada petición, así un cambio de estado
 * (suspensión) o de contraseña se aplica al instante y no cuando vence el token.
 */
async function sessionUser(req) {
  const token = req.cookies?.[SESSION_COOKIE];
  const payload = token && verifySession(req.app.locals.env, token);
  if (!payload) return { user: null, expired: false };
  // Una sesión de otro consultorio (o de antes de que hubiera consultorios) acá no es nadie.
  const site = req.site ?? currentSite();
  if (!site || String(payload.site) !== String(site._id)) return { user: null, expired: false };
  const user = await userDao.findByIdForSession(payload.sub);
  if (!user || user.tokenVersion !== payload.v) return { user: null, expired: true };
  if (user.role === 'admin' && req.get('X-Vista')) {
    return { user: await exampleTenant(req.get('X-Vista')), expired: false };
  }
  return { user, expired: false };
}

/**
 * «Verla como profesional» (client: shared/preview.js): la administradora mira su página como un profesional aprobado que
 * no existe. No se guarda en ningún lado y solo puede mirar (requireAuth). `view`: la categoría con la que mira, o cualquier otra
 * cosa para la primera.
 */
async function exampleTenant(view) {
  const categories = await catalogDao.listCategories();
  const category = categories.find((c) => String(c._id) === view) ?? categories[0];
  const user = new User({
    role: 'tenant',
    status: 'aprobado',
    name: 'Profesional de ejemplo',
    email: 'profesional@ejemplo.com',
    emailVerified: true,
    category: category?._id,
  });
  user.$locals.preview = true;
  return user;
}

export async function requireAuth(req, _res, next) {
  const { user, expired } = await sessionUser(req);
  if (!user) return next(expired ? unauthorized('Tu sesión venció. Ingresá de nuevo.') : unauthorized());
  if (user.$locals.preview && req.method !== 'GET') {
    return next(
      forbidden('Estás viendo tu página como un profesional: desde acá no se reserva ni se cambia nada.'),
    );
  }
  req.user = user;
  next();
}

/** Como requireAuth, pero sin sesión sigue igual con req.user = null (para saber si hay alguien logueado). */
export async function optionalAuth(req, _res, next) {
  req.user = (await sessionUser(req)).user;
  next();
}

export function requireRole(role) {
  return (req, _res, next) => (req.user?.role === role ? next() : next(forbidden()));
}

/** Solo inquilinos aprobados (o la administradora) pueden operar: RN01. */
export function requireApproved(req, _res, next) {
  if (req.user?.role === 'admin' || req.user?.status === 'aprobado') return next();
  const msg = {
    pendiente: 'Tu cuenta todavía está en revisión. Te avisamos por mail cuando esté aprobada.',
    rechazado: 'Tu solicitud no fue aprobada. Comunicate con la administración.',
    suspendido: 'Tu cuenta está suspendida. Comunicate con la administración.',
  };
  next(forbidden(msg[req.user?.status] || 'Tu cuenta no está habilitada para reservar.'));
}
