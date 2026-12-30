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

  // La página y la API están en dos direcciones del mismo dominio: sin esto el navegador no muestra las fotos.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(requestLogger({ env, logger }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  router(app, { env, logger, ...services });

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return app;
}
