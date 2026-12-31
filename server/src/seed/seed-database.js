import {
  User,
  Notification,
  EmailLog,
  Settings,
  Box,
  Block,
  Window,
  BoxDay,
  Reservation,
  Checkout,
  WaitlistEntry,
  Category,
  Machine,
  Consent,
  TermsVersion,
  Refund,
} from '../DAO/mongo/models/index.js';
import { textHash } from '../services/settings.service.js';
import { hashPassword } from '../services/auth.service.js';
import { DEFAULT_SETTINGS, PRIVACY_TEMPLATE } from '../utils/constants/settings.constants.js';
import { localNow, startOfWeek, addDays } from '../utils/time.util.js';

/*
 * Datos de ejemplo: las mismas personas que la demo (demo/js/store.js → seed()).
 * Borra y vuelve a crear lo que siembra. Cada etapa suma lo suyo (boxes, reservas, etc.).
 */
export const SEED_USERS = [
  {
    role: 'admin',
    status: 'aprobado',
    name: 'Yanina Onzari',
    email: 'yanina@demo.com',
    phone: '11 5555-0000',
    profession: 'Médica esteticista',
  },
  {
    role: 'tenant',
    status: 'aprobado',
    name: 'Laura Gómez',
    email: 'laura@demo.com',
    phone: '11 5555-1111',
    profession: 'Kinesióloga',
  },
  {
    role: 'tenant',
    status: 'aprobado',
    name: 'Martín Ruiz',
    email: 'martin@demo.com',
    phone: '11 5555-2222',
    profession: 'Nutricionista',
  },
  {
    role: 'tenant',
    status: 'aprobado',
    name: 'Sofía Benítez',
    email: 'sofia@demo.com',
    phone: '11 5555-3333',
    profession: 'Cosmetóloga',
  },
  {
    role: 'tenant',
    status: 'pendiente',
    name: 'Carolina Díaz',
    email: 'carolina@demo.com',
    phone: '11 5555-4444',
    profession: 'Podóloga',
  },
];

/** Categorías de ejemplo (precio por hora). Las de ejemplo cobran como el precio general, menos Esteticistas. */
export const SEED_CATEGORIES = [
  { name: 'Médicos', pricePerHour: 10000, order: 1 },
  { name: 'Psicólogos y nutricionistas', pricePerHour: 10000, order: 2 },
  { name: 'Esteticistas', pricePerHour: 8000, order: 3 },
];

export const SEED_MACHINES = [
  {
    name: 'Radiofrecuencia',
    desc: 'Equipo de radiofrecuencia facial y corporal.',
    pricePerHour: 3000,
    order: 1,
  },
  { name: 'Depiladora láser', desc: 'Láser diodo.', pricePerHour: 5000, order: 2 },
];

/** CUIT de ejemplo con su dígito verificador correcto. */
function cuitFor(prefix, dni) {
  const base = `${prefix}${String(dni).padStart(8, '0')}`;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((a, w, i) => a + w * Number(base[i]), 0);
  const check = (11 - (sum % 11)) % 11;
  return check === 10 ? cuitFor(prefix, dni + 1) : base + check;
}

export const SEED_BOXES = [
  {
    name: 'Box 1',
    desc: 'Tiene camilla eléctrica, lavatorio y luz de trabajo.',
    ideal: 'tratamientos faciales y corporales',
    order: 1,
  },
  { name: 'Box 2', desc: 'Tiene camilla, escritorio y dos sillas.', ideal: 'consultas', order: 2 },
  { name: 'Box 3', desc: 'Camilla, lavatorio y espacio para aparatología.', order: 3 },
];

