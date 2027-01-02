import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole, optionalAuth } from '../middlewares/auth.middleware.js';
import {
  registerSchema,
  loginSchema,
  forgotSchema,
  resetSchema,
  confirmSchema,
  resendSchema,
  privacyAcceptSchema,
  profileSchema,
  changePasswordSchema,
} from '../validations/auth.validation.js';
import { setSessionCookie, clearSessionCookie } from '../utils/session.util.js';

/** /api/auth */
export function authController({ env, authService }) {
  const router = Router();
  // Para la constancia del aviso de datos personales.
  const meta = (req) => ({ ip: req.ip, userAgent: String(req.get('user-agent') ?? '').slice(0, 200) });
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.isTest ? 1000 : 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      error: { code: 'TOO_MANY', message: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' },
    },
  });

  /** Pedir acceso: crea la cuenta y manda el mail para confirmarla (no entra hasta confirmar). */
  router.post('/register', limiter, validate({ body: registerSchema }), async (req, res) => {
    res.status(201).json(await authService.register(req.valid.body, meta(req)));
  });

  /** El link del mail: confirma la cuenta y deja entrar. */
  router.post('/confirm', limiter, validate({ body: confirmSchema }), async (req, res) => {
    const user = await authService.confirmEmail(req.valid.body);
    setSessionCookie(res, env, user);
    res.json({ user });
  });

  router.post('/resend-confirmation', limiter, validate({ body: resendSchema }), async (req, res) => {
    await authService.resendConfirmation(req.valid.body);
    res.json({ message: 'Si el mail tiene una cuenta sin confirmar, te mandamos otro link.' });
  });

  /** Aceptar el aviso de datos personales vigente (por ejemplo, si cambió). */
  router.post('/privacy', requireAuth, validate({ body: privacyAcceptSchema }), async (req, res) => {
    res.json(await authService.acceptPrivacy(req.user, req.valid.body, meta(req)));
  });

  router.post('/login', limiter, validate({ body: loginSchema }), async (req, res) => {
    const user = await authService.login(req.valid.body);
    setSessionCookie(res, env, user);
    res.json({ user });
  });

  router.post('/logout', (_req, res) => {
    clearSessionCookie(res, env);
    res.status(204).end();
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  /** La profesional cambia su teléfono o su domicilio fiscal, también si su cuenta no está aprobada. */
  router.patch(
    '/me',
    requireAuth,
    requireRole('tenant'),
    validate({ body: profileSchema }),
    async (req, res) => {
      res.json({ user: await authService.updateProfile(req.user, req.valid.body) });
    },
  );

  /** Cambiar la contraseña. Si la actual no es esa contesta 400: para la página, un 401 es que se venció la sesión. */
  router.post(
    '/password',
    limiter,
    requireAuth,
    validate({ body: changePasswordSchema }),
    async (req, res) => {
      const user = await authService.changePassword(req.user, req.valid.body);
      setSessionCookie(res, env, user);
      res.json({ user });
    },
  );

  /** Para el front al abrir la app: el usuario de la sesión, o null si no hay (sin error 401). */
  router.get('/session', optionalAuth, (req, res) => {
    if (req.renew) setSessionCookie(res, env, req.renew);
    res.json({ user: req.user });
  });

  router.post('/forgot', limiter, validate({ body: forgotSchema }), async (req, res) => {
    await authService.forgotPassword(req.valid.body);
    res.json({ message: 'Si el mail tiene una cuenta, te mandamos un link para restablecer la contraseña.' });
  });

  router.post('/reset', limiter, validate({ body: resetSchema }), async (req, res) => {
    const user = await authService.resetPassword(req.valid.body);
    setSessionCookie(res, env, user);
    res.json({ user });
  });

  return router;
}
