import { createMailer } from '../adapters/mail.adapter.js';
import { createCoverService } from '../services/cover.service.js';
import { createStorage } from '../adapters/storage.adapter.js';
import { createMercadoPagoClient } from '../adapters/mercadopago.adapter.js';
import { createMpOAuthClient } from '../adapters/mp-oauth.adapter.js';
import { createMpAccountService } from '../services/mp-account.service.js';
import { createRefundsService } from '../services/refunds.service.js';
import { createCatalogService } from '../services/catalog.service.js';
import { createInvoicesService } from '../services/invoices.service.js';
import { createBackupService } from '../services/backup.service.js';
import { createNotificationsService } from '../services/notifications.service.js';
import { createAuthService } from '../services/auth.service.js';
import { createUsersService } from '../services/users.service.js';
import { createSettingsService } from '../services/settings.service.js';
import { createBoxesService } from '../services/boxes.service.js';
import { createAvailabilityService } from '../services/availability.service.js';
import { createBookingsService } from '../services/bookings.service.js';
import { createCancellationsService } from '../services/cancellations.service.js';
import { createPaymentsService } from '../services/payments.service.js';
import { createWaitlistService } from '../services/waitlist.service.js';
import { createStatsService } from '../services/stats.service.js';
import { createJobsService } from '../services/jobs.service.js';
import { createSitesService } from '../services/sites.service.js';
import { createAddressService } from '../services/address.service.js';
import { createSignupService } from '../services/signup.service.js';

/**
 * Arma los services y sus dependencias. Los tests pueden reemplazar piezas: el mailer, el reloj
 * (clock devuelve el instante actual; así se prueban reglas que dependen de la fecha), el
 * almacenamiento de archivos (fotos y copias) o el adaptador de Mercado Pago (null = pagos simulados; sin pasarlo,
 * se cobra con la cuenta que conectó la administradora o con MP_ACCESS_TOKEN). mpOAuth y mpFactory
 * reemplazan lo que habla con Mercado Pago para conectar la cuenta.
 */
export function createServices({
  env,
  logger,
  mailer = createMailer(env, logger),
  clock = () => new Date(),
  storage = createStorage(env),
  mp,
  mpOAuth = createMpOAuthClient(env),
  mpFactory = (accessToken) => createMercadoPagoClient({ accessToken }),
  arca = {},
  agendaFetch,
}) {
  const sitesService = createSitesService({ env, logger });
  const coverService = createCoverService({ storage, sitesService });
  const notifier = createNotificationsService({ mailer, logger, sitesService });
  const mpAccountService = createMpAccountService({
    env,
    logger,
    clock,
    notifier,
    oauth: mpOAuth,
    factory: mpFactory,
    fixed: mp,
    sitesService,
  });
  const hooks = {}; // reacciones a cambios: hooks.slotFreed avisa a la lista de espera
  const settingsService = createSettingsService();
  const availabilityService = createAvailabilityService({ settingsService, clock, hooks });
  const refundsService = createRefundsService({ logger, notifier, clock, mpGateway: mpAccountService });
  const answerLink = () => `${sitesService.currentUrl()}/mis-reservas`; // donde la profesional responde un cambio de box
  const bookingsService = createBookingsService({
    answerLink,
    settingsService,
    availabilityService,
    notifier,
    clock,
    hooks,
    refundsService,
  });
  const waitlistService = createWaitlistService({ availabilityService, notifier, logger });
  hooks.slotFreed = waitlistService.onSlotFreed; // cada vez que se libera un turno

  const backupService = createBackupService({ env, logger, mailer, notifier, clock, storage });
  const paymentsService = createPaymentsService({
    env,
    logger,
    sitesService,
    settingsService,
    availabilityService,
    bookingsService,
    notifier,
    mpGateway: mpAccountService,
    refundsService,
    clock,
  });
  const invoicesService = createInvoicesService({ env, logger, notifier, clock, settingsService, arca });
  // Cuando la administradora aprueba una cuenta, su domicilio fiscal se trae de ARCA (sin hacerla esperar).
  hooks.tenantApproved = (user) => invoicesService.fillAddressFromArca(user);

  const authService = createAuthService({ env, notifier, settingsService, sitesService });
  const addressService = createAddressService({
    env,
    logger,
    sitesService,
    ...(agendaFetch && { fetchFn: agendaFetch }),
  });
  const signupService = createSignupService({
    coverService,
    env,
    logger,
    clock,
    mailer,
    notifier,
    sitesService,
    addressService,
    authService,
  });

  return {
    sitesService,
    addressService,
    signupService,
    clock,
    hooks,
    mailer,
    notifier,
    authService,
    usersService: createUsersService({ notifier, clock, hooks }),
    settingsService,
    boxesService: createBoxesService({ clock }),
    availabilityService,
    bookingsService,
    waitlistService,
    statsService: createStatsService({ settingsService, availabilityService, bookingsService, clock }),
    mpAccountService,
    refundsService,
    catalogService: createCatalogService({ storage }),
    coverService,
    invoicesService,
    backupService,
    jobsService: createJobsService({
      answerLink,
      sitesService,
      signupService,
      availabilityService,
      mpAccountService,
      refundsService,
      paymentsService,
      notifier,
      hooks,
      logger,
      clock,
      backupService,
    }),
    paymentsService,
    cancellationsService: createCancellationsService({
      refundsService,
      settingsService,
      availabilityService,
      bookingsService,
      notifier,
      hooks,
      clock,
    }),
  };
}
