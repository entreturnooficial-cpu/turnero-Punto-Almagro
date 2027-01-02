import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { moveRules, payLabel, refundParts, splitReservations } from './reservations.js';

/* "Hoy" es el miércoles 25/11/2026 a las 10:00. */
const NOW = new Date('2026-11-25T13:00:00Z');
const TODAY = '2026-11-25';
const H = (h) => h * 60;
const at = (time) => vi.setSystemTime(new Date(`${TODAY}T${time}:00-03:00`));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

let last = 0;
const turn = (over) => ({
  id: `r${++last}`,
  date: TODAY,
  start: H(8),
  end: H(12),
  status: 'confirmada',
  payType: 'sena',
  method: 'mp',
  total: 60000,
  paid: 30000,
  balance: 30000,
  payments: [],
  ...over,
});
const pay = (kind, method, amount) => ({ kind, method, amount, status: 'aprobado' });

describe('dónde va cada reserva en Mis reservas', () => {
  const where = (r) => Object.entries(splitReservations([r])).find(([, list]) => list.length)[0];

  it('queda arriba hasta que termina, también mientras está en curso', () => {
    const r = turn({ id: 'hoy' });
    for (const time of ['07:59', '08:01', '12:00']) {
      at(time);
      expect(where(r), time).toBe('upcoming');
    }
    at('12:01');
    expect(where(r)).toBe('owing');
    expect(where({ ...r, paid: 60000, balance: 0 })).toBe('rest');
  });

  it('la que espera el pago, mientras dure el plazo, aunque el turno ya haya empezado', () => {
    const hold = turn({ status: 'pendiente_pago', paid: 0, holdUntil: '2026-11-25T11:13:00Z' }); // 8:13
    at('08:05');
    expect(where(hold)).toBe('upcoming');
    at('08:14');
    expect(where(hold)).toBe('rest');
  });
});

describe('cambiar de día: cuántas veces y hasta cuándo', () => {
  const settings = { rescheduleMax: 2, rescheduleDaysBefore: 3 };

  it('cuenta los días como la API: con la hora, hasta 3 días justos', () => {
    const on = (start) => moveRules(turn({ date: '2026-11-28', start }), settings);
    expect(on(H(10))).toEqual({ left: 2, days: 3, late: false });
    expect(on(H(10) - 30).late).toBe(true);
  });

  it('si se lo adelantó la administración, desde la fecha que tenía', () => {
    const r = turn({ date: '2026-11-26', noticeFrom: { date: '2026-12-10', start: H(8) } });
    expect(moveRules(r, settings).late).toBe(false);
  });

  it('dice cuántas le quedan; sin Ajustes, ninguna', () => {
    expect(moveRules(turn({ rescheduleCount: 1 }), settings).left).toBe(1);
    expect(moveRules(turn({ rescheduleCount: 3 }), settings).left).toBe(0);
    expect(moveRules(turn(), undefined).left).toBe(0);
  });
});

describe('cómo se pagó', () => {
  it('sale de los pagos, no de cómo se cargó', () => {
    const byAdmin = { byAdmin: true, method: 'efectivo' };
    const label = (over) => payLabel(turn(over));
    expect(label({ payments: [pay('sena', 'mp', 30000)] })).toBe('Seña · Mercado Pago');
    // La cargó sin cobrar y la profesional la pagó entera por Mercado Pago.
    expect(label({ ...byAdmin, paid: 60000, payments: [pay('saldo', 'mp', 60000)] })).toBe(
      'Pago total · Mercado Pago · cargada por la administración',
    );
    expect(label({ payments: [pay('sena', 'mp', 30000), pay('saldo', 'efectivo', 30000)] })).toBe(
      'Seña $30.000 · Mercado Pago + Saldo $30.000 · Efectivo',
    );
  });

  it('sin pagos dice cómo va a pagar, o que falta cobrarla; un equipo aparte no cuenta', () => {
    expect(payLabel(turn({ payType: 'total', paid: 0 }))).toBe('Pago total · Mercado Pago');
    const loaded = { byAdmin: true, method: 'efectivo' };
    const owed = 'Cargada por la administración · a cobrar';
    expect(payLabel(turn({ ...loaded, paid: 0 }))).toBe(owed);
    expect(payLabel(turn({ ...loaded, paid: 6000, payments: [pay('maquina', 'mp', 6000)] }))).toBe(owed);
  });

  it('de un turno cargado por error y sacado, los pagos anulados no cuentan', () => {
    const annulled = ['sena', 'saldo'].map((kind) => ({
      ...pay(kind, 'efectivo', 30000),
      status: 'anulado',
    }));
    const removed = turn({ byAdmin: true, late: true, status: 'cancelada', paid: 0, payments: annulled });
    expect(payLabel(removed)).toBe('Cargada por la administración');
    expect(refundParts(removed)).toEqual({ mp: 0, cash: 0, exact: true });
  });

  it('lo que vuelve solo y lo que hay que devolver en mano', () => {
    const both = [pay('sena', 'mp', 30000), pay('saldo', 'efectivo', 30000)];
    expect(refundParts(turn({ paid: 60000, payments: both }))).toEqual({
      mp: 30000,
      cash: 30000,
      exact: true,
    });
    // Ya se le devolvió una parte: no se sabe de cuál de los dos pagos sale el resto.
    expect(refundParts(turn({ paid: 40000, payments: both })).exact).toBe(false);
  });
});
