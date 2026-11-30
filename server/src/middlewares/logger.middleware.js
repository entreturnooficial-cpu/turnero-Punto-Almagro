import { pinoHttp } from 'pino-http';

/** Log de cada petición (req.log queda disponible en controllers y services). */
export const requestLogger = ({ env, logger }) => pinoHttp({ logger, autoLogging: !env.isTest });
