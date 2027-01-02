import { describe, it, expect } from 'vitest';
import { buildDayItems, quote, isSlotFree, isFreeRange } from '../src/utils/agenda.util.js';
import { AgendaItemDto } from '../src/DTOs/agenda-item.dto.js';
import { DEFAULT_SETTINGS as S } from '../src/utils/constants/settings.constants.js';
import {
  localNow,
  addDays,
  weekday,
  startOfWeek,
  daysUntil,
  isPast,
  isValidDate,
  fmtDate,
  fmtDateShort,
} from '../src/utils/time.util.js';

const H = (h) => h * 60;
const now = { date: '2026-11-25', min: H(10) }; // miércoles 10:00
const day = (date, extra = {}) => ({ settings: S, date, now, ...extra });
const kinds = (items) => items.map((i) => `${i.kind} ${i.start / 60}-${i.end / 60}`);
const viewItem = (item, viewer, settings) => ({ ...new AgendaItemDto(item, viewer, settings) });

describe('time (hora de Argentina)', () => {
  it('toma la fecha y la hora de Buenos Aires sin importar el huso del servidor', () => {
    expect(localNow(new Date('2026-11-25T13:00:00Z'))).toEqual({ date: '2026-11-25', min: H(10) });
    // 01:30 UTC del 26 todavía es el 25 a las 22:30 en Argentina
    expect(localNow(new Date('2026-11-26T01:30:00Z'))).toEqual({ date: '2026-11-25', min: H(22.5) });
  });

  it('suma días, cruza meses y años, y calcula la semana de lunes a domingo', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2026-11-25')).toBe(3);
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23'); // domingo → lunes anterior
    expect(startOfWeek('2026-11-23')).toBe('2026-11-23');
  });

  it('calcula los días que faltan y si un horario ya pasó', () => {
    expect(daysUntil('2026-12-02', H(10), now)).toBe(7);
    expect(daysUntil('2026-12-02', H(8), now)).toBeLessThan(7);
    expect(isPast('2026-11-25', H(8), now)).toBe(true);
    expect(isPast('2026-11-25', H(12), now)).toBe(false);
  });

  it('valida fechas y les da formato como la demo', () => {
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-11-25')).toBe(true);
    expect(fmtDate('2026-11-25')).toBe('Miércoles 25 de noviembre');
    expect(fmtDateShort('2026-11-25')).toBe('Mié 25/11');
  });
});

describe('quote', () => {
  it('cobra por hora y calcula la seña', () => {
    expect(quote(S, H(8), H(12))).toEqual({ hours: 4, total: 40000, deposit: 20000 });
    expect(quote(S, H(14), H(16)).total).toBe(20000);
  });
});

