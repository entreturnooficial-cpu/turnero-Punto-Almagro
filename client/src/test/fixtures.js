/*
 * Datos de ejemplo para los tests de la inquilina. "Hoy" es el miércoles 25/11/2026 a las 10:00
 * (hora de Argentina): los tests fijan el reloj con vi.setSystemTime(NOW).
 */
import { addDays, daysBetween, weekday } from '../shared/utils/format.js';

export const NOW = new Date('2026-11-25T13:00:00Z');
export const TODAY = '2026-11-25';

export const laura = {
  id: 'u1',
  name: 'Laura Gómez',
  email: 'laura@demo.com',
  role: 'tenant',
  status: 'aprobado',
};

export const settings = {
  pricePerHour: 10000,
  slotHours: 4,
  openMin: 480,
  closeMin: 1200,
  openDays: [1, 2, 3, 4, 5, 6],
  depositPct: 30,
  cancelDays: 7,
  lateRefundPct: 50,
  terms: 'Dejá el consultorio limpio y ordenado.\nRespetá el horario reservado.',
  termsVersion: 3,
  bookingWeeksAhead: 8,
  payWindowMin: 15,
  maxBalances: null,
  depositNonRefundable: false,
  machineMinHours: 1,
  machinesMove: true,
  rescheduleMax: 1,
  rescheduleDaysBefore: 3,
  privacyText:
    'Aviso de privacidad (Ley 25.326). Responsable: Yanina Onzari. Tus datos se usan solo para gestionar las reservas.',
  privacyVersion: 1,
  billing: { cuit: '', businessName: '', address: '', pointOfSale: null },
};

export const categories = [
  { id: 'c1', name: 'Médicos', note: '', pricePerHour: 10000, order: 0, active: true },
  { id: 'c2', name: 'Esteticistas', note: '', pricePerHour: 8000, order: 1, active: true },
];
export const machines = [
  {
    id: 'm1',
    name: 'Radiofrecuencia',
    desc: '',
    pricePerHour: 3000,
    order: 0,
    active: true,
    photos: [],
  },
];

export const boxes = [
  { id: 'b1', name: 'Box 1', desc: 'Camilla y lavamanos.' },
  { id: 'b2', name: 'Box 2', desc: 'Escritorio y dos sillones.' },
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
 * Un día de la agenda. El 25/11: en el Box 1 está libre de 8 a 12, ocupado de 12 a 16 y libre de 16 a 20;
 * en el Box 2, Laura tiene turno de 8 a 12 y de 12 a 16 está ocupado (ya se anotó en la lista de espera).
 * busy: fechas en las que el Box 1 de 8 a 12 está ocupado.
 */
export function makeDay(date, { busy = [] } = {}) {
  const open = weekday(date) !== 0;
  if (!open) return { date, open, boxes: { b1: [], b2: [] } };
  const b1First = busy.includes(date) ? { kind: 'ocupado', start: 480, end: 720 } : free(480, 720);
  const b2 =
    date === TODAY
      ? [
          {
            kind: 'reserva',
            mine: true,
            start: 480,
            end: 720,
            reservation: { id: 'r1', status: 'confirmada' },
          },
          { kind: 'ocupado', start: 720, end: 960, waiting: true },
          free(960, 1200),
        ]
      : [free(480, 720), free(720, 960), free(960, 1200)];
  return {
    date,
    open,
    boxes: { b1: [b1First, { kind: 'ocupado', start: 720, end: 960 }, free(960, 1200)], b2 },
  };
}

/** Respuesta de GET /agenda para el rango pedido. */
export function agendaFor(query, opts) {
  const from = query.get('from');
  const to = query.get('to');
  const days = Array.from({ length: daysBetween(from, to) + 1 }, (_, i) => makeDay(addDays(from, i), opts));
  return { from, to, today: TODAY, boxes, days };
}

export const reservation = (over = {}) => ({
  id: 'r1',
  box: { id: 'b2', name: 'Box 2' },
  date: TODAY,
  start: 480,
  end: 720,
  payType: 'sena',
  method: 'mp',
  total: 40000,
  paid: 12000,
  balance: 28000,
  status: 'confirmada',
  fulfilled: false,
  upcoming: true,
  payments: [],
  ...over,
});

/** Lo que cualquier pantalla de la inquilina necesita de la API. */
export const tenantApi = (over = {}) => ({
  'GET /auth/session': () => [200, { user: laura }],
  'GET /settings': () => [200, { settings }],
  'GET /notifications': () => [200, { notifications: [], unread: 0 }],
  'GET /boxes': () => [200, { boxes }],
  'GET /agenda': (_b, q) => [200, agendaFor(q)],
  'GET /bookings/mine': () => [200, { reservations: [reservation()] }],
  'GET /catalog/categories': () => [200, { categories }],
  'GET /catalog/machines': () => [200, { machines }],
  'GET /catalog/machines/availability': () => [
    200,
    { machines: machines.map((m) => ({ ...m, available: true })) },
  ],
  ...over,
});
