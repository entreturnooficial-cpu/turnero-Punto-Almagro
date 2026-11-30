import { Router } from 'express';
import mongoose from 'mongoose';

/** /api/health: para saber si la API y la base están arriba. */
export function healthController() {
  const router = Router();
  router.get('/', (_req, res) => {
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'conectada' : 'desconectada' });
  });
  return router;
}
