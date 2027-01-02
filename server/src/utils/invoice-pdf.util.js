import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { rangeLabel, rangeOf } from './invoice-range.util.js';

const dateIso = (value) => {
  const s = String(value ?? '').replace(/-/g, '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : '';
};
const dateLabel = (value) => dateIso(value).split('-').reverse().join('/');
const cuitLabel = (value) => {
  const s = String(value ?? '').replace(/\D/g, '');
  return s.length === 11 ? `${s.slice(0, 2)}-${s.slice(2, 10)}-${s.slice(10)}` : s;
};
const money = (value) =>
  `$ ${Number(value).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const numberLabel = (invoice) =>
  `${String(invoice.pointOfSale).padStart(5, '0')}-${String(invoice.number).padStart(8, '0')}`;

export function arcaQrUrl(invoice) {
  const c = invoice.comprobante;
  const data = {
    ver: 1,
    fecha: dateIso(c.fecha ?? c.CbteFch),
    cuit: Number(String(invoice.emitterCuit).replace(/\D/g, '')),
    ptoVta: Number(invoice.pointOfSale),
    tipoCmp: Number(c.tipo ?? 11),
    nroCmp: Number(invoice.number),
    importe: Number(c.total ?? c.ImpTotal),
    moneda: 'PES',
    ctz: 1,
    tipoDocRec: Number(c.docTipo ?? c.DocTipo),
    nroDocRec: Number(String(c.docNro ?? c.DocNro).replace(/\D/g, '')),
    tipoCodAut: 'E',
    codAut: Number(invoice.cae),
  };
  return `https://www.arca.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(data)).toString('base64')}`;
}

/** La nota de crédito de una factura anulada, con la forma de una factura para poder imprimirla igual. */
export const creditNoteAsInvoice = (invoice) => ({
  env: invoice.env,
  period: invoice.period,
  from: invoice.from,
  to: invoice.to,
  hours: invoice.hours,
  items: invoice.items,
  receptorName: invoice.receptorName,
  printed: invoice.printed,
  emitterCuit: invoice.emitterCuit,
  pointOfSale: invoice.pointOfSale,
  comprobante: invoice.creditNote.comprobante,
  number: invoice.creditNote.number,
  cae: invoice.creditNote.cae,
  caeDue: invoice.creditNote.caeDue,
});

