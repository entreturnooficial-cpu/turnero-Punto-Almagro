import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import { historyQuery, simulateBody } from '../validations/payments.validation.js';
import { AppError, unauthorized } from '../handlers/errors/custom-error.js';
import { isValidSignature } from '../adapters/mercadopago.adapter.js';

/** /api/payments: aviso de Mercado Pago, estado de un pago, lo que entró y se devolvió en un mes, y simulador de desarrollo. */
export function paymentsController({ env, logger, paymentsService, mpAccountService, ledgerService }) {
  const router = Router();

  router.post('/mp/webhook', async (req, res) => {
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
      await paymentsService.handleNotification(String(dataId));
      res.sendStatus(200);
    } catch (err) {
      logger.error({ err, dataId }, 'No se pudo procesar el aviso de Mercado Pago');
      res.sendStatus(500); // MP reintenta
    }
  });

  /* ---------- Cuenta de Mercado Pago del consultorio (la conecta la administradora) ---------- */

  router.get('/mp/account', requireAuth, requireRole('admin'), async (_req, res) => {
    res.json(await mpAccountService.status());
  });

  /** Devuelve la dirección de Mercado Pago a la que va la administradora a autorizar. */
  router.post('/mp/account/connect', requireAuth, requireRole('admin'), async (req, res) => {
    res.json(await mpAccountService.startConnect(req.user));
  });

  /** Vuelta de Mercado Pago después de autorizar: guarda la cuenta y vuelve a Ajustes. */
  router.get('/mp/oauth/callback', requireAuth, requireRole('admin'), async (req, res) => {
    const back = (q) => res.redirect(302, `${env.CLIENT_URL}/admin/ajustes?${new URLSearchParams(q)}`);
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

  /** Pagos → «Lo que entró y lo que se devolvió»: un mes, por el día en que se pagó o se devolvió. */
  router.get(
    '/history',
    requireAuth,
    requireRole('admin'),
    validate({ query: historyQuery }),
    async (req, res) => {
      res.json(await ledgerService.history(req.valid.query.month));
    },
  );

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
