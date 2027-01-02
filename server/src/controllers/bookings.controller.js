import { Router } from 'express';
import { validate } from '../middlewares/validate.middleware.js';
import { requireAuth, requireRole, requireApproved } from '../middlewares/auth.middleware.js';
import { idParams } from '../validations/common.validation.js';
import {
  bookBody,
  adminBookBody,
  cancelBody,
  listBookingsQuery,
  rescheduleBody,
  confirmBoxChangeBody,
  machineParams,
  rentMachineBody,
  rentalStartBody,
  rentalStartQuery,
} from '../validations/bookings.validation.js';
import { balanceBody, balancesBody } from '../validations/payments.validation.js';

/** /api/bookings: reservas, cancelaciones y los pagos de cada reserva. */
export function bookingsController({ bookingsService, cancellationsService, paymentsService }) {
  const router = Router();
  router.use(requireAuth);

  /* ---------- Reservas ---------- */

  /** Reservar (inquilinos aprobados): retiene el turno y devuelve el link de pago de Mercado Pago. */
  router.post('/', requireRole('tenant'), requireApproved, validate({ body: bookBody }), async (req, res) => {
    await paymentsService.assertCanCharge();
    const result = await bookingsService.book(req.user, req.valid.body);
    try {
      result.checkout = await paymentsService.checkoutForBooking(req.user, result.reservations[0].id);
    } catch (err) {
      // La reserva queda retenida igual: el front puede reintentar con POST /:id/checkout.
      req.log.error({ err }, 'No se pudo crear el link de Mercado Pago');
      result.checkout = null;
    }
    res.status(201).json(result);
  });

  /**
   * Reserva cargada por la administradora para un inquilino; con late, de un turno que ya pasó. Devuelve { reservation,
   * mailed, invoiced }: mailed, si salió el mail que le avisa; invoiced, si esa fecha ya se le había facturado.
   */
  router.post('/admin', requireRole('admin'), validate({ body: adminBookBody }), async (req, res) => {
    res.status(201).json(await bookingsService.adminBook(req.valid.body));
  });

  router.get('/mine', async (req, res) => {
    res.json({ reservations: await bookingsService.mine(req.user) });
  });

  router.get('/', requireRole('admin'), validate({ query: listBookingsQuery }), async (req, res) => {
    res.json({ reservations: await bookingsService.list(req.valid.query) });
  });

  /** Para la administradora, de una cancelada va además refundLeft: qué falta devolver, y de eso qué le toca a ella. */
  router.get('/:id', validate({ params: idParams }), async (req, res) => {
    const r = await bookingsService.getFor(req.user, req.valid.params.id);
    const refundLeft = req.user.role === 'admin' && (await cancellationsService.refundLeft(r));
    res.json({ reservation: { ...bookingsService.toDto(r), ...(refundLeft && { refundLeft }) } });
  });

  /** Cuánto saldría ese turno en cada box: para elegir el precio al pasarlo a otro. */
  router.get('/:id/box-prices', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
    res.json({ prices: await bookingsService.boxPrices(req.valid.params.id) });
  });

  /** Cambiar un turno de día (la profesional, con las reglas del consultorio; la administradora, cualquiera). */
  router.post(
    '/:id/reschedule',
    requireApproved,
    validate({ params: idParams, body: rescheduleBody }),
    async (req, res) => {
      res.json({
        reservation: await bookingsService.reschedule(req.user, req.valid.params.id, req.valid.body),
      });
    },
  );

  /** La profesional acepta el box al que la pasaron por un imprevisto. */
  router.post(
    '/:id/box-change/confirm',
    requireRole('tenant'),
    validate({ params: idParams, body: confirmBoxChangeBody }),
    async (req, res) => {
      res.json({
        reservation: await bookingsService.confirmBoxChange(req.user, req.valid.params.id, req.valid.body),
      });
    },
  );

  /* ---------- Máquinas alquiladas por horas ---------- */

  /** A qué horas de ese turno se puede alquilar la máquina. */
  router.get('/:id/machines/:machineId/hours', validate({ params: machineParams }), async (req, res) => {
    const { id, machineId } = req.valid.params;
    res.json(await bookingsService.machineHours(req.user, id, machineId));
  });

  /** Alquilarla: queda guardada mientras se paga y devuelve el link de Mercado Pago. */
  router.post(
    '/:id/machines',
    requireRole('tenant'),
    requireApproved,
    validate({ params: idParams, body: rentMachineBody }),
    async (req, res) => {
      const checkout = await paymentsService.checkoutForMachine(
        req.user,
        req.valid.params.id,
        req.valid.body,
      );
      res.status(201).json({ checkout });
    },
  );

  /** Cuánto se devuelve si se la quita del turno, y si todavía se puede. */
  router.get(
    '/:id/machines/:machineId/refund-preview',
    validate({ params: machineParams, query: rentalStartQuery }),
    async (req, res) => {
      const { id, machineId } = req.valid.params;
      const { start } = req.valid.query;
      res.json(await cancellationsService.previewMachine(req.user, id, { machineId, start }));
    },
  );

  /** Quitarla: el turno sigue en pie. */
  router.post(
    '/:id/machines/:machineId/remove',
    validate({ params: machineParams, body: rentalStartBody }),
    async (req, res) => {
      const { id, machineId } = req.valid.params;
      const { start } = req.valid.body;
      res.json(await cancellationsService.removeMachine(req.user, id, { machineId, start }));
    },
  );

  /* ---------- Cancelaciones ---------- */

  router.get('/:id/refund-preview', validate({ params: idParams }), async (req, res) => {
    res.json(await cancellationsService.preview(req.user, req.valid.params.id));
  });

  router.post('/:id/cancel', validate({ params: idParams, body: cancelBody }), async (req, res) => {
    res.json(await cancellationsService.cancel(req.user, req.valid.params.id, req.valid.body));
  });

  router.post('/:id/refunded', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
    res.json({ reservation: await cancellationsService.markRefunded(req.valid.params.id) });
  });

  /** Saca un turno que la administradora cargó por error y que ya empezó. Devuelve { reservation, mailed }. */
  router.post('/:id/remove-late', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
    res.json(await cancellationsService.removeLate(req.valid.params.id));
  });

  /* ---------- Pagos de la reserva ---------- */

  router.post('/:id/checkout', validate({ params: idParams }), async (req, res) => {
    res.json({ checkout: await paymentsService.checkoutForBooking(req.user, req.valid.params.id) });
  });

  /** Los saldos de varios turnos que una profesional le pagó juntos a la administradora: se registran todos o ninguno. */
  router.post('/balances', requireRole('admin'), validate({ body: balancesBody }), async (req, res) => {
    res.json(await paymentsService.registerBalances(req.valid.body.items));
  });

  /** Saldo: la profesional lo paga por Mercado Pago; la administradora registra el que le pagaron en persona. */
  router.post('/:id/balance', validate({ params: idParams, body: balanceBody }), async (req, res) => {
    res.json(await paymentsService.balance(req.user, req.valid.params.id, req.valid.body));
  });

  return router;
}
