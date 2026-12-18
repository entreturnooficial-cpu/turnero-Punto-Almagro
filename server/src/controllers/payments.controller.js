import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import { simulateBody } from '../validations/payments.validation.js';
import { AppError, unauthorized } from '../handlers/errors/custom-error.js';
import { isValidSignature } from '../adapters/mercadopago.adapter.js';
import { runInSite } from '../utils/site-context.util.js';

/**
 * /api/payments/mp: lo que manda Mercado Pago. No entra por la dirección de un consultorio, así que acá se
 * averigua de cuál es antes de hacer nada.
 */
export function mpInboundController({ env, logger, paymentsService, mpAccountService, sitesService }) {
  const router = Router();

  /** De qué consultorio es un aviso: lo dice su dirección (?site=…) o, si no, la cuenta que cobró. */
  async function siteOfNotification(req) {
    const slug = typeof req.query.site === 'string' ? req.query.site.toLowerCase() : '';
    const bySlug = slug ? await sitesService.resolve(slug) : null;
    if (bySlug) return bySlug;
    const mpUser = req.body?.user_id;
    return mpUser ? mpAccountService.siteOfMpUser(String(mpUser)) : null;
  }

  router.post('/webhook', async (req, res) => {
    const type = req.query.type ?? req.query.topic ?? req.body?.type;
    const dataId = req.query['data.id'] ?? req.body?.data?.id ?? req.query.id;
    if (env.MP_WEBHOOK_SECRET) {
      const ok = isValidSignature({
        secret: env.MP_WEBHOOK_SECRET,
        signature: req.get('x-signature'),
        requestId: req.get('x-request-id'),
        dataId,
      });
      if (!ok) throw unauthorized('Firma inválida.');
    }
    if (type !== 'payment' || !dataId) return res.sendStatus(200); // otros avisos no nos interesan
    try {
      const site = await siteOfNotification(req);
      if (!site) {
        logger.warn({ dataId }, 'Aviso de Mercado Pago que no es de ningún consultorio');
        return res.sendStatus(200);
      }
      await runInSite(site, () => paymentsService.handleNotification(String(dataId)));
      res.sendStatus(200);
    } catch (err) {
      logger.error({ err, dataId }, 'No se pudo procesar el aviso de Mercado Pago');
      res.sendStatus(500); // MP reintenta
    }
  });

  /**
   * Vuelta de Mercado Pago después de autorizar la cuenta. Es una sola dirección para todos los consultorios
   * (la que se carga en la aplicación de Mercado Pago): acá solo se mira de cuál es el pedido y se lo manda a
   * su página, donde está la sesión de la administradora y se termina de conectar (/mp/oauth/callback).
   */
  router.get('/oauth/return', async (req, res) => {
    const site = await mpAccountService.siteOfState(req.query.state);
    if (!site) {
      return res
        .status(400)
        .type('text/plain; charset=utf-8')
        .send('El pedido para conectar Mercado Pago venció o ya se usó. Volvé a Ajustes y probá de nuevo.');
    }
    const query = new URLSearchParams();
    for (const k of ['code', 'state', 'error'])
      if (typeof req.query[k] === 'string') query.set(k, req.query[k]);
    res.redirect(302, `${sitesService.urlOf(site)}/api/payments/mp/oauth/callback?${query}`);
  });

  return router;
}

/** /api/payments: la cuenta de Mercado Pago del consultorio, el estado de un pago y el simulador de desarrollo. */
export function paymentsController({ logger, paymentsService, mpAccountService, sitesService }) {
  const router = Router();

  /* ---------- Cuenta de Mercado Pago del consultorio (la conecta la administradora) ---------- */

  router.get('/mp/account', requireAuth, requireRole('admin'), async (_req, res) => {
    res.json(await mpAccountService.status());
  });

  /** Devuelve la dirección de Mercado Pago a la que va la administradora a autorizar. */
  router.post('/mp/account/connect', requireAuth, requireRole('admin'), async (req, res) => {
    res.json(await mpAccountService.startConnect(req.user));
  });

  /** Vuelta de Mercado Pago, ya en la página del consultorio (ver /mp/oauth/return): guarda la cuenta y vuelve a Ajustes. */
  router.get('/mp/oauth/callback', requireAuth, requireRole('admin'), async (req, res) => {
    const back = (q) =>
      res.redirect(302, `${sitesService.currentUrl()}/admin/ajustes?${new URLSearchParams(q)}`);
    try {
      await mpAccountService.finishConnect(req.user, {
        code: req.query.code,
        state: req.query.state,
        error: req.query.error,
      });
      back({ mp: 'conectada' });
    } catch (err) {
      logger.warn({ code: err.code, status: err.status }, 'No se pudo conectar la cuenta de Mercado Pago');
      const motivo =
        err instanceof AppError
          ? err.message
          : 'Mercado Pago no aceptó la conexión. Probá de nuevo en un momento.';
      back({ mp: 'error', motivo });
    }
  });

  router.delete('/mp/account', requireAuth, requireRole('admin'), async (_req, res) => {
    await mpAccountService.disconnect();
    res.status(204).end();
  });

  router.get('/checkouts/:id', requireAuth, validate({ params: idParams }), async (req, res) => {
    res.json(
      await paymentsService.checkoutStatus(req.user, req.valid.params.id, { sync: req.query.sync === '1' }),
    );
  });

  router.post(
    '/simulated/:id',
    requireAuth,
    validate({ params: idParams, body: simulateBody }),
    async (req, res) => {
      res.json(await paymentsService.simulate(req.user, req.valid.params.id, req.valid.body.approve));
    },
  );

  return router;
}