/** Lo que tiene la letra del PDF: el resto (un emoji, un acento que se pegó separado) le vuelve ilegible todo el renglón. */
const UNKNOWN = /[^\s\x20-\x7e\xa1-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ\u2010\u2011]/gu;
/** Un nombre o un domicilio, con lo que se puede escribir: de una letra rara queda la común, si la hay («č» → «c»). */
const legible = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(UNKNOWN, (char) => char.normalize('NFKD').replace(/[^\x20-\x7e]/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

const SMALLEST = 7;
/** Escribe un texto sin pasarse de su lugar: si no entra, achica la letra; si con la más chica tampoco, lo corta con «…». */
function fit(doc, value, x, y, { size, width, height }) {
  const text = legible(value);
  let s = size;
  while (s > SMALLEST && doc.fontSize(s).heightOfString(text, { width }) > height) s -= 0.5;
  doc.fontSize(s).text(text, x, y, { width, height, ellipsis: true }).fontSize(size);
}

const DETAIL_HEIGHT = 221; // lo que entra arriba del código QR: 22 renglones de 10

/** Qué se alquiló, como va en el detalle. Al espacio que se llama justo «Consultorio» no hace falta nombrarlo otra vez. */
const rentedSpace = (name) => {
  const space = legible(name);
  return `Alquiler de consultorio${/^(consultorio)?$/i.test(space) ? '' : ` (${space})`}`;
};
const rentedMachine = (name) => `Alquiler de equipo${legible(name) && ` (${legible(name)})`}`;

export async function renderInvoicesPdf(items, { compress = true } = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 36, compress, autoFirstPage: false });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const conditions = {
    1: 'Responsable inscripto',
    4: 'Exento',
    5: 'Consumidor final',
    6: 'Responsable monotributo',
    monotributo: 'Responsable monotributo',
    responsable_inscripto: 'Responsable inscripto',
    exento: 'Exento',
    consumidor_final: 'Consumidor final',
  };
  for (const { invoice, tenant, billing } of items) {
    // Los datos guardados al facturar; las facturas de antes no los tienen y salen con los de hoy.
    const p = invoice.printed ?? {
      tenantName: tenant?.name,
      tenantAddress: tenant?.address,
      businessName: billing.businessName,
      businessAddress: billing.address,
    };
    const c = invoice.comprobante;
    const isCreditNote = Number(c.tipo) === 13;
    const total = Number(c.total ?? c.ImpTotal);
    const hours = Number(invoice.hours) > 0 ? Number(invoice.hours) : 1;
    const invoiceRange = rangeOf(invoice);
    doc.addPage();
    if (invoice.env === 'prueba')
      doc
        .rect(36, 25, 523, 23)
        .fill('#d32f2f')
        .fillColor('white')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text('COMPROBANTE DE PRUEBA — SIN VALIDEZ FISCAL', 36, 31, { width: 523, align: 'center' })
        .fillColor('black');
    const top = invoice.env === 'prueba' ? 58 : 36;
    doc.rect(36, top, 523, 176).stroke();
    doc
      .moveTo(297, top)
      .lineTo(297, top + 176)
      .stroke();
    doc.rect(267, top, 60, 48).fillAndStroke('white', 'black').fillColor('black');
    doc
      .font('Helvetica-Bold')
      .fontSize(24)
      .text('C', 267, top + 2, { width: 60, align: 'center' });
    doc
      .fontSize(8)
      .text(isCreditNote ? 'COD. 013' : 'COD. 011', 267, top + 31, { width: 60, align: 'center' });
    doc.fontSize(10).text('ORIGINAL', 390, top + 8, { width: 155, align: 'right' });
    fit(doc, p.businessName || '', 47, top + 62, { size: 14, width: 205, height: 36 });
    doc.font('Helvetica');
    fit(doc, `Domicilio comercial: ${p.businessAddress || ''}`, 47, top + 100, {
      size: 9,
      width: 205,
      height: 36,
    });
    doc.text('Condición frente al IVA: Responsable Monotributo', 47, top + 138, { width: 205 });
    doc
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(isCreditNote ? 'NOTA DE CRÉDITO' : 'FACTURA', 337, top + 38);
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(`Punto de venta: ${numberLabel(invoice).replace('-', '  Comp. Nro: ')}`, 310, top + 68);
    doc.text(`Fecha de emisión: ${dateLabel(c.fecha ?? c.CbteFch)}`, 310, top + 89);
    doc.text(`CUIT: ${cuitLabel(invoice.emitterCuit)}`, 310, top + 110);
    // Sin Ingresos Brutos ni inicio de actividades, como en el facturador de Jarvis: ARCA no los pide.
    let y = top + 184;
    const from = c.servicioDesde ?? c.FchServDesde;
    const until = c.servicioHasta ?? c.FchServHasta;
    const due = c.vencePago ?? c.FchVtoPago;
    doc.rect(36, y, 523, 42).stroke().fontSize(9);
    doc.text(`Período facturado: ${dateLabel(from)} al ${dateLabel(until)}`, 45, y + 7);
    if (isCreditNote)
      doc.text(
        `Anula la Factura C ${numberLabel({ pointOfSale: c.asociado.puntoVenta, number: c.asociado.numero })} del ${dateLabel(c.asociado.fecha)}`,
        45,
        y + 23,
      );
    else if (due) doc.text(`Fecha de vencimiento para el pago: ${dateLabel(due)}`, 45, y + 23);
    y += 50;
    const docType = Number(c.docTipo ?? c.DocTipo);
    const recipientNumber = c.docNro ?? c.DocNro;
    doc.rect(36, y, 523, 62).stroke();
    // 80 CUIT, 86 CUIL, 96 DNI, 99 consumidor final sin identificar (va con número 0).
    const docLine =
      docType === 80 || docType === 86
        ? `${docType === 80 ? 'CUIT' : 'CUIL'}: ${cuitLabel(recipientNumber)}`
        : docType === 96
          ? `DNI: ${recipientNumber}`
          : docType === 99
            ? 'Documento: no informado'
            : `Documento: ${recipientNumber}`;
    doc.text(docLine, 45, y + 8);
    // Como figura en ARCA (se guarda al facturar); las facturas de antes, con el nombre de la cuenta.
    fit(doc, `Apellido y nombre: ${invoice.receptorName || p.tenantName || ''}`, 260, y + 8, {
      size: 9,
      width: 285,
      height: 21,
    });
    doc.text(
      `Condición frente al IVA: ${conditions[c.condicionIva ?? c.CondicionIVAReceptorId] ?? conditions[tenant?.ivaCondition] ?? ''}`,
      45,
      y + 29,
    );
    doc.text('Condición de venta: Otra', 320, y + 29);
    fit(doc, `Domicilio: ${p.tenantAddress ?? ''}`, 45, y + 45, { size: 9, width: 505, height: 17 });
    y += 72;
    doc.rect(36, y, 523, 22).fillAndStroke('#eeeeee', 'black').fillColor('black').font('Helvetica-Bold');
    doc.text('Detalle', 43, y + 6);
    doc.text('Cantidad', 290, y + 6);
    doc.text('Unidad', 350, y + 6);
    doc.text('Precio unitario', 400, y + 6);
    doc.text('Subtotal', 505, y + 6);
    const time = (minutes) =>
      `${Math.floor(minutes / 60)}${minutes % 60 ? `:${String(minutes % 60).padStart(2, '0')}` : ''}`;
    const when = (date, { start, end }) => `${dateLabel(date)}, ${time(start)} a ${time(end)}`;
    // Cada máquina alquilada por horas va en su renglón, con las suyas; el del espacio, sin lo que salieron. Las que van todo
    // el turno están en el precio del espacio. group: con cuáles se suma si no entran todos.
    let lines = (invoice.items ?? []).flatMap((item) => {
      const rentals = item.rentals ?? [];
      const included = (item.machines ?? []).map(legible).filter(Boolean).join(', ');
      const extra = included && ` + ${included}`;
      return [
        {
          label: `${rentedSpace(item.space)} — ${when(item.date, item)}${extra}`,
          group: rentedSpace(item.space) + extra,
          hours: item.hours,
          amount: rentals.reduce((rest, m) => rest - m.amount, item.amount),
        },
        ...rentals.map((m) => ({
          label: `${rentedMachine(m.name)} — ${when(item.date, m)}`,
          group: rentedMachine(m.name),
          hours: m.hours,
          amount: m.amount,
        })),
      ];
    });
    // Un detalle que no entra en un renglón (varios equipos, nombres largos) sigue en el de abajo.
    doc.font('Helvetica').fontSize(7);
    const one = doc.currentLineHeight(true);
    const heightOf = (line) => 10 + doc.heightOfString(line.label, { width: 240 }) - one;
    const fits = (list) => list.reduce((sum, line) => sum + heightOf(line), 0) <= DETAIL_HEIGHT;
    const add = (to, line) => {
      to.hours += line.hours;
      to.amount += line.amount;
    };
    if (!fits(lines)) {
      const grouped = new Map();
      for (const line of lines) {
        const group = grouped.get(line.group) ?? { label: line.group, hours: 0, amount: 0 };
        add(group, line);
        grouped.set(line.group, group);
      }
      lines = [...grouped.values()];
      // Si ni sumados entran (un nombre largo ocupa dos renglones), los últimos van juntos.
      const rest = { label: 'Alquiler de consultorio (otros)', hours: 0, amount: 0 };
      if (!fits(lines)) {
        while (!fits([...lines, rest])) add(rest, lines.pop());
        lines.push(rest);
      }
    }
    if (!lines.length)
      lines = [
        {
          label: `Alquiler de consultorio — ${rangeLabel(invoiceRange.from, invoiceRange.to)}`,
          hours,
          amount: total,
        },
      ];
    let lineY = y + 25;
    for (const line of lines) {
      doc.text(line.label, 43, lineY, { width: 240 });
      doc.text(Number(line.hours).toLocaleString('es-AR', { maximumFractionDigits: 2 }), 290, lineY);
      doc.text('horas', 350, lineY);
      doc.text(money(line.amount / (line.hours || 1)), 400, lineY, { width: 85, align: 'right' });
      doc.text(money(line.amount), 485, lineY, { width: 65, align: 'right' });
      lineY += heightOf(line);
    }
    y = Math.max(y + 100, lineY + 5);
    doc.fontSize(9);
    doc.text(`Subtotal: ${money(total)}`, 320, y, { width: 230, align: 'right' });
    doc.text('Importe otros tributos: $ 0,00', 320, y + 19, { width: 230, align: 'right' });
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(`Importe total: ${money(total)}`, 320, y + 39, { width: 230, align: 'right' });
    const qr = await QRCode.toBuffer(arcaQrUrl(invoice), { type: 'png', margin: 1, width: 300 });
    doc.image(qr, 42, 681, { width: 90 });
    doc.font('Helvetica-Bold').fontSize(10).text('Comprobante autorizado', 145, 695);
    doc.font('Helvetica').text(`CAE N°: ${invoice.cae}`, 310, 700);
    doc.text(`Fecha de vto. de CAE: ${dateLabel(invoice.caeDue)}`, 310, 720);
  }
  doc.end();
  return result;
}
