/*
 * Datos de ejemplo para los tests de la administradora. Mismo "hoy" que fixtures.js
 * (miércoles 25/11/2026, 10:00 en Argentina).
 */
import { addDays, daysBetween, weekday } from '../shared/utils/format.js';
import { TODAY, boxes, settings, machines } from './fixtures.js';

export const yanina = {
  id: 'u0',
  name: 'Yanina Onzari',
  email: 'yanina@demo.com',
  role: 'admin',
  status: 'aprobado',
};

export const tenants = [
  {
    id: 'u1',
    name: 'Laura Gómez',
    profession: 'Psicóloga',
    email: 'laura@demo.com',
    phone: '11 5555-0001',
    role: 'tenant',
    status: 'aprobado',
  },
  {
    id: 'u2',
    name: 'Martín Ruiz',
    profession: 'Nutricionista',
    email: 'martin@demo.com',
    phone: '11 5555-0002',
    role: 'tenant',
    status: 'suspendido',
  },
  {
    id: 'u3',
    name: 'Paula Herrera',
    profession: 'Kinesióloga',
    email: 'paula@demo.com',
    phone: '11 5555-0003',
    role: 'tenant',
    status: 'pendiente',
  },
];

const free = (start, end, extra = {}) => ({
  kind: 'libre',
  start,
  end,
  past: false,
  extra: false,
  price: 40000,
  ...extra,
});

/**
 * Un día de la agenda de la administradora. El 25/11, Box 1: reserva de Laura con transferencia
 * por verificar (8 a 12), uso propio (12 a 14), sin publicar (14 a 16) y libre (16 a 20).
 * Box 2: horario extra publicado (8 a 10) y libre el resto.
 */
export function makeAdminDay(date) {
  if (weekday(date) === 0) return { date, open: false, boxes: { b1: [], b2: [] } };
  if (date !== TODAY) return { date, open: true, boxes: { b1: [free(480, 720)], b2: [free(480, 720)] } };
  return {
    date,
    open: true,
    boxes: {
      b1: [
        {
          kind: 'reserva',
          start: 480,
          end: 720,
          reservation: {
            id: 'r5',
            status: 'confirmada',
            tenant: { id: 'u1', name: 'Laura Gómez', profession: 'Psicóloga' },
            total: 40000,
            paid: 20000,
            method: 'mp',
          },
        },
        { kind: 'bloqueo', start: 720, end: 840, blockId: 'k1', note: 'Pacientes propios' },
        { kind: 'hueco', start: 840, end: 960 },
        free(960, 1200),
      ],
      b2: [free(480, 600, { extra: true, windowId: 'w1' }), free(600, 840), free(840, 1200)],
    },
  };
}

export function adminAgendaFor(query) {
  const from = query.get('from');
  const to = query.get('to');
  const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => makeAdminDay(addDays(from, i)));
  return { from, to, today: TODAY, boxes, days };
}

export const detail = (over = {}) => ({
  id: 'r5',
  box: { id: 'b1', name: 'Box 1' },
  tenant: tenants[0],
  date: TODAY,
  start: 480,
  end: 720,
  payType: 'sena',
  method: 'mp',
  total: 40000,
  paid: 20000,
  balance: 20000,
  status: 'confirmada',
  fulfilled: false,
  upcoming: true,
  payments: [{ kind: 'sena', method: 'mp', amount: 20000, status: 'aprobado' }],
  ...over,
});

export const stats = (over = {}) => ({
  monthLabel: 'noviembre',
  income: 320000,
  count: 9,
  occupancy: 62,
  byBox: [
    { box: boxes[0], income: 200000 },
    { box: boxes[1], income: 120000 },
  ],
  pendingUsers: [tenants[2]],
  balances: [
    detail({
      id: 'r6',
      date: '2026-11-27',
      status: 'confirmada',
      payType: 'sena',
      method: 'mp',
      paid: 12000,
      balance: 28000,
      payments: [],
    }),
  ],
  refunds: [
    detail({
      id: 'r7',
      date: '2026-11-28',
      status: 'cancelada',
      method: 'mp',
      paid: 40000,
      payments: [],
      cancel: { rule: 'Cancelado por la administración.', refund: 40000, refunded: false },
    }),
  ],
  next: [detail({ id: 'r8', date: '2026-11-26', status: 'confirmada', paid: 40000, balance: 0 })],
  ...over,
});

/** Una devolución pendiente (manual: la hace la administradora). */
export const refund = (over = {}) => ({
  id: 'f1',
  reservation: { id: 'r7', date: '2026-11-28', start: 480, end: 720, box: { id: 'b1', name: 'Box 1' } },
  tenant: { id: 'u1', name: 'Laura Gómez' },
  amount: 40000,
  reason: 'cancelacion',
  method: 'manual',
  status: 'pendiente',
  ...over,
});

/** Lo que cualquier pantalla de la administradora necesita de la API. */
export const adminApi = (over = {}) => ({
  'GET /auth/session': () => [200, { user: yanina }],
  'GET /settings': () => [200, { settings }],
  'GET /settings/holidays': () => [
    200,
    {
      holidays: [
        { date: '2026-12-08', name: 'Inmaculada Concepción' },
        { date: '2026-12-25', name: 'Navidad' },
      ],
      booked: { '2026-12-08': 2, '2026-12-07': 1 },
    },
  ],
  'GET /notifications': () => [200, { notifications: [], unread: 0 }],
  'GET /boxes': () => [200, { boxes }],
  'GET /agenda': (_b, q) => [200, adminAgendaFor(q)],
  'GET /stats': () => [200, stats()],
  'GET /users': (_b, q) => [
    200,
    { users: q.get('status') ? tenants.filter((u) => u.status === q.get('status')) : tenants },
  ],
  'GET /bookings': () => [200, { reservations: [detail({ status: 'confirmada' })] }],
  'GET /bookings/r5': () => [200, { reservation: detail() }],
  'GET /refunds': () => [200, { refunds: [refund()] }],
  'GET /payments/history': (_b, q) => [200, { month: q.get('month'), in: 0, out: 0, entries: [] }],
  'GET /catalog/machines': () => [200, { machines }],
  'GET /payments/mp/account': () => [
    200,
    { mode: 'oauth', canConnect: true, status: 'sin_conectar', account: null },
  ],
  ...over,
});
