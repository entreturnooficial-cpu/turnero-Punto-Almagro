import pino from 'pino';

export function createLogger(env) {
  return pino({
    level: env.isTest ? 'silent' : env.isProd ? 'info' : 'debug',
    redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  });
}
