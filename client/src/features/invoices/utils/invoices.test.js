import { describe, it, expect } from 'vitest';
import {
  alsoSettled,
  billable,
  datesForRest,
  failProblem,
  issuedTo,
  leftOutText,
  rangeLabel,
  runProblem,
} from './invoices.js';

const row = (name, over = {}) => ({
  tenant: { id: name, name },
  amount: 60000,
  hours: 4,
  reservations: ['r1'],
  items: [{ date: '2026-10-06' }],
  missing: null,
  invoice: null,
  billed: [],
  ...over,
});
const invoice = (status, over) => ({ id: 'f1', status, period: '2026-10', ...over });

describe('a quiénes se les factura de una vez', () => {
  it('a las que tienen habilitado su botón, primero la que quedó en duda, con lo que se guardó de ella', () => {
    const rows = [
      row('Ana', { unpaid: 20000 }),
      row('Bea', { missing: 'CUIT' }),
      row('Carla', { invoice: invoice('rechazada') }),
      row('Diana', { reservations: [], amount: 0, invoice: invoice('emitida') }), // ya está
      row('Elena', { invoice: invoice('emitida') }), // le quedó un turno, pero va en otra factura
      row('Flor', { invoice: invoice('revisar') }),
      row('Gema', {
        missing: 'domicilio fiscal', // ya se mandó a ARCA: se confirma igual
        unpaid: 30000, // de otro turno: no es de la que está en duda
        invoice: invoice('incierta', { amount: 90000, hours: 6, reservations: ['r8', 'r9'] }),
      }),
    ];
    expect(billable(rows, 'real', null)).toEqual([
      expect.objectContaining({
        tenant: 'Gema',
        pending: true,
        amount: 90000,
        hours: 6,
        reservations: ['r8', 'r9'],
        unpaid: 0,
      }),
      expect.objectContaining({ tenant: 'Ana', amount: 60000, reservations: ['r1'], unpaid: 20000 }),
      expect.objectContaining({ tenant: 'Carla' }),
    ]);
    expect(billable(rows, 'apagado', null)).toEqual([]);
    expect(billable(rows, 'real', 'CUIT')).toEqual([]);
  });
});

describe('quiénes quedan afuera', () => {
  it.each([
    [[row('Ana')], ''],
    [
      [row('Ana'), row('Diego Sosa', { missing: 'domicilio fiscal' })],
      'Diego Sosa queda afuera: le falta el domicilio fiscal.',
    ],
    [
      [
        row('Diego', { missing: 'nombre, CUIT y condición frente al IVA' }),
        row('Ana', { reservations: [], invoice: invoice('revisar') }),
        row('Bea', { invoice: invoice('emitida') }),
      ],
      'Quedan afuera Diego (le faltan el nombre, la CUIT y la condición frente al IVA), Ana (su factura está para revisar) y Bea (ya tiene una factura de estas fechas).',
    ],
    // A quien no le queda nada sin facturar no le falta nada, y la que quedó en duda entra.
    [
      [
        row('Ana', { reservations: [], missing: 'CUIT', invoice: invoice('emitida') }),
        row('Bea', { missing: 'CUIT', invoice: invoice('incierta') }),
      ],
      '',
    ],
    // «e», no «y», si el que sigue empieza con i.
    [
      [row('Diego Sosa', { missing: 'CUIT' }), row('Inés Ibáñez', { missing: 'CUIT' })],
      'Quedan afuera Diego Sosa (le falta la CUIT) e Inés Ibáñez (le falta la CUIT).',
    ],
  ])('dice por qué (%#)', (rows, text) => expect(leftOutText(rows)).toBe(text));

  it('si son muchas nombra a las primeras: en la fila de cada una está qué le falta', () => {
    const rows = (n) => Array.from({ length: n }, (_, i) => row(`P${i + 1}`, { missing: 'CUIT' }));
    expect(leftOutText(rows(4))).toMatch(/, P3 \(le falta la CUIT\) y P4 \(le falta la CUIT\)\.$/);
    expect(leftOutText(rows(9))).toMatch(/, P3 \(le falta la CUIT\) y 6 más\.$/);
  });
});

