import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { validate } from '../middlewares/validate.middleware.js';
import { accessBody, addressQuery, forgotBody, trialBody } from '../validations/signup.validation.js';
import { PRICES, TRIAL_DAYS } from '../utils/constants/plan.constants.js';

/**
 * /api/signup: empezar la prueba gratis y entrar sin acordarse de la dirección. No es de ningún consultorio: se usa en
 * consultorios.entreturno.com.ar.
 */
export function signupController({ env, sitesService, addressService, signupService }) {
  const router = Router();
  router.use((req, res, next) => {
    req.clientIp = sitesService.clientIp(req);
    res.set('Cache-Control', 'no-store');
    next();
  });
  const limit = (minutes, max, { shared = false, message } = {}) =>
    rateLimit({
      windowMs: minutes * 60 * 1000,
      limit: env.isTest ? 1000 : max,
      keyGenerator: (req) => (shared ? 'todos' : ipKeyGenerator(req.clientIp ?? '')),
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        error: {
          code: 'TOO_MANY',
          message: message ?? 'Demasiados intentos. Esperá unos minutos y probá de nuevo.',
        },
      },
    });

  /** ¿Está libre esa dirección? */
  router.get('/address', limit(5, 100), validate({ query: addressQuery }), async (req, res) => {
    res.json(await addressService.check(req.valid.query.slug));
  });

  /** Cuánto dura la prueba y cuánto sale después. */
  router.get('/plans', (_req, res) => {
    res.json({ trialDays: TRIAL_DAYS, prices: PRICES });
  });

  /** Crea la página y devuelve a dónde ir para entrar al panel. */
  router.post(
    '/trials',
    limit(60, 8),
    limit(24 * 60, 40, { shared: true, message: 'Hoy se anotó mucha gente. Probá de nuevo mañana.' }),
    validate({ body: trialBody }),
    async (req, res) => {
      const { website, ...data } = req.valid.body;
      // Ese campo no se ve en la página: si vino completo, es un robot. Se le contesta como si hubiera andado.
      res.status(201).json(website ? { url: 'https://entreturno.com.ar' } : await signupService.start(data));
    },
  );

  router.post('/enter', limit(15, 15), validate({ body: accessBody }), async (req, res) => {
    res.json(await signupService.enter(req.valid.body));
  });

  router.post('/forgot', limit(60, 6), validate({ body: forgotBody }), async (req, res) => {
    await signupService.forgot(req.valid.body);
    res.status(204).end();
  });

  return router;
}