export async function seedDatabase({ password, now = new Date() }) {
  await Promise.all(
    [
      User,
      Notification,
      EmailLog,
      Settings,
      Box,
      Block,
      Window,
      BoxDay,
      Reservation,
      Checkout,
      WaitlistEntry,
      Category,
      Machine,
      Consent,
      TermsVersion,
      Refund,
    ].map((M) => M.deleteMany({})),
  );
  const passwordHash = await hashPassword(password);
  const [medicos] = await Category.insertMany(SEED_CATEGORIES);
  const users = await User.insertMany(
    SEED_USERS.map((u, i) => ({
      ...u,
      passwordHash,
      emailVerified: true,
      ...(u.role === 'tenant' && {
        category: medicos._id,
        cuit: cuitFor(20 + (i % 2) * 7, 30111222 + i),
        ivaCondition: 'monotributo',
        address: `Calle de Prueba ${100 + i}, CABA`,
      }),
    })),
  );
  const byName = Object.fromEntries(users.map((u) => [u.email.split('@')[0], u]));
  const s = (
    await Settings.create({ key: 'main', ...DEFAULT_SETTINGS, privacyText: PRIVACY_TEMPLATE })
  ).toObject();
  await TermsVersion.create({ version: s.termsVersion, text: s.terms });
  // Las de ejemplo ya aceptaron el aviso de datos personales (si no, no podrían reservar).
  await Consent.insertMany(
    users
      .filter((u) => u.role === 'tenant')
      .map((u) => ({ user: u._id, version: s.privacyVersion, textHash: textHash(s.privacyText) })),
  );
  await Machine.insertMany(SEED_MACHINES);
  const [b1, b2, b3] = await Box.insertMany(SEED_BOXES);

  // Fechas relativas a la semana actual, como la demo: d(0) es el lunes.
  const week = startOfWeek(localNow(now).date);
  const d = (n) => addDays(week, n);
  const H = (h) => h * 60;

  function res(tenant, box, date, sh, eh, payType, method, status, extra = {}) {
    const total = (eh - sh) * s.pricePerHour;
    const amount = payType === 'total' ? total : (total * s.depositPct) / 100;
    return {
      tenant: byName[tenant]._id,
      box: box._id,
      date,
      start: H(sh),
      end: H(eh),
      payType,
      method,
      total,
      paid: amount,
      status,
      termsVersionAccepted: s.termsVersion,
      payments: [{ kind: payType, method, amount, status: 'aprobado', at: now }],
      ...extra,
    };
  }

  const reservations = [
    res('laura', b1, d(0), 8, 12, 'total', 'mp', 'confirmada'),
    res('martin', b2, d(1), 12, 16, 'sena', 'mp', 'confirmada'),
    res('sofia', b3, d(2), 16, 20, 'total', 'mp', 'confirmada'),
    res('sofia', b2, d(4), 8, 12, 'total', 'efectivo', 'confirmada', { byAdmin: true }),
    res('martin', b3, d(5), 8, 12, 'sena', 'mp', 'confirmada'),
    res('laura', b2, d(8), 8, 12, 'sena', 'mp', 'confirmada'),
    res('martin', b1, d(10), 16, 20, 'total', 'mp', 'confirmada', { groupId: 'g1' }),
    res('laura', b3, d(9), 12, 16, 'total', 'mp', 'confirmada'),
    res('sofia', b1, d(11), 12, 16, 'sena', 'mp', 'confirmada'),
    res('martin', b1, d(17), 16, 20, 'total', 'mp', 'confirmada', { groupId: 'g1' }),
    res('sofia', b3, d(15), 8, 12, 'total', 'mp', 'confirmada'),
  ];
  // Una cancelación con devolución pendiente, para mostrar esa parte del panel.
  const rc = res('laura', b2, d(12), 16, 20, 'total', 'mp', 'cancelada');
  rc.cancel = {
    at: now,
    by: 'tenant',
    refund: rc.total / 2,
    rule: 'Canceló con menos de 7 días de anticipación y había pagado el total: se devuelve el 50%.',
    refunded: false,
  };
  reservations.push(rc);
  await Reservation.insertMany(reservations);

  // Yanina usa el Box 1: un día ya publicó el rato libre, otro día todavía no.
  await Block.insertMany([
    { box: b1._id, date: d(3), start: H(8), end: H(14), note: 'Pacientes propios' },
    { box: b1._id, date: d(8), start: H(8), end: H(14), note: 'Pacientes propios' },
  ]);
  await Window.create({ box: b1._id, date: d(3), start: H(14), end: H(16) });

  await Notification.create([
    { user: byName.yanina._id, text: 'Nueva solicitud de acceso: Carolina Díaz' },
    { user: byName.yanina._id, text: 'Nueva reserva: Laura Gómez' },
  ]);

  return { users: byName, boxes: [b1, b2, b3], week };
}