describe('las fechas de los turnos que aparecieron después de facturar', () => {
  const late = (dates, over) =>
    row('Ana', { items: dates.map((date) => ({ date })), invoice: invoice('emitida'), ...over });

  it('del primero al último; uno solo, su día', () => {
    expect(datesForRest(late(['2026-10-20', '2026-10-06', '2026-10-13']))).toEqual({
      from: '2026-10-06',
      to: '2026-10-20',
    });
    expect(datesForRest(late(['2026-10-06']))).toEqual({ from: '2026-10-06', to: '2026-10-06' });
  });

  it('si esas fechas ya están usadas, solo el día del primero', () => {
    expect(datesForRest(late(['2026-10-01', '2026-10-31']))).toEqual({
      from: '2026-10-01',
      to: '2026-10-01',
    });
    const billed = [invoice('emitida', { period: '2026-10-06..2026-10-20' })];
    expect(datesForRest(late(['2026-10-06', '2026-10-20'], { billed }))).toEqual({
      from: '2026-10-06',
      to: '2026-10-06',
    });
  });

  it('y si ese día también tiene la suya, desde el día anterior que esté libre', () => {
    const billed = [
      invoice('emitida', { period: '2026-10-06..2026-10-06' }),
      invoice('emitida', { from: '2026-10-05', to: '2026-10-06', period: 'x' }),
    ];
    expect(datesForRest(late(['2026-10-06'], { billed }))).toEqual({ from: '2026-10-04', to: '2026-10-06' });
  });
});

describe('cómo salió', () => {
  const answer = (over) => ({
    period: '2026-10',
    emitidas: [],
    rechazadas: [],
    inciertas: [],
    revisar: [],
    faltan: [],
    sinIntentar: [],
    ...over,
  });
  const ana = { tenant: 'u1', name: 'Ana' };

  it('la que se pidió, aunque de paso se haya confirmado otra suya de otras fechas', () => {
    const old = { tenantId: 'u1', id: 'f1', period: '2026-09', number: 1 };
    const fresh = { tenantId: 'u1', id: 'f2', period: '2026-10', number: 2 };
    expect(issuedTo(answer({ emitidas: [old, fresh] }), 'u1')).toBe(fresh);
    expect(issuedTo(answer({ emitidas: [old] }), 'u1')).toBeUndefined();
    const rejected = { tenantId: 'u1', period: '2026-10', motivo: '10015: Dato mal' };
    expect(runProblem(answer({ emitidas: [old], rechazadas: [rejected] }), ana)).toMatch(/^ARCA rechazó/);
    // Un servidor que todavía no dice de qué fechas es cada una.
    expect(issuedTo(answer({ emitidas: [{ tenantId: 'u1', id: 'f3' }] }), 'u1')).toMatchObject({ id: 'f3' });
    expect(alsoSettled(answer({ emitidas: [{ tenantId: 'u9', id: 'f4' }] }), 'u1')).toEqual([]);
  });

  it('de la que se confirmó de paso, si no salió el mail también lo dice', () => {
    const old = { tenantId: 'u9', name: 'Bea', period: '2026-09', pointOfSale: 4, number: 1, mailed: false };
    expect(alsoSettled(answer({ emitidas: [old] }), 'u1')).toEqual([
      {
        tenantId: 'u9',
        here: false,
        bad: true,
        issued: old,
        text: 'La factura de Bea de septiembre de 2026, que había quedado en duda, salió: es la N.º 00004-00000001. El mail no salió: mandale vos el PDF.',
      },
    ]);
  });

  it('sin respuesta no se sabe si salió; si el servidor dijo que no, va lo que dijo', () => {
    expect(failProblem({ status: 0, message: 'No pudimos conectarnos.' }, ana)).toBe(
      'Se cortó la conexión y no se sabe si la factura de Ana salió. Antes de volver a facturarle, fijate en la lista cómo quedó.',
    );
    expect(failProblem({ status: 502, message: 'Ocurrió un error' }, ana)).toMatch(
      /^Algo falló y no se sabe/,
    );
    expect(failProblem({ status: 404, message: 'No tiene turnos' }, ana)).toBe('No tiene turnos.');
  });
});

it('un solo día no se escribe dos veces', () => {
  expect(rangeLabel('2026-10-06', '2026-10-06')).toBe('del 06/10/2026');
  expect(rangeLabel('2026-10-06', '2026-10-07')).toBe('del 06/10/2026 al 07/10/2026');
  expect(rangeLabel('2026-10-01', '2026-10-31')).toBe('octubre de 2026');
});
