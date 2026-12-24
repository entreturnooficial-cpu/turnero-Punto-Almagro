import { healthController } from '../controllers/health.controller.js';
import { catalogController } from '../controllers/catalog.controller.js';
import { refundsController } from '../controllers/refunds.controller.js';
import { publicController } from '../controllers/public.controller.js';
import { invoicesController } from '../controllers/invoices.controller.js';
import { authController } from '../controllers/auth.controller.js';
import { usersController } from '../controllers/users.controller.js';
import { settingsController } from '../controllers/settings.controller.js';
import { boxesController } from '../controllers/boxes.controller.js';
import { agendaController } from '../controllers/agenda.controller.js';
import { bookingsController } from '../controllers/bookings.controller.js';
import { paymentsController, mpInboundController } from '../controllers/payments.controller.js';
import { signupController } from '../controllers/signup.controller.js';
import { siteController } from '../controllers/site.controller.js';
import { siteScoped } from '../middlewares/site.middleware.js';
import { notificationsController } from '../controllers/notifications.controller.js';
import { waitlistController } from '../controllers/waitlist.controller.js';
import { statsController } from '../controllers/stats.controller.js';

/** Monta cada controller en su ruta. `deps` = { env, logger, ...services }. */
export function router(app, deps) {
  // Lo que no entra por la dirección de un consultorio: el chequeo de salud y lo que manda Mercado Pago.
  app.use('/api/health', healthController());
  app.use('/api/payments/mp', mpInboundController(deps));
  // Empezar la prueba gratis y entrar sin saber la dirección: tampoco es de ninguno.
  app.use('/api/signup', signupController(deps));
  // De acá para abajo, todo corre adentro del consultorio de la dirección por la que se entró.
  app.use('/api', siteScoped(deps));
  app.use('/api/auth', authController(deps));
  app.use('/api/users', usersController(deps));
  app.use('/api/settings', settingsController(deps));
  app.use('/api/site', siteController(deps));
  app.use('/api/boxes', boxesController(deps));
  app.use('/api/agenda', agendaController(deps));
  app.use('/api/bookings', bookingsController(deps));
  app.use('/api/payments', paymentsController(deps));
  app.use('/api/notifications', notificationsController(deps));
  app.use('/api/waitlist', waitlistController(deps));
  app.use('/api/stats', statsController(deps));
  app.use('/api/catalog', catalogController(deps));
  app.use('/api/refunds', refundsController(deps));
  app.use('/api/public', publicController(deps));
  app.use('/api/invoices', invoicesController(deps));
}
