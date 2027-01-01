import { z } from 'zod';
import { badRequest } from '../handlers/errors/custom-error.js';
import { spanishMessage } from '../utils/zod-messages.util.js';

z.config({ customError: spanishMessage });

/**
 * Valida req.params / req.query / req.body con esquemas zod y deja el resultado limpio en req.valid.
 * Uso: router.post('/', validate({ body: schema }), handler)
 */
export function validate(schemas) {
  return (req, _res, next) => {
    req.valid = req.valid || {};
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const result = schemas[part].safeParse(req[part] ?? {});
      if (!result.success) {
        const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
        return next(badRequest(result.error.issues[0].message, details));
      }
      req.valid[part] = result.data;
    }
    next();
  };
}
