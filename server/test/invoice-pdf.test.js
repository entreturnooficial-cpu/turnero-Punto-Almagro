import { describe, it, expect } from 'vitest';
import { arcaQrUrl, renderInvoicesPdf } from '../src/utils/invoice-pdf.util.js';
import { facturaEmitida } from '../src/utils/mail-templates.util.js';

const invoice = {
  period: '2026-11',
  env: 'prueba',
  emitterCuit: '27123456780',
  pointOfSale: 1,
  number: 12,
  cae: '12345678901234',
  caeDue: '2026-12-11',
  hours: 4,
  comprobante: {
    fecha: '2026-12-01',
    docTipo: 99,
    docNro: 0,
    total: 1234.56,
    servicioDesde: '2026-11-01',
    servicioHasta: '2026-11-30',
    vencePago: '2026-12-01',
  },
};
const item = {
  invoice,
  tenant: { name: 'Laura Gómez', ivaCondition: 'consumidor_final', address: 'Calle 123' },
  billing: {
    businessName: 'Consultorio',
    address: 'Almagro',
    grossIncome: 'Exento',
    activityStart: '2020-01-01',
  },
};

describe('PDF de facturas', () => {
  it('codifica los datos fiscales del comprobante en el QR', () => {
    const encoded = arcaQrUrl(invoice).split('?p=')[1];
    expect(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))).toEqual({
      ver: 1,
      fecha: '2026-12-01',
      cuit: 27123456780,
      ptoVta: 1,
      tipoCmp: 11,
      nroCmp: 12,
      importe: 1234.56,
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: 99,
      nroDocRec: 0,
      tipoCodAut: 'E',
      codAut: 12345678901234,
    });
  });
  it('imprime la condición con la que se facturó; las de antes, monotributo', async () => {
    const textOf = async (printed) =>
      [
        ...(await renderInvoicesPdf([{ ...item, invoice: { ...invoice, printed } }], { compress: false }))
          .toString('latin1')
          .matchAll(/<([0-9a-f]+)>/gi),
      ]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join('');
    expect(await textOf({ businessName: 'Consultorio', businessCondition: 'exento' })).toContain(
      'IVA Sujeto Exento',
    );
    expect(await textOf({ businessName: 'Consultorio' })).toContain('Responsable Monotributo');
  });
  it('imprime y comunica el rango elegido', async () => {
    const ranged = { ...invoice, period: '2026-11-01..2026-11-15', from: '2026-11-01', to: '2026-11-15' };
    const pdf = await renderInvoicesPdf([{ ...item, invoice: ranged }], { compress: false });
    const text = [...pdf.toString('latin1').matchAll(/<([0-9a-f]+)>/gi)]
      .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
      .join('');
    expect(text).toContain('del 01/11/2026 al 15/11/2026');
    const [subject, body] = facturaEmitida(item.tenant, {
      periodLabel: 'del 01/11/2026 al 15/11/2026',
      pointOfSale: 1,
      number: 12,
      amount: 100,
      cae: '12345678901234',
      caeDue: '2026-12-11',
    });
    expect(subject).toBe('Factura del alquiler del 01/11/2026 al 15/11/2026');
    expect(body).toContain('alquiler de boxes del 01/11/2026 al 15/11/2026');
  });
  it('incluye un renglón por turno', async () => {
    const detail = {
      ...invoice,
      items: [
        {
          date: '2026-11-04',
          space: 'Consultorio 1',
          start: 480,
          end: 720,
          hours: 4,
          machines: ['Sculp'],
          amount: 1000,
        },
        {
          date: '2026-11-05',
          space: 'Consultorio 2',
          start: 540,
          end: 600,
          hours: 1,
          machines: [],
          amount: 234.56,
        },
      ],
    };
    const content = (await renderInvoicesPdf([{ ...item, invoice: detail }], { compress: false })).toString(
      'latin1',
    );
    const decoded = [...content.matchAll(/<([0-9a-f]+)>/gi)]
      .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
      .join('');
    expect(decoded).toContain('Consultorio 1');
    expect(decoded).toContain('04/11/2026, 8 a 12 + Sculp');
    expect(decoded).toContain('Consultorio 2');
  });
  it('imprime el nombre que tiene ARCA; las facturas de antes, el de la cuenta', async () => {
    const text = async (inv) =>
      [
        ...(await renderInvoicesPdf([{ ...item, invoice: inv }], { compress: false }))
          .toString('latin1')
          .matchAll(/<([0-9a-f]+)>/gi),
      ]
        .map((m) => Buffer.from(m[1], 'hex').toString('latin1'))
        .join('');
    expect(await text({ ...invoice, receptorName: 'GOMEZ LAURA BEATRIZ' })).toContain(
      'Apellido y nombre: GOMEZ LAURA BEATRIZ',
    );
    expect(await text(invoice)).toContain('Apellido y nombre: Laura Gómez');
  });
  it('genera una página por factura con datos y aviso de prueba', async () => {
    const pdf = await renderInvoicesPdf([item, item], { compress: false });
    const content = pdf.toString('latin1');
    expect(content.startsWith('%PDF')).toBe(true);
    expect(content.match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
    // PDFKit escribe el texto de Helvetica como bytes hexadecimales.
    const decoded = [...content.matchAll(/<([0-9a-f]+)>/gi)]
      .map((match) => Buffer.from(match[1], 'hex').toString('latin1'))
      .join('');
    for (const text of [
      'COD. 011',
      '00001',
      '00000012',
      '12345678901234',
      'SIN VALIDEZ FISCAL',
      'Domicilio:',
    ]) {
      expect(decoded).toContain(text);
    }
    // Ingresos Brutos e inicio de actividades no salen en la factura (como en Jarvis),
    // aunque haya datos viejos guardados.
    expect(decoded).not.toContain('Ingresos Brutos');
    expect(decoded).not.toContain('Inicio de actividades');
  });
});
