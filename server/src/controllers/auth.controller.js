import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, optionalAuth } from '../middlewares/auth.middleware.js';
import {
  registerSchema,
  loginSchema,
  forgotSchema,
  resetSchema,
  confirmSchema,
  resendSchema,
  privacyAcceptSchema,
  passSchema,
} from '../validations/auth.validation.js';
import { setSessionCookie, clearSessionCookie } from '../utils/session.util.js';

/** /api/auth */
export function authController({ env, authService }) {
  const router = Router();
  // Para la constancia del aviso de datos personales.
  const meta = (req) => ({
    ip: req.clientIp ?? req.ip,
    userAgent: String(req.get('user-agent') ?? '').slice(0, 200),
  });
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.isTest ? 1000 : 20,
    // Por consultorio y por persona (detrás del proxy de la página, la IP es la que él informa).
    keyGenerator: (req) => `${req.site?.slug ?? ''}|${ipKeyGenerator(req.clientIp ?? req.ip ?? '')}`,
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

  /** Llegar con un pase desde el alta o desde «Iniciar sesión» de Entreturno (signup.controller.js). */
  router.post('/pass', limiter, validate({ body: passSchema }), async (req, res) => {
    const user = await authService.enterWithPass(req.valid.body);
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

  /** Para el front al abrir la app: el usuario de la sesión, o null si no hay (sin error 401). */
  router.get('/session', optionalAuth, (req, res) => {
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
