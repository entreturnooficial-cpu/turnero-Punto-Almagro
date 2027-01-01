import cron from 'node-cron';
import { TIME_ZONE } from '../utils/time.util.js';

/**
 * Programa las tareas automáticas en hora de Argentina. Solo lo llama server.js.
 * Con varias instancias del servidor, cada tarea es idempotente: correrla dos veces no duplica avisos.
 */
export function startJobs({ jobsService, logger }) {
  const run = (name, fn) => async () => {
    try {
      await fn();
    } catch (err) {
      logger.error({ err }, `Falló la tarea ${name}`);
    }
  };
  const tasks = [
    cron.schedule('* * * * *', run('vencer reservas impagas', jobsService.expireHolds), {
      timezone: TIME_ZONE,
    }),
    // A las 10. Las tres vueltas siguientes son para los que no salieron (falló el mail, o el servidor se estaba
    // reiniciando): a nadie le llega dos veces.
    cron.schedule('0 10-13 * * *', run('recordatorios de mañana', jobsService.sendReminders), {
      timezone: TIME_ZONE,
    }),
    cron.schedule('0 9 * * *', run('lista de espera', jobsService.notifyOpened), {
      timezone: TIME_ZONE,
    }),
    cron.schedule('*/2 * * * *', run('devoluciones de Mercado Pago', jobsService.processRefunds), {
      timezone: TIME_ZONE,
    }),
    cron.schedule('20 3 * * *', run('copia de seguridad', jobsService.dailyBackup), {
      timezone: TIME_ZONE,
    }),
    cron.schedule('30 4 * * *', run('renovar el pase de Mercado Pago', jobsService.refreshMpToken), {
      timezone: TIME_ZONE,
    }),
  ];
  logger.info('Tareas automáticas programadas');
  return () => tasks.forEach((t) => t.stop());
}
