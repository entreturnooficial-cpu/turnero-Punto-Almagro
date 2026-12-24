import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { router } from './router/index.js';
import { requestLogger } from './middlewares/logger.middleware.js';
import { notFoundHandler, errorHandler } from './middlewares/error.middleware.js';
import { createServices } from './configs/services.config.js';

/** Arma la app de Express. No abre puertos ni conecta la base: eso lo hace index.js (y los tests). */
export function createApp({ env, logger, services = createServices({ env, logger }) }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.locals.env = env;

  app.use(helmet());
  // La página de cada consultorio le habla a la API por su misma dirección (un proxy), así que CORS casi
  // no se usa: queda para el desarrollo y por si la API se publica en una dirección aparte.
  const allowed = (origin) => {
    if (!origin || origin === env.CLIENT_URL) return true;
    try {
      const { protocol, hostname } = new URL(origin);
      return Boolean(env.SITE_DOMAIN) && protocol === 'https:' && hostname.endsWith(`.${env.SITE_DOMAIN}`);
    } catch {
      return false;
    }
  };
  app.use(cors({ origin: (origin, done) => done(null, allowed(origin)), credentials: true }));
  app.use(requestLogger({ env, logger }));
  app.use('/api/signup/trials', express.json({ limit: '1mb' })); // trae la foto de la entrada
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  router(app, { env, logger, ...services });

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