describe('buildDayItems', () => {
  it('arma la grilla de turnos fijos del día', () => {
    expect(kinds(buildDayItems(day('2026-11-26')))).toEqual(['libre 8-12', 'libre 12-16', 'libre 16-20']);
  });

  it('no abre los días cerrados (domingo)', () => {
    expect(buildDayItems(day('2026-11-29'))).toEqual([]);
  });

  it('marca como pasados los turnos que ya empezaron', () => {
    const items = buildDayItems(day('2026-11-25'));
    expect(items.map((i) => i.past)).toEqual([true, false, false]);
  });

  it('una reserva o un bloqueo sacan los turnos que pisan', () => {
    const items = buildDayItems(
      day('2026-11-26', {
        reservations: [{ start: H(16), end: H(20) }],
        blocks: [{ start: H(8), end: H(14) }],
      }),
    );
    expect(kinds(items)).toEqual(['bloqueo 8-14', 'reserva 16-20']);
  });

  it('un rato publicado aparece como libre extra', () => {
    const items = buildDayItems(
      day('2026-11-26', { blocks: [{ start: H(8), end: H(14) }], windows: [{ start: H(14), end: H(16) }] }),
    );
    expect(kinds(items)).toEqual(['bloqueo 8-14', 'libre 14-16', 'libre 16-20']);
    expect(items[1].extra).toBe(true);
  });

  it('con gaps muestra a la admin los huecos sin publicar', () => {
    const items = buildDayItems(day('2026-11-26', { blocks: [{ start: H(8), end: H(14) }], gaps: true }));
    expect(kinds(items)).toEqual(['bloqueo 8-14', 'hueco 14-16', 'libre 16-20']);
  });

  it('isSlotFree solo acepta turnos exactos, libres y por venir', () => {
    expect(isSlotFree(day('2026-11-26'), H(8), H(12))).toBe(true);
    expect(isSlotFree(day('2026-11-26'), H(8), H(10))).toBe(false);
    expect(isSlotFree(day('2026-11-25'), H(8), H(12))).toBe(false); // ya pasó
    expect(isSlotFree(day('2026-11-26', { blocks: [{ start: H(9), end: H(10) }] }), H(8), H(12))).toBe(false);
  });

  it('con late también valen los que ya pasaron, si nadie los tomó', () => {
    const late = (over, start = H(8), end = H(12)) =>
      isSlotFree(day('2026-11-25', over), start, end, { late: true });
    expect(late()).toBe(true); // empezó hace dos horas
    expect(late({}, H(12), H(16))).toBe(true);
    expect(late({}, H(8), H(10))).toBe(false);
    expect(late({ reservations: [{ start: H(8), end: H(12) }] })).toBe(false);
    expect(isSlotFree(day('2026-11-22'), H(8), H(12), { late: true })).toBe(false); // domingo
  });

  it('isFreeRange no deja publicar sobre turnos, reservas o bloqueos', () => {
    const blocked = day('2026-11-26', { blocks: [{ start: H(8), end: H(14) }] });
    expect(isFreeRange(blocked, H(14), H(16))).toBe(true);
    expect(isFreeRange(blocked, H(13), H(15))).toBe(false);
    expect(isFreeRange(blocked, H(15), H(17))).toBe(false); // pisa el turno libre de 16 a 20
  });
});

describe('viewItem (privacidad, RN09)', () => {
  const laura = { _id: 'u_laura', role: 'tenant' };
  const admin = { _id: 'u_admin', role: 'admin' };
  const reserva = (tenant) => ({
    kind: 'reserva',
    start: H(8),
    end: H(12),
    ref: { _id: 'r1', status: 'confirmada', tenant, total: 40000, paid: 40000, method: 'mp' },
  });
  const martin = { _id: 'u_martin', name: 'Martín Ruiz', profession: 'Nutricionista' };

  it('el inquilino ve las reservas ajenas como "ocupado", sin datos', () => {
    const v = viewItem(reserva(martin), laura, S);
    expect(v).toEqual({ kind: 'ocupado', start: H(8), end: H(12) });
  });

  it('los bloqueos de Yanina también se ven como "ocupado", sin la nota', () => {
    const v = viewItem(
      { kind: 'bloqueo', start: H(8), end: H(14), ref: { _id: 'k1', note: 'Pacientes propios' } },
      laura,
      S,
    );
    expect(v).toEqual({ kind: 'ocupado', start: H(8), end: H(14) });
  });

  it('el inquilino ve las suyas marcadas', () => {
    const v = viewItem(reserva('u_laura'), laura, S);
    expect(v).toMatchObject({ kind: 'reserva', mine: true, reservation: { id: 'r1', status: 'confirmada' } });
  });

  it('la admin ve quién reservó y cuánto pagó', () => {
    const v = viewItem(reserva(martin), admin, S);
    expect(v.reservation.tenant).toEqual({
      id: 'u_martin',
      name: 'Martín Ruiz',
      profession: 'Nutricionista',
    });
    expect(v.reservation.paid).toBe(40000);
  });

  it('los turnos libres llevan su precio', () => {
    const v = viewItem({ kind: 'libre', start: H(8), end: H(12), past: false, extra: false }, laura, S);
    expect(v.price).toBe(40000);
  });
});
