import { MONTHS, addDays } from '../../../shared/utils/format.js';

/* Lo que comparten Facturación, «Facturar a todas» y «Mis facturas». */

/* ---------- Cómo se escribe ---------- */

export const rangeLabel = (from, to, file = false) => {
  const [y, m] = from.split('-').map(Number);
  const end = `${from.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
  if (from.endsWith('-01') && to === end) return `${MONTHS[m - 1].toLowerCase()} de ${y}`;
  const date = (s) =>
    s
      .split('-')
      .reverse()
      .join(file ? '-' : '/');
  return from === to ? `del ${date(from)}` : `del ${date(from)} al ${date(to)}`;
};
/** «octubre de 2026» → «de octubre de 2026»; «del 1/10 al 7/10» queda igual. */
export const ofRange = (from, to) => {
  const label = rangeLabel(from, to);
  return label.startsWith('del ') ? label : `de ${label}`;
};
export const numberLabel = (pointOfSale, number) =>
  `${String(pointOfSale).padStart(5, '0')}-${String(number).padStart(8, '0')}`;
export const invoiceFileName = (name, from, to) => `Factura - ${name} - ${rangeLabel(from, to, true)}.pdf`;
export const creditNoteFileName = (name, from, to) =>
  `Nota de crédito - ${name} - ${rangeLabel(from, to, true)}.pdf`;
export const turnsText = (n) => (n === 1 ? '1 turno' : `${n} turnos`);
const noDot = (text) => String(text).replace(/[.\s]+$/, '');
/** Con un solo punto al final, traiga o no el suyo. */
export const sentence = (text) => `${noDot(text)}.`;
/** «uno, dos y tres»; «Diego e Inés» */
export const listText = (items) => new Intl.ListFormat('es').format(items);

/* ---------- A quién y qué se le factura ---------- */

/** Desde y hasta de una factura; si no vinieran, salen de su clave («2026-09» es del 1 al último día). */
export const invoiceDates = (inv) => {
  if (inv.from && inv.to) return inv;
  if (inv.period.includes('..')) {
    const [from, to] = inv.period.split('..');
    return { from, to };
  }
  const [y, m] = inv.period.split('-').map(Number);
  const last = String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
  return { from: `${inv.period}-01`, to: `${inv.period}-${last}` };
};

/** Por qué no se le puede facturar a esta fila todavía, o null si se puede. */
export function lockReason(row, mode, emitterMissing) {
  if (mode === 'apagado') return 'La facturación está apagada en el servidor.';
  if (emitterMissing) return 'Faltan datos del consultorio para la factura.';
  // Una factura «incierta» ya se mandó a ARCA: se concilia aunque falten datos de la profesional.
  if (row.missing && row.invoice?.status !== 'incierta')
    return 'Faltan datos de la profesional para la factura.';
  return null;
}

/** Si la fila tiene el botón «Facturar»: le queda algo sin facturar o tiene una factura en duda para confirmar. */
export const canBill = (row) =>
  row.invoice?.status !== 'emitida' && (row.reservations?.length > 0 || row.invoice?.status === 'incierta');

/** Lo que se le va a facturar: los turnos que le faltan o, si le quedó una en duda, esa misma. */
export function toBill(row) {
  const pending = row.invoice?.status === 'incierta';
  const { amount = 0, hours = 0, reservations = [] } = pending ? row.invoice : row;
  return {
    tenant: row.tenant.id,
    name: row.tenant.name,
    pending,
    amount,
    hours,
    reservations,
    unpaid: pending ? 0 : (row.unpaid ?? 0),
  };
}

/** A quiénes se les puede facturar de una vez: primero la que quedó en duda, que frena a las demás. */
export const billable = (rows, mode, emitterMissing) =>
  rows
    .filter(
      (row) => canBill(row) && row.invoice?.status !== 'revisar' && !lockReason(row, mode, emitterMissing),
    )
    .map(toBill)
    .sort((a, b) => Number(b.pending) - Number(a.pending));

const THE = {
  nombre: 'el nombre',
  CUIT: 'la CUIT',
  'condición frente al IVA': 'la condición frente al IVA',
  'domicilio fiscal': 'el domicilio fiscal',
};
/** Por qué no entra en «Facturar a todas», o null si no le falta nada. missing viene como «CUIT y domicilio fiscal». */
function outReason(row) {
  if (row.invoice?.status === 'revisar') return 'su factura está para revisar';
  if (!row.reservations?.length) return null;
  if (row.invoice?.status === 'emitida') return 'ya tiene una factura de estas fechas';
  if (!row.missing || row.invoice?.status === 'incierta') return null;
  const items = row.missing.split(/, | y /).map((item) => THE[item] ?? item);
  return `le falta${items.length > 1 ? 'n' : ''} ${listText(items)}`;
}

const MOST_NAMED = 3;
/** «Diego Sosa queda afuera: le falta el domicilio fiscal.», o '' si entran todas. Si son muchas, nombra a las primeras. */
export function leftOutText(rows) {
  const out = rows.map((row) => ({ name: row.tenant.name, why: outReason(row) })).filter((item) => item.why);
  if (out.length < 2) return out.map(({ name, why }) => `${name} queda afuera: ${why}.`).join('');
  const more = out.length - MOST_NAMED;
  const named = out.slice(0, more > 1 ? MOST_NAMED : out.length).map(({ name, why }) => `${name} (${why})`);
  return `Quedan afuera ${listText(more > 1 ? [...named, `${more} más`] : named)}.`;
}

/**
 * Las fechas para hacerle otra factura con los turnos que le faltan, si la de estas fechas ya está hecha: del primero al
 * último. Hay una sola por persona y por fechas, así que si esas ya las usó va el día del primero; y si también, desde
 * algún día antes.
 */
export function datesForRest(row) {
  const days = row.items.map((item) => item.date).sort();
  const [first, last] = [days[0], days.at(-1)];
  const used = new Set([row.invoice, ...(row.billed ?? [])].map(invoiceDates).map((d) => d.from + d.to));
  if (!used.has(first + last)) return { from: first, to: last };
  let from = first;
  while (used.has(from + first)) from = addDays(from, -1);
  return { from, to: first };
}

/* ---------- Cómo salió ---------- */

/**
 * ¿Es la que se pidió? De paso el servidor confirma las que estaban en duda, que pueden ser de la misma persona pero de
 * otras fechas.
 */
const isHers = (r, tenant) => (x) => x.tenantId === tenant && (!x.period || x.period === r.period);
/** La factura que le salió a esa profesional: { id, pointOfSale, number, mailed }. mailed en false: el mail no salió. */
export const issuedTo = (r, tenant) => r.emitidas.find(isHers(r, tenant));
export const NO_MAIL = 'El mail no salió: mandale vos el PDF.';

/** Por qué no salió la factura de esa profesional y qué hacer; nada, si salió o si no había qué facturar. */
export function runProblem(r, { tenant, name }) {
  const hers = (list) => list.find(isHers(r, tenant));
  if (hers(r.emitidas)) return null;
  if (r.error) return sentence(r.error.mensaje);
  const rejected = hers(r.rechazadas);
  if (rejected)
    return `ARCA rechazó la factura de ${name}: ${sentence(rejected.motivo)} Revisá eso y volvé a tocar «Facturar».`;
  if (hers(r.inciertas))
    return `ARCA no contestó y no se sabe si la factura de ${name} salió. En unos 3 minutos volvé a tocar «Facturar»: primero se lo pregunta, para no hacerla dos veces.`;
  if (hers(r.revisar))
    return `La factura de ${name} quedó para revisar: resolvela arriba, en «Para revisar con ARCA».`;
  const skipped = hers(r.sinIntentar);
  if (skipped) return `No se facturó a ${name}. ${sentence(skipped.motivo)}`;
  const missing = hers(r.faltan);
  return missing ? `No se facturó a ${name}: falta ${sentence(missing.missing)}` : null;
}

/**
 * Lo que pasó de paso con las que estaban en duda y no son la que se pidió (de otra persona o de otras fechas): hay que
 * contarlo ahí, porque después no se ve en la tabla. [{ tenantId, here, bad, text, issued }]. here: es de las fechas del
 * pedido. bad: falta hacer algo. issued: la factura, si salió.
 */
export function alsoSettled(r, tenant) {
  // Sin period es un servidor de antes, que no dice de quién es: de esas no se habla.
  const others = (list) => list.filter((x) => x.period && !isHers(r, tenant)(x));
  const tell = (x, end, more) => {
    const { from, to } = invoiceDates(x);
    return {
      tenantId: x.tenantId,
      here: x.period === r.period,
      bad: true,
      text: `La factura de ${x.name} ${ofRange(from, to)}, que había quedado en duda, ${end}`,
      ...more,
    };
  };
  return [
    ...others(r.rechazadas).map((x) =>
      tell(x, `no salió: ARCA la rechazó (${noDot(x.motivo)}). Elegí esas fechas y hacela de nuevo.`),
    ),
    ...others(r.revisar).map((x) =>
      tell(x, 'quedó para revisar: resolvela arriba, en «Para revisar con ARCA».'),
    ),
    ...others(r.emitidas).map((x) => {
      const noMail = x.mailed === false;
      const end = `salió: es la N.º ${numberLabel(x.pointOfSale, x.number)}.${noMail ? ` ${NO_MAIL}` : ''}`;
      return tell(x, end, { bad: noMail, issued: x });
    }),
  ];
}

/** Lo mismo que runProblem, si el pedido falló y no hubo respuesta. */
export function failProblem(err, { name }) {
  if (err.status && err.status < 500) return sentence(err.message);
  return `${err.status ? 'Algo falló' : 'Se cortó la conexión'} y no se sabe si la factura de ${name} salió. Antes de volver a facturarle, fijate en la lista cómo quedó.`;
}
