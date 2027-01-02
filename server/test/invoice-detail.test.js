import { describe, it, expect } from 'vitest';
import { creditNoteAsInvoice, renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';

/* El detalle de la factura en PDF: qué se alquiló, dicho como lo pide un contador («Alquiler de consultorio»). */
const H = (h) => h * 60;
const turn = (date, space = 'Gabinete', over = {}) => ({
  date,
  space,
  start: H(8),
  end: H(12),
  hours: 4,
  machines: [],
  amount: 60000,
  ...over,
});
const LASER = { name: 'Depilación definitiva', start: H(10), end: H(12), hours: 2, amount: 20000 };
const december = (n, ...more) =>
  Array.from({ length: n }, (_, i) => turn(`2026-12-${String(i + 1).padStart(2, '0')}`, ...more));
const invoice = (items, over) => ({
  period: '2026-12',
  env: 'real',
  emitterCuit: '27123456780',
  pointOfSale: 4,
  number: 12,
  cae: '86471000000117',
  caeDue: '2027-01-11',
  hours: 4,
  receptorName: 'GOMEZ LAURA',
  printed: { tenantAddress: 'Calle 1', businessName: 'Yani', businessAddress: 'Calle 2' },
  comprobante: { tipo: 11, fecha: '2027-01-01', docTipo: 80, docNro: '20123456786', total: 60000 },
  items,
  ...over,
});

/** Cada texto de la página, con su lugar: [{ text, x, y }]. y es la distancia desde arriba. */
async function texts(inv) {
  const pdf = await renderInvoicesPdf([{ invoice: inv, tenant: {}, billing: {} }], { compress: false });
  return [...pdf.toString('latin1').matchAll(/BT\n([\s\S]*?)\nET/g)].map(([, block]) => {
    const [, x, y] = /1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/.exec(block);
    const text = [...block.matchAll(/<([0-9a-f]+)>/gi)]
      .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
      .join('')
      .replaceAll('\x97', '—'); // la raya, como la escribe el PDF
    return { text, x: Number(x), y: 841.89 - Number(y) };
  });
}
const FIRST = 362; // debajo del encabezado del detalle
/** Los renglones del detalle, cada uno con sus horas. Uno que sigue abajo se lee junto. */
async function detail(inv) {
  const all = (await texts(inv)).filter((t) => t.y > FIRST);
  const hours = all.filter((t) => t.x === 290).sort((a, b) => a.y - b.y);
  return hours.map((h, i) => {
    const until = hours[i + 1]?.y ?? h.y + 30;
    const label = all.filter((t) => t.x === 43 && t.y > h.y - 1 && t.y < until - 1).map((t) => t.text.trim());
    return `${label.join(' ')} · ${h.text} h`;
  });
}

describe('el detalle dice «Alquiler de consultorio»', () => {
  it('con el espacio entre paréntesis; el que se llama justo «Consultorio», sin repetirlo', async () => {
    const items = [
      turn('2026-12-05'),
      turn('2026-12-06', 'Consultorio'),
      turn('2026-12-07', ' CONSULTORIO '),
      turn('2026-12-08', 'Consultorio 2'),
      turn('2026-12-09', undefined, { space: undefined }),
    ];
    expect(await detail(invoice(items))).toEqual([
      'Alquiler de consultorio (Gabinete) — 05/12/2026, 8 a 12 · 4 h',
      'Alquiler de consultorio — 06/12/2026, 8 a 12 · 4 h',
      'Alquiler de consultorio — 07/12/2026, 8 a 12 · 4 h',
      'Alquiler de consultorio (Consultorio 2) — 08/12/2026, 8 a 12 · 4 h',
      'Alquiler de consultorio — 09/12/2026, 8 a 12 · 4 h',
    ]);
  });

  it('un equipo por horas dice «Alquiler de equipo»; los que van todo el turno siguen al final', async () => {
    const items = [turn('2026-12-07', 'Consultorio', { machines: ['Sculp', 'Ondas'], rentals: [LASER] })];
    expect(await detail(invoice(items))).toEqual([
      'Alquiler de consultorio — 07/12/2026, 8 a 12 + Sculp, Ondas · 4 h',
      'Alquiler de equipo (Depilación definitiva) — 07/12/2026, 10 a 12 · 2 h',
    ]);
  });

  it('también en la nota de crédito y en las facturas de antes', async () => {
    const voided = invoice([turn('2026-12-05')], {
      creditNote: {
        number: 3,
        cae: '86471000000130',
        caeDue: '2027-01-12',
        comprobante: {
          tipo: 13,
          fecha: '2027-01-02',
          docTipo: 80,
          docNro: '20123456786',
          total: 60000,
          asociado: { tipo: 11, puntoVenta: 4, numero: 12, fecha: '2027-01-01' },
        },
      },
    });
    const note = creditNoteAsInvoice(voided);
    expect((await texts(note)).some((t) => t.text === 'NOTA DE CRÉDITO')).toBe(true);
    expect(await detail(note)).toEqual(['Alquiler de consultorio (Gabinete) — 05/12/2026, 8 a 12 · 4 h']);
    // Las primeras no guardaban sus turnos.
    expect(await detail(invoice(undefined))).toEqual(['Alquiler de consultorio — diciembre de 2026 · 4 h']);
  });

  it('si son muchos van sumados por espacio y por equipo, aunque se llamen igual', async () => {
    const items = [
      ...december(20, 'Gabinete'),
      ...december(8, 'Consultorio'),
      turn('2026-12-30', 'Sculp', { rentals: [{ ...LASER, name: 'Sculp' }] }),
    ];
    expect(await detail(invoice(items))).toEqual([
      'Alquiler de consultorio (Gabinete) · 80 h',
      'Alquiler de consultorio · 32 h',
      'Alquiler de consultorio (Sculp) · 4 h',
      'Alquiler de equipo (Sculp) · 2 h',
    ]);
  });

  it('sumados, los que llevaron un equipo todo el turno van aparte, con su precio', async () => {
    const items = [
      ...december(13, 'Gabinete'),
      ...december(12, 'Gabinete', { machines: ['Sculp'], amount: 100000 }),
      turn('2026-12-30', 'Gabinete', { machines: ['Sculp'], amount: 120000, rentals: [LASER] }),
    ];
    expect(await detail(invoice(items))).toEqual([
      'Alquiler de consultorio (Gabinete) · 52 h',
      'Alquiler de consultorio (Gabinete) + Sculp · 52 h',
      'Alquiler de equipo (Depilación definitiva) · 2 h',
    ]);
    const all = await texts(invoice(items));
    const perHour = all.filter((t) => t.y > FIRST && t.x > 400 && t.x < 485).map((t) => t.text);
    expect(perHour.slice(0, 3)).toEqual(['$ 15.000,00', '$ 25.000,00', '$ 10.000,00']);
  });
});

describe('un nombre con letras que el PDF no tiene', () => {
  // Con una sola de esas letras, todo lo que seguía en el renglón salía ilegible.
  it('los consultorios y los equipos salen sin eso, con su día y su hora', async () => {
    const items = [
      turn('2026-12-01', 'Gabinete 💆‍♀️'),
      turn('2026-12-02', '✨ Sala “A” – 2.º piso ✨', { machines: ['Láser 💎', '💅'] }),
      turn('2026-12-03', '💆', { rentals: [{ ...LASER, name: 'Depilacio\u0301n definitiva' }] }),
      turn('2026-12-04', 'Consultorio ⭐', { rentals: [{ ...LASER, name: '💎' }] }),
    ];
    expect(await detail(invoice(items))).toEqual([
      'Alquiler de consultorio (Gabinete) — 01/12/2026, 8 a 12 · 4 h',
      'Alquiler de consultorio (Sala \x93A\x94 \x96 2.º piso) — 02/12/2026, 8 a 12 + Láser · 4 h',
      'Alquiler de consultorio — 03/12/2026, 8 a 12 · 4 h',
      'Alquiler de equipo (Depilación definitiva) — 03/12/2026, 10 a 12 · 2 h',
      'Alquiler de consultorio — 04/12/2026, 8 a 12 · 4 h',
      'Alquiler de equipo — 04/12/2026, 10 a 12 · 2 h',
    ]);
  });

  it('los nombres y los domicilios también; de una letra rara queda la común', async () => {
    const all = await texts(
      invoice([turn('2026-12-01')], {
        receptorName: undefined,
        printed: {
          tenantName: '𝓛𝓪𝓾𝓻𝓪 💅 Kovačević',
          tenantAddress: 'Av. Co\u0301rdoba 1234 🏠\t— PB\n“B”',
          businessName: '🌿 Punto Almagro',
          businessAddress: 'Calle Ñandú 5\u200b6',
        },
      }),
    );
    const lines = all.map((t) => t.text.trim());
    expect(lines).toContain('Apellido y nombre: Laura Kovacevic');
    expect(lines).toContain('Domicilio: Av. Córdoba 1234 — PB \x93B\x94');
    expect(lines).toContain('Punto Almagro');
    expect(lines).toContain('Domicilio comercial: Calle Ñandú 56');
  });
});

describe('el detalle nunca llega al código QR', () => {
  const QR = 681;
  const bottom = async (inv) => (await texts(inv)).find((t) => t.text.startsWith('Importe total')).y + 11;

  it('los últimos que no entran ni sumados van juntos en «otros», sin perder horas ni plata', async () => {
    const items = Array.from({ length: 30 }, (_, i) => turn('2026-12-01', `Sala ${i + 1}`));
    const list = await detail(invoice(items));
    expect(list).toHaveLength(22);
    expect(list[20]).toBe('Alquiler de consultorio (Sala 21) · 4 h');
    expect(list[21]).toBe('Alquiler de consultorio (otros) · 36 h');
    const all = await texts(invoice(items));
    expect(all.filter((t) => t.x > 485).map((t) => t.text)).toContain('$ 540.000,00'); // los nueve que faltan
    expect(await bottom(invoice(items))).toBeLessThan(QR);
  });

  it('con nombres larguísimos, que ocupan dos renglones, entran menos', async () => {
    const long = (i) =>
      `${String(i).padStart(2, '0')} ${'SALA DE TRATAMIENTOS DE ESTETICA '.repeat(3)}`.slice(0, 60);
    const items = Array.from({ length: 22 }, (_, i) => turn('2026-12-01', long(i)));
    const list = await detail(invoice(items));
    expect(list.length).toBeLessThan(22);
    expect(list.at(-1)).toBe(`Alquiler de consultorio (otros) · ${(22 - (list.length - 1)) * 4} h`);
    expect(await bottom(invoice(items))).toBeLessThan(QR);
  });
});
