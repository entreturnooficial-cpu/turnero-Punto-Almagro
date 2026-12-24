/** Valores iniciales: los mismos que defaultSettings() de la demo (de simulación, a definir con Yanina). */
export const DEFAULT_SETTINGS = {
  pricePerHour: 10000,
  priceByCategory: true, // cobrar según la categoría de cada profesional (las páginas nuevas arrancan sin eso)
  slotHours: 4,
  openMin: 8 * 60,
  closeMin: 20 * 60,
  openDays: [1, 2, 3, 4, 5, 6], // lunes a sábado
  openHolidays: [], // los feriados están cerrados, salvo los que elija la administradora
  closedDates: [],
  payChoice: 'elige',
  depositPct: 50,
  cancelDays: 7,
  lateRefundPct: 50, // devolución si pagó el total y cancela tarde
  terms: [
    'El box se entrega limpio y ordenado, y debe quedar en las mismas condiciones al terminar el turno (camilla, superficies, residuos y elementos utilizados).',
    'El turno empieza y termina en el horario reservado. Al terminar, el box tiene que quedar libre para el siguiente profesional.',
    'Cada profesional es responsable de sus pacientes, de sus insumos y de la atención que brinda.',
    'Cualquier daño o faltante en el equipamiento debe informarse enseguida a la administración.',
    'Los pagos se hacen únicamente por Mercado Pago.',
  ].join('\n'),
  termsVersion: 1,
  bookingWeeksAhead: 8,
  payWindowMin: 15,
  maxBalances: null,
  // Con seña, lo que la profesional tiene sin terminar de pagar, sumando la reserva nueva, no puede
  // pasar de este monto: si pasa, se paga el total. null = sin tope.
  depositCap: 280000,
  depositNonRefundable: false,
  rescheduleMax: 1,
  rescheduleDaysBefore: 3,
  privacyText: null, // se completa con PRIVACY_TEMPLATE la primera vez
  privacyVersion: 1,
  billing: { condition: 'monotributo', cuit: '', businessName: '', address: '', pointOfSale: null },
};

/** Las dos hacen factura C. */
export const BILLING_CONDITIONS = ['monotributo', 'exento'];

export const PAY_WINDOW_OPTIONS = [10, 15, 30, 60];
/** El lugar del domicilio en el aviso, mientras no se sabe cuál es (ver settings.service.js, privacy). */
export const ADDRESS_GAP = '[domicilio]';

/** null = sin tope. */
export const MAX_BALANCES_OPTIONS = [null, 0, 1, 2, 3, 5];

/*
 * Aviso de datos personales (Ley 25.326, Decreto 1558/2001 y Resolución AAIP 14/2018).
 * Es un punto de partida: lo tiene que revisar una abogada y se completa solo con los datos del alta.
 */
export const PRIVACY_TEMPLATE = [
  `Responsable de la base de datos: [nombre y apellido de la responsable], con domicilio en ${ADDRESS_GAP} y mail [mail de contacto].`,
  'Qué datos guardamos: tu nombre, mail, teléfono, profesión, CUIT, condición frente al IVA y domicilio fiscal, tus reservas, pagos y los avisos que te mandamos.',
  'Para qué: administrar tu cuenta, tus reservas y pagos, facturar los alquileres y avisarte lo que pase con tus turnos. Para facturarte consultamos en ARCA, con tu CUIT, tu nombre y tu domicilio fiscal. No los usamos para publicidad ni los vendemos.',
  'Quiénes los procesan por nosotros: el servicio que aloja la página y la base de datos, Mercado Pago (pagos), el servicio de mails y el de almacenamiento de archivos. Esos servidores pueden estar fuera de la Argentina (por ejemplo, en Estados Unidos).',
  'Cuánto tiempo: mientras tengas cuenta y, después, lo que exijan las normas contables e impositivas. Las copias de seguridad se borran a los 30 días.',
  'Tus derechos: podés pedir acceso a tus datos en forma gratuita cada seis meses, y que se rectifiquen, actualicen o supriman, escribiendo al mail de contacto (Ley 25.326, arts. 14 y 16). Darlos es voluntario, pero sin ellos no se puede usar el sistema.',
  'La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.',
].join('\n');

export const SLOT_HOURS_OPTIONS = [1, 2, 3, 4, 5, 6, 8];
