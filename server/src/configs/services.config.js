import { createMailer } from '../adapters/mail.adapter.js';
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
import { createBrandingService } from '../services/branding.service.js';
import { createBoxesService } from '../services/boxes.service.js';
import { createAvailabilityService } from '../services/availability.service.js';
import { createMachinesService } from '../services/machines.service.js';
import { createBookingsService } from '../services/bookings.service.js';
import { createCancellationsService } from '../services/cancellations.service.js';
import { createPaymentsService } from '../services/payments.service.js';
import { createLedgerService } from '../services/ledger.service.js';
import { createWaitlistService } from '../services/waitlist.service.js';
import { createStatsService } from '../services/stats.service.js';
import { createJobsService } from '../services/jobs.service.js';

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
}) {
  const settingsService = createSettingsService({ clock });
  const brandingService = createBrandingService({ env, storage, settingsService, clock });
  const notifier = createNotificationsService({ env, mailer, logger, brandingService });
  const mpAccountService = createMpAccountService({
    env,
    logger,
    clock,
    notifier,
    oauth: mpOAuth,
    factory: mpFactory,
    fixed: mp,
  });
  const hooks = {}; // reacciones a cambios: hooks.slotFreed y slotsFreed avisan a la lista de espera
  const availabilityService = createAvailabilityService({ settingsService, clock, hooks });
  const refundsService = createRefundsService({ logger, notifier, clock, mpGateway: mpAccountService });
  const machinesService = createMachinesService({ settingsService, availabilityService, clock });
  const invoicesService = createInvoicesService({ env, logger, notifier, clock, settingsService, arca });
  // Donde la profesional responde un cambio de box.
  const answerLink = (r) => `${env.CLIENT_URL}/mis-reservas?turno=${r._id}`;
  const bookingsService = createBookingsService({
    answerLink,
    settingsService,
    availabilityService,
    machinesService,
    notifier,
    clock,
    hooks,
    refundsService,
    invoicesService,
    canCharge: () => paymentsService.canCharge(),
  });
  const waitlistService = createWaitlistService({ availabilityService, notifier, logger });
  hooks.slotFreed = waitlistService.onSlotFreed; // cada vez que se libera un turno
  hooks.slotsFreed = waitlistService.onSlotsFreed; // si se liberan varios juntos: a cada persona, un solo aviso

  const backupService = createBackupService({ env, logger, mailer, notifier, clock, storage });
  const paymentsService = createPaymentsService({
    env,
    logger,
    settingsService,
    availabilityService,
    machinesService,
    bookingsService,
    notifier,
    mpGateway: mpAccountService,
    refundsService,
    clock,
  });
  // Cuando la administradora aprueba una cuenta, su domicilio fiscal se trae de ARCA (sin hacerla esperar).
  hooks.tenantApproved = (user) => invoicesService.fillAddressFromArca(user);
  const cancellationsService = createCancellationsService({
    refundsService,
    settingsService,
    availabilityService,
    machinesService,
    bookingsService,
    invoicesService,
    notifier,
    hooks,
    clock,
  });
  hooks.tenantSuspended = cancellationsService.dropUnpaid;

  return {
    clock,
    hooks,
    mailer,
    notifier,
    authService: createAuthService({ env, logger, notifier, settingsService }),
    usersService: createUsersService({ notifier, clock, hooks }),
    settingsService,
    brandingService,
    boxesService: createBoxesService({ clock }),
    availabilityService,
    machinesService,
    bookingsService,
    waitlistService,
    statsService: createStatsService({ settingsService, availabilityService, bookingsService, clock }),
    mpAccountService,
    refundsService,
    catalogService: createCatalogService({ storage, clock }),
    invoicesService,
    backupService,
    jobsService: createJobsService({
      answerLink,
      availabilityService,
      mpAccountService,
      refundsService,
      paymentsService,
      waitlistService,
      notifier,
      hooks,
      logger,
      clock,
      backupService,
    }),
    paymentsService,
    ledgerService: createLedgerService(),
    cancellationsService,
  };
}
