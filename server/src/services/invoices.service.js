import crypto from 'node:crypto';
import forge from 'node-forge';
import {
  CONCEPTO,
  CONDICION_IVA,
  DOC,
  ErrorArca,
  SERVICIO_PADRON,
  TIPO,
  consultarComprobante,
  consultarPadron,
  emitirComprobante,
  estadoServidores,
  firmarTRA,
  obtenerTicket,
  puntosVenta,
  ticketVigente,
  ultimoAutorizado,
} from '../adapters/arca.adapter.js';
import { arcaFetch } from '../adapters/arca-fetch.js';
import { invoiceDao } from '../DAO/mongo/invoice-mongo.dao.js';
import { reservationDao } from '../DAO/mongo/reservation-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { AppError, badRequest, conflict, notFound } from '../handlers/errors/custom-error.js';
import { isRented, rentedTotal } from '../utils/machine.util.js';
import { netIncome } from '../utils/reservation.util.js';
import { addDays, localNow, startOfDay } from '../utils/time.util.js';
import { monthRange, rangeKey, rangeLabel, rangeOf } from '../utils/invoice-range.util.js';
import { isValidCuit, normalizeCuit } from '../utils/cuit.util.js';
import * as T from '../utils/mail-templates.util.js';
import { creditNoteAsInvoice, renderInvoicesPdf } from '../utils/invoice-pdf.util.js';
import mongoose from 'mongoose';

const LOCK_SECONDS = 300;
const TICKET_LOCK_SECONDS = 60;
const PADRON_REST_MS = 10 * 60_000;
const NO_CERTIFICATE = 'Falta el certificado de ARCA en el servidor. Avisale a Entreturno';
const IVA_CODE = {
  monotributo: CONDICION_IVA.monotributo,
  responsable_inscripto: CONDICION_IVA.responsableInscripto,
  exento: CONDICION_IVA.exento,
  consumidor_final: CONDICION_IVA.consumidorFinal,
};
const listMissing = (items) => {
  const values = items.filter(Boolean);
  return values.length > 1 ? `${values.slice(0, -1).join(', ')} y ${values.at(-1)}` : (values[0] ?? null);
};
/** Las máquinas alquiladas por horas de un turno: no suman las mismas horas que el espacio. */
const rentalsOf = (r) =>
  r.machines.filter(isRented).map(({ name, start, end, amount }) => ({
    name,
    start,
    end,
    hours: (end - start) / 60,
    amount,
  }));
const blank = (value) => !String(value ?? '').trim();
const messageOf = (e) => (e instanceof Error ? e.message : String(e));
/** Lo que se le dice a la administradora: lo de ARCA, tal cual; una falla nuestra, sin el texto técnico (va al registro). */
const reasonOf = (e) =>
  e instanceof ErrorArca ? e.message : 'Algo falló en el sistema. Probá de nuevo en unos minutos';

/** Palabras de 2 letras o más, sin tildes ni mayúsculas, salvo las que se repiten en cualquier nombre. */
const NOT_A_NAME = new Set(['DE', 'DEL', 'LA', 'LOS', 'LAS', 'DR', 'DRA', 'LIC']);
const nameWords = (name) =>
  String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter((w) => w.length >= 2 && !NOT_A_NAME.has(w));
/** ¿Es la misma persona? Nombre y apellido: «Laura Gómez» y «GOMEZ LAURA BEATRIZ» sí; «Laura Pérez» no. */
const sameName = (a, b) => {
  const words = new Set(nameWords(a));
  return new Set(nameWords(b).filter((w) => words.has(w))).size >= 2;
};
const notesText = (list) => list.map((a) => (a.codigo ? `${a.codigo}: ${a.mensaje}` : a.mensaje)).join(' | ');
/** Hasta confirmar la que quedó en duda no se factura a nadie más: se podría repetir el número. */
const waitsFor = (name) =>
  `Primero hay que confirmar con ARCA la factura de ${name ?? 'otra profesional'}, que quedó en duda. Probá de nuevo en unos minutos`;
const fingerprintOf = (c) => crypto.createHash('sha256').update(JSON.stringify(c)).digest('hex');
/** Una factura en los cuadros de arriba de Facturación: de quién, de qué fechas y cuánto. */
const briefOf = (invoice) => ({
  id: String(invoice._id),
  tenant: { id: String(invoice.tenant?._id ?? ''), name: invoice.receptorName || invoice.tenant?.name },
  ...rangeOf(invoice),
  pointOfSale: invoice.pointOfSale,
  number: invoice.number,
  amount: invoice.amount,
});
/**
 * Un certificado o una clave guardados como variable de entorno pueden llegar con los saltos de
 * línea perdidos, con "\n" escritos, o enteros en base64. Esto los deja como PEM de nuevo.
 */
export function normalizePem(value) {
  let v = String(value ?? '')
    .trim()
    .replace(/\\n/g, '\n');
  if (!v.includes('-----BEGIN')) {
    const decoded = Buffer.from(v.replace(/\s+/g, ''), 'base64').toString('utf8');
    if (decoded.includes('-----BEGIN')) v = decoded;
  }
  const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(v);
  if (!m)
    throw new ErrorArca(
      'certificado_invalido',
      'No se pudo leer el certificado de ARCA. Avisale a Entreturno',
    );
  const lines = m[2].replace(/\s+/g, '').match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${m[1]}-----\n${lines.join('\n')}\n-----END ${m[1]}-----\n`;
}

/**
 * Facturación con ARCA (ex AFIP): "Facturar todo el mes" emite una Factura C por profesional con
 * todas sus reservas confirmadas del mes, y "Probar la conexión con ARCA". Portado del sistema de
 * Entreturno (supabase/functions/_compartido/facturar.ts) a esta base:
 *  - solo días terminados (hasta ayer): un turno de hoy todavía se puede cancelar;
 *  - a quien le falta la CUIT o la condición frente al IVA no se le factura;
 *  - el número se anota antes de mandarlo y una factura "incierta" se concilia en la corrida siguiente;
 *  - si alguna sigue en duda, no se emite ninguna otra en esa corrida;
 *  - un candado por numeración y el ticket de acceso se pide de a uno y se reusa.
 *  - si se cancela un turno ya facturado, la factura se anula entera con una nota de crédito (creditNote).
 * El modo (ARCA_MODE) se cambia solo desde las variables del servidor: apagado, prueba o real.
 *
 * deps.arca (tests): { fetchFn, firmar(ambiente, tra) }.
 */
export function createInvoicesService({ env, logger, notifier, clock, settingsService, arca = {} }) {
  const mode = env.ARCA_MODE ?? 'apagado';
  /** Las facturas que valen: las reales o, con el servidor en modo prueba, las de prueba. */
  const current = mode === 'prueba' ? 'prueba' : 'real';
  const fetchFn = arca.fetchFn ?? arcaFetch;

  function certCuit(pem) {
    if (!pem) return null;
    try {
      const subject = new crypto.X509Certificate(normalizePem(pem)).subject;
      return /(?:^|\n)serialNumber=CUIT\s+(\d{11})(?:\n|$)/i.exec(subject)?.[1] ?? null;
    } catch {
      logger.warn('No se pudo leer el certificado de ARCA');
      return null;
    }
  }

  /** La CUIT de Entreturno: la del certificado real, la que los consultorios autorizan en ARCA. */
  const representativeCuit = () => certCuit(env.ARCA_CERT);

  /** Quién consulta el padrón: el titular del certificado de ese ambiente. */
  const padronCuit = (ambiente) =>
    ambiente === 'real'
      ? representativeCuit()
      : (certCuit(env.ARCA_TEST_CERT) ?? (env.ARCA_TEST_CUIT || null));

  function firmar(ambiente, tra) {
    if (arca.firmar) return arca.firmar(ambiente, tra);
    const cert = ambiente === 'real' ? env.ARCA_CERT : env.ARCA_TEST_CERT;
    const key = ambiente === 'real' ? env.ARCA_KEY : env.ARCA_TEST_KEY;
    if (!cert || !key) throw new ErrorArca('falta_configurar', NO_CERTIFICATE);
    return firmarTRA(forge, tra, normalizePem(cert), normalizePem(key), clock());
  }

  async function emitter() {
    if (mode === 'prueba')
      return { cuit: env.ARCA_TEST_CUIT ?? '', pointOfSale: Number(env.ARCA_TEST_POINT_OF_SALE ?? 1) };
    const s = await settingsService.get();
    return { cuit: s.billing?.cuit ?? '', pointOfSale: s.billing?.pointOfSale ?? null };
  }

  /** El ticket de cada servicio va aparte: el de factura se sigue guardando como antes (solo con el ambiente). */
  async function ticketFor(ambiente, owner, servicio = 'wsfe') {
    const slot = servicio === 'wsfe' ? ambiente : `${ambiente}:${servicio}`;
    const read = () => invoiceDao.getTicket(slot);
    const saved = await read();
    if (ticketVigente(saved)) return saved;
    const key = `arca-ticket:${slot}`;
    for (let i = 1; ; i++) {
      if (await invoiceDao.lock(key, owner, TICKET_LOCK_SECONDS, clock())) break;
      if (i >= 10)
        throw new ErrorArca('ocupado', 'Ya se está pidiendo el acceso a ARCA. Probá de nuevo en un minuto');
      await new Promise((r) => setTimeout(r, 1000));
      const other = await read();
      if (ticketVigente(other)) return other;
    }
    try {
      return await obtenerTicket({
        ambiente,
        servicio,
        leer: read,
        guardar: (t) => invoiceDao.saveTicket(slot, t),
        firmar: (tra) => firmar(ambiente, tra),
        fetchFn,
      });
    } finally {
      await invoiceDao.unlock(key, owner).catch(() => {});
    }
  }

  /**
   * Nombre y domicilio fiscal de una CUIT, del padrón de ARCA (ws_sr_padron_a13). { found: false } si ARCA no la
   * tiene; lanza ErrorArca si no se pudo consultar.
   */
  async function lookupTaxpayer(cuit) {
    if (mode === 'apagado') throw new ErrorArca('apagado', 'La conexión con ARCA está apagada');
    const id = normalizeCuit(cuit);
    if (!isValidCuit(id)) throw badRequest('Revisá la CUIT: el último número no coincide.');
    const ambiente = mode;
    const asker = padronCuit(ambiente);
    if (!asker) throw new ErrorArca('falta_configurar', NO_CERTIFICATE);
    try {
      const ticket = await ticketFor(ambiente, crypto.randomUUID(), SERVICIO_PADRON);
      const cred = { token: ticket.token, sign: ticket.sign, cuit: asker };
      const persona = await consultarPadron(ambiente, cred, id, fetchFn);
      return persona ? { found: true, name: persona.nombre, address: persona.domicilio } : { found: false };
    } catch (e) {
      if (e instanceof ErrorArca && /notAuthorized|no autorizado/i.test(`${e.codigo} ${e.message}`)) {
        throw new ErrorArca(
          'sin_autorizacion',
          'Falta autorizar en ARCA la consulta al padrón (ws_sr_padron_a13) para el certificado de Entreturno',
        );
      }
      throw e;
    }
  }

  /** El botón "Traer de ARCA": como "Probar la conexión", contesta siempre y dice qué pasó. */
  async function padron(cuit) {
    try {
      return { ok: true, ...(await lookupTaxpayer(cuit)) };
    } catch (e) {
      if (!(e instanceof ErrorArca)) throw e;
      logger.warn({ code: e.codigo }, 'No se pudo consultar el padrón de ARCA');
      return { ok: false, error: { codigo: e.codigo, mensaje: messageOf(e) } };
    }
  }

  /**
   * Al aprobar la cuenta: si la profesional necesita el domicilio fiscal en la factura (no es consumidora final) y
   * no lo tiene, se trae del padrón. Solo si el nombre que tiene ARCA para esa CUIT se parece al de la cuenta, así una
   * CUIT equivocada no trae el domicilio de otra persona. Nunca falla: si no se puede, lo carga la dueña.
   */
  async function fillAddressFromArca(user) {
    if (mode === 'apagado' || user?.role !== 'tenant' || user.status !== 'aprobado') return false;
    if (user.ivaCondition === 'consumidor_final' || !blank(user.address) || !isValidCuit(user.cuit))
      return false;
    try {
      const found = await lookupTaxpayer(user.cuit);
      if (!found.found || blank(found.address)) return false;
      if (!sameName(user.name, found.name)) {
        logger.info(
          'El nombre que tiene ARCA no se parece al de la cuenta: el domicilio no se completó solo',
        );
        return false;
      }
      return await userDao.setAddressIfBlank(user._id, found.address);
    } catch (e) {
      logger.warn({ code: e?.codigo }, 'No se pudo traer el domicilio fiscal de ARCA');
      return false;
    }
  }

  let padronRestsUntil = 0;
  /**
   * El nombre de la profesional como lo tiene ARCA, para imprimirlo en la factura (como el facturador de Jarvis). Si
   * ARCA no la tiene o no contesta, va el de la cuenta: eso nunca frena la factura. Si el padrón falla una vez no se
   * insiste por un rato: se lo espera hasta 30 segundos, y «Facturar a todas» hace un pedido por cada profesional.
   */
  async function receptorNameFrom(cuit) {
    if (clock().getTime() < padronRestsUntil) return null;
    try {
      const found = await lookupTaxpayer(cuit);
      return found.found && !blank(found.name) ? found.name : null;
    } catch (e) {
      padronRestsUntil = clock().getTime() + PADRON_REST_MS;
      logger.warn(
        { code: e?.codigo },
        'No se pudo traer de ARCA el nombre para la factura: va el de la cuenta',
      );
      return null;
    }
  }

  function assertRange(from, to) {
    const valid = (s) =>
      /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') &&
      !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
      new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
    if (!valid(from) || !valid(to)) throw badRequest('Elegí fechas válidas.');
    if (from > to) throw badRequest('"Desde" tiene que ser anterior o igual a "hasta".');
    if (to >= localNow(clock()).date)
      throw badRequest(
        'La fecha "hasta" tiene que ser anterior a hoy: cada día se factura cuando ya terminó.',
      );
    if ((Date.parse(to) - Date.parse(from)) / 86400000 + 1 > 366)
      throw badRequest('Elegí como mucho un año.');
  }

  /**
   * Lo que quedó de reservas canceladas entre esas fechas (la seña o una parte): no entra en ninguna factura, así
   * que se muestra aparte. Las que siguen en una factura vigente no van: esperan su nota de crédito.
   */
  async function keptMoney(from, to, ambiente) {
    const list = await reservationDao.findKept(startOfDay(from), startOfDay(addDays(to, 1)));
    const taken = ambiente
      ? await invoiceDao.takenAmong(
          list.map((r) => r._id),
          ambiente,
        )
      : new Set();
    return list
      .filter((r) => !taken.has(String(r._id)))
      .map((r) => ({
        id: String(r._id),
        tenant: { id: String(r.tenant?._id ?? ''), name: r.tenant?.name },
        date: r.date,
        space: r.box?.name ?? 'Espacio',
        cancelledOn: localNow(r.cancel.at).date,
        amount: netIncome(r),
      }));
  }

  async function overview(from, to) {
    if (!to && /^\d{4}-\d{2}$/.test(from ?? '')) ({ from, to } = monthRange(from));
    assertRange(from, to);
    const period = rangeKey(from, to);
    const ambiente = mode === 'apagado' ? null : mode;
    const [reservations, allReservations, settings, emitterInfo] = await Promise.all([
      reservationDao.findConfirmedInRange(from, to),
      ambiente ? reservationDao.findInDateRange(from, to) : [],
      settingsService.get(),
      emitter(),
    ]);
    const invoices = ambiente
      ? await invoiceDao.findRelevant(
          period,
          ambiente,
          allReservations.map((r) => r._id),
        )
      : [];
    const [toReview, uncertain, kept] = await Promise.all([
      ambiente ? invoiceDao.findToReview(ambiente) : [],
      ambiente ? invoiceDao.findUncertain(ambiente) : [],
      keptMoney(from, to, ambiente),
    ]);
    const toVoid = ambiente ? await invoiceDao.findToVoid(ambiente) : [];
    // Turnos que ya están en una factura (emitida, en duda o para revisar): no se vuelven a facturar.
    // Se guarda en qué estado está esa factura para mostrarlo al lado de cada turno.
    const takenBy = new Map();
    for (const i of invoices) {
      if (!['emitida', 'incierta', 'revisar'].includes(i.status)) continue;
      for (const id of i.reservations) takenBy.set(String(id), i.status);
    }
    const billing = settings.billing ?? {};
    // Sin Ingresos Brutos ni inicio de actividades, como en el facturador de Jarvis: ARCA no los
    // pide para autorizar la factura, y la factura no los muestra.
    const emitterMissing = listMissing([
      blank(billing.businessName) && 'razón social',
      blank(billing.address) && 'domicilio comercial',
      !isValidCuit(emitterInfo.cuit) && 'CUIT',
      !emitterInfo.pointOfSale && 'punto de venta',
    ]);
    const byTenant = new Map();
    for (const r of reservations) {
      const id = String(r.tenant._id);
      const row = byTenant.get(id) ?? {
        tenant: r.tenant,
        amount: 0,
        unpaid: 0,
        hours: 0,
        reservations: [],
        items: [],
        all: { amount: 0, hours: 0, items: [] },
      };
      byTenant.set(id, row);
      const item = {
        date: r.date,
        space: r.box?.name ?? 'Espacio',
        start: r.start,
        end: r.end,
        hours: (r.end - r.start) / 60,
        machines: (r.machines ?? []).filter((m) => !isRented(m)).map((m) => m.name),
        amount: r.total,
        ...(rentedTotal(r) > 0 && { rentals: rentalsOf(r) }),
      };
      // Para mostrar: todos los turnos de las fechas, con los que ya están en una factura marcados.
      const invoiced = takenBy.get(String(r._id)) ?? null;
      row.all.amount += r.total;
      row.all.hours += item.hours;
      row.all.items.push({ ...item, invoiced });
      if (invoiced) continue;
      // Para facturar: solo lo que todavía no está en ninguna factura. Va el turno entero, aunque deba una parte.
      row.amount += r.total;
      row.unpaid += Math.max(0, r.total - r.paid);
      row.hours += item.hours;
      row.reservations.push(r._id);
      row.items.push(item);
    }
    const invByTenant = new Map(
      invoices.filter((i) => i.period === period).map((i) => [String(i.tenant._id ?? i.tenant), i]),
    );
    const rows = [...byTenant.values()].map((row) => {
      const inv = invByTenant.get(String(row.tenant._id));
      const missing = listMissing([
        blank(row.tenant.name) && 'nombre',
        !isValidCuit(row.tenant.cuit) && 'CUIT',
        !IVA_CODE[row.tenant.ivaCondition] && 'condición frente al IVA',
        // RG 1415, Anexo II, A-II: el domicilio va si es monotributista, inscripta o exenta; a consumidor final no.
        row.tenant.ivaCondition !== 'consumidor_final' && blank(row.tenant.address) && 'domicilio fiscal',
      ]);
      return {
        tenant: {
          id: String(row.tenant._id),
          name: row.tenant.name,
          cuit: row.tenant.cuit,
          ivaCondition: row.tenant.ivaCondition,
          address: row.tenant.address,
        },
        amount: row.amount,
        unpaid: row.unpaid,
        hours: row.hours,
        reservations: row.reservations,
        items: row.items,
        allAmount: row.all.amount,
        allHours: row.all.hours,
        allItems: row.all.items,
        missing: missing || null,
        invoice: inv ? { ...inv.toJSON(), ...rangeOf(inv) } : null,
        billed: invoices
          .filter(
            (i) =>
              i.period !== period &&
              ['emitida', 'incierta', 'revisar'].includes(i.status) &&
              String(i.tenant._id ?? i.tenant) === String(row.tenant._id),
          )
          .map((i) => ({
            ...i.toJSON(),
            ...rangeOf(i),
            count: i.reservations.filter((id) => reservations.some((r) => String(r._id) === String(id)))
              .length,
          }))
          .filter((i) => i.count),
        changed: Boolean(
          inv &&
          inv.status === 'emitida' &&
          inv.amount !==
            reservations
              .filter((r) => inv.reservations.some((id) => String(id) === String(r._id)))
              .reduce((sum, r) => sum + r.total, 0),
        ),
      };
    });
    return {
      mode,
      period,
      from,
      to,
      rows,
      emitterMissing,
      hasIssued: invoices.some((invoice) => ['emitida', 'anulada'].includes(invoice.status)),
      // Sean de las fechas que sean: facturas con turnos que después se cancelaron, y las que se están anulando
      // (con la nota de crédito en duda o para revisar).
      creditNotesDue: toVoid.map(({ invoice, cancelled }) => ({
        ...briefOf(invoice),
        count: invoice.reservations.length,
        cancelled: cancelled.length,
        cancelledAmount: cancelled.reduce((sum, r) => sum + r.total, 0),
        status: invoice.creditNote?.status ?? null,
        notes: notesText(invoice.creditNote?.notes ?? []) || null,
      })),
      reviews: toReview.map((i) => {
        const isNote = i.status === 'emitida';
        return {
          ...briefOf(i),
          kind: isNote ? 'nota' : 'factura',
          ...(isNote && { number: i.creditNote.number }),
        };
      }),
      // Las que quedaron en duda con ARCA y no se ven en la tabla: son de otras fechas.
      doubts: uncertain.filter((i) => !rows.some((row) => row.invoice?.id === String(i._id))).map(briefOf),
      kept,
      voided: invoices
        .filter((i) => i.status === 'anulada')
        .map((i) => ({
          id: String(i._id),
          tenant: { id: String(i.tenant?._id ?? ''), name: i.tenant?.name },
          ...rangeOf(i),
          pointOfSale: i.pointOfSale,
          number: i.number,
          amount: i.amount,
          creditNoteNumber: i.creditNote?.number,
        })),
    };
  }

  /* ---------- Turnos cargados cuando ya habían pasado ---------- */

  /** ¿Ya se le facturó esa fecha? Entonces un turno que se carga ahora va en otra factura. */
  async function isBilled(tenantId, date) {
    const issued = await invoiceDao.findIssuedDates(tenantId, current);
    return issued.map(rangeOf).some(({ from, to }) => from <= date && date <= to);
  }

  /** Para sacar ese turno: null si se puede, o la factura (emitida, en duda o para revisar) que ya lo tiene. */
  const releaseTurn = (reservationId) => invoiceDao.releaseTurn(reservationId, current);

  /** "Facturar todo el mes". Lo que no se pudo queda para la próxima corrida. */
  async function runMonth(period, options = {}) {
    const { from, to } = monthRange(period);
    return runRange(from, to, options);
  }

  async function runRange(rangeFrom, rangeTo, { tenantId, expected } = {}) {
    if (mode === 'apagado') {
      throw new AppError(
        409,
        'ARCA_APAGADO',
        'La facturación con ARCA todavía no está prendida en el servidor.',
      );
    }
    const ambiente = mode;
    const { rows, emitterMissing, period } = await overview(rangeFrom, rangeTo);
    if (tenantId && !rows.some((row) => row.tenant.id === tenantId)) {
      throw notFound('Esta persona no tiene turnos para facturar en ese mes.');
    }
    const uncertain = await invoiceDao.findUncertain(ambiente);
    for (const inv of uncertain) {
      const id = String(inv.tenant._id ?? inv.tenant);
      const existing = rows.find((row) => row.tenant.id === id && row.invoice?.id === String(inv._id));
      if (!existing)
        rows.push({ tenant: { id, name: inv.tenant.name }, invoice: inv.toJSON(), uncertainDoc: inv });
    }
    const from = await emitter();
    const billing = (await settingsService.get()).billing ?? {};
    // Cada una va con su name y su period: de paso se confirman las que estaban en duda, que pueden ser de otra persona o
    // de otras fechas.
    const summary = {
      ambiente,
      period,
      emitidas: [],
      rechazadas: [],
      inciertas: [],
      revisar: [],
      faltan: [],
      sinIntentar: [],
    };
    if (emitterMissing) {
      summary.error = {
        codigo: 'faltan_datos_facturacion',
        mensaje: `Faltan datos del consultorio para facturar: ${emitterMissing}. Cargalos en Ajustes → Facturación.`,
      };
      return summary;
    }
    // El cartel de «Facturar» mostró un monto y unos turnos: si cambiaron desde entonces, no se factura nada.
    if (expected && tenantId) {
      const row = rows.find((item) => item.tenant.id === tenantId);
      // De una que está en duda, el cartel mostró lo que quedó guardado en ella.
      const shown = row.invoice?.status === 'incierta' ? row.invoice : row;
      const now = new Set((shown.reservations ?? []).map(String));
      const same =
        shown.amount === expected.amount &&
        now.size === new Set(expected.reservations).size &&
        expected.reservations.every((id) => now.has(id));
      if (!same) {
        summary.error = {
          codigo: 'cambio_desde_el_cartel',
          mensaje: now.size
            ? 'No se facturó: cambiaron los turnos de esta profesional desde que abriste el cartel. Revisalos y volvé a tocar «Facturar».'
            : 'Ya no le queda nada por facturar en estas fechas: puede que se haya hecho desde otra ventana. Fijate en la lista.',
        };
        return summary;
      }
    }
    const today = localNow(clock()).date;
    const queue = [];
    for (const row of rows) {
      if (tenantId && row.tenant.id !== tenantId && row.invoice?.status !== 'incierta') continue;
      if (row.missing && row.invoice?.status !== 'incierta') {
        summary.faltan.push({ tenantId: row.tenant.id, name: row.tenant.name, missing: row.missing });
        continue;
      }
      const inv = row.invoice;
      if (inv?.status === 'emitida') continue;
      if (inv?.status === 'revisar') {
        summary.revisar.push({ tenantId: row.tenant.id, name: row.tenant.name, period });
        continue;
      }
      if (!row.reservations?.length && inv?.status !== 'incierta') {
        if (inv?.status === 'pendiente') {
          const previous = await invoiceDao.findOne(row.tenant.id, period, ambiente);
          if (previous) queue.push({ doc: previous, row, pending: false, onlyCheck: true });
        }
        continue;
      }
      if (inv?.status === 'incierta') {
        queue.push({
          doc: row.uncertainDoc ?? (await invoiceDao.findOne(row.tenant.id, period, ambiente)),
          row,
          pending: true,
        });
        continue;
      }
      const comprobante = {
        tipo: TIPO.factura.C,
        docTipo: DOC.cuit,
        docNro: row.tenant.cuit,
        condicionIva: IVA_CODE[row.tenant.ivaCondition],
        total: row.amount,
        fecha: today,
        servicioDesde: rangeFrom,
        servicioHasta: rangeTo,
        vencePago: today,
      };
      const data = {
        from: rangeFrom,
        to: rangeTo,
        amount: row.amount,
        hours: row.hours,
        reservations: row.reservations,
        items: row.items,
        // Solo se imprime: a ARCA va la CUIT (no entra en lo congelado ni en el fingerprint).
        receptorName: await receptorNameFrom(row.tenant.cuit),
        printed: {
          tenantName: row.tenant.name,
          tenantAddress: row.tenant.address,
          businessName: billing.businessName,
          businessAddress: billing.address,
        },
        comprobante,
        fingerprint: fingerprintOf({ comprobante, reservations: row.reservations.map(String) }),
      };
      const previous = inv ? await invoiceDao.findOne(row.tenant.id, period, ambiente) : null;
      const doc =
        (inv && (await invoiceDao.prepare(row.tenant.id, period, ambiente, data))) ||
        (await invoiceDao.create({
          tenant: row.tenant.id,
          period,
          env: ambiente,
          status: 'pendiente',
          ...data,
        }));
      if (doc) queue.push({ doc, row, pending: false, previousReservations: previous?.reservations ?? [] });
    }
    // Las "inciertas" primero: si alguna sigue en duda, no se emite ninguna otra.
    queue.sort((a, b) => Number(b.pending) - Number(a.pending));
    if (!queue.length) return summary;

    const owner = crypto.randomUUID();
    const held = new Set();
    const take = async (cuit, pv) => {
      const key = `arca:${ambiente}:${cuit}:${pv}:${TIPO.factura.C}`;
      if (!(await invoiceDao.lock(key, owner, LOCK_SECONDS, clock()))) {
        throw new ErrorArca('ocupado', 'Ya se está facturando: probá de nuevo en un par de minutos');
      }
      held.add(key);
    };
    try {
      await take(from.cuit, from.pointOfSale);
      const ticket = await ticketFor(ambiente, owner);
      const currentUncertain = await invoiceDao.findUncertain(ambiente);
      const queuedIds = new Set(queue.filter((item) => item.pending).map((item) => String(item.doc._id)));
      const other = currentUncertain.find((item) => !queuedIds.has(String(item._id)));
      if (other) {
        for (const q of queue)
          summary.sinIntentar.push({ tenantId: q.row.tenant.id, motivo: waitsFor(other.tenant?.name) });
        return summary;
      }
      for (let i = 0; i < queue.length; i++) {
        const { doc, row, previousReservations = [], onlyCheck = false } = queue[i];
        const cuit = doc.emitterCuit ?? from.cuit;
        const pv = doc.pointOfSale ?? from.pointOfSale;
        await take(cuit, pv);
        try {
          if (
            doc.status !== 'incierta' &&
            (await invoiceDao.hasTaken([...doc.reservations, ...previousReservations], ambiente, doc._id))
          ) {
            summary.sinIntentar.push({
              tenantId: row.tenant.id,
              motivo: 'Algunos turnos ya se facturaron en otra factura: volvé a cargar la página.',
            });
            continue;
          }
          if (onlyCheck) continue;
          let numbered = doc.status === 'incierta';
          const r = await emitirComprobante({
            ambiente,
            cred: { token: ticket.token, sign: ticket.sign, cuit },
            comprobante: { ...doc.comprobante, puntoVenta: pv, concepto: CONCEPTO.servicios },
            antesDeEnviar: async (number) => {
              // Mientras contestaba ARCA pudieron sacar uno de esos turnos (removeLate). Con el número anotado ya no se puede.
              if (!numbered && !(await invoiceDao.turnsStand(doc.reservations)))
                throw new Error('factura_cambio');
              const ok = await invoiceDao.reserveNumber(doc._id, {
                fingerprint: doc.fingerprint,
                number,
                emitterCuit: cuit,
                pointOfSale: pv,
                owner,
                at: clock(),
              });
              if (!ok) throw new Error('factura_cambio');
              numbered = true;
            },
            pendiente:
              doc.status === 'incierta' && doc.number ? { numero: doc.number, desde: doc.numberAt } : null,
            fetchFn,
            ahora: clock(),
          });
          const notes = [...r.errores, ...r.observaciones];
          if (r.resultado === 'A') {
            const done = await invoiceDao.setResult(doc._id, {
              status: 'emitida',
              number: r.numero,
              cae: r.cae,
              caeDue: r.caeVence,
              notes,
            });
            const issued = {
              tenantId: row.tenant.id,
              name: row.tenant.name,
              id: String(doc._id),
              period: doc.period,
              pointOfSale: pv,
              number: r.numero,
              cae: r.cae,
            };
            summary.emitidas.push(issued);
            issued.mailed = await notifyIssued(done);
          } else {
            await invoiceDao.setResult(doc._id, { status: 'rechazada', notes });
            summary.rechazadas.push({
              tenantId: row.tenant.id,
              name: row.tenant.name,
              period: doc.period,
              motivo: notesText(notes) || 'ARCA la rechazó sin decir por qué',
            });
          }
        } catch (e) {
          if (e instanceof ErrorArca && e.codigo === 'incierto') {
            summary.inciertas.push({
              tenantId: row.tenant.id,
              name: row.tenant.name,
              period: doc.period,
              number: e.numero,
            });
            for (const q of queue.slice(i + 1))
              summary.sinIntentar.push({ tenantId: q.row.tenant.id, motivo: waitsFor(row.tenant.name) });
            break;
          }
          if (e instanceof ErrorArca && e.codigo === 'pendiente_no_coincide') {
            await invoiceDao.setResult(doc._id, {
              status: 'revisar',
              notes: [{ codigo: 0, mensaje: e.message }],
            });
            summary.revisar.push({ tenantId: row.tenant.id, name: row.tenant.name, period: doc.period });
            continue;
          }
          if (messageOf(e) === 'factura_cambio') {
            summary.sinIntentar.push({
              tenantId: row.tenant.id,
              motivo: 'Cambió mientras se facturaba: volvé a facturar',
            });
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      logger.error(
        { code: e?.codigo, msg: messageOf(e), cause: e?.cause?.code ?? e?.cause?.name },
        'Falló la facturación con ARCA',
      );
      summary.error = { codigo: e instanceof ErrorArca ? e.codigo : 'falla', mensaje: reasonOf(e) };
    } finally {
      for (const key of held) await invoiceDao.unlock(key, owner).catch(() => {});
    }
    return summary;
  }

  /** El PDF para el mail. Si no se puede armar, el mail sale igual: la factura ya está hecha y la baja de la página. */
  async function pdfToAttach(invoice, options) {
    try {
      const { buffer, name } = await pdfOf(invoice, options);
      return [{ name, content: buffer }];
    } catch (err) {
      logger.error({ err }, 'No se pudo armar el PDF para el mail');
      return [];
    }
  }

  /** El mail a la profesional con su factura (solo las reales). Dice si salió; undefined si no correspondía mandarlo. */
  async function notifyIssued(invoice) {
    if (invoice?.env !== 'real' || !invoice.tenant) return undefined;
    const { from, to } = rangeOf(invoice);
    const files = await pdfToAttach(invoice);
    return notifier.notify(
      invoice.tenant,
      ...T.facturaEmitida(invoice.tenant, {
        periodLabel: rangeLabel(from, to),
        pointOfSale: invoice.pointOfSale,
        number: invoice.number,
        amount: invoice.amount,
        cae: invoice.cae,
        caeDue: invoice.caeDue,
        attached: files.length > 0,
      }),
      { files },
    );
  }

  /** Salió la nota de crédito: la factura queda anulada y se le avisa a la profesional (solo si es real). */
  async function completeCreditNote(doc, r, notes, comprobante) {
    const range = rangeOf(doc);
    const voided = await invoiceDao.voidWithCreditNote(doc._id, {
      period: `${doc.period}#nc-${r.numero}`,
      ...range,
      number: r.numero,
      cae: r.cae,
      caeDue: r.caeVence,
      notes,
      comprobante,
    });
    if (doc.env === 'real' && doc.tenant) {
      const turns = await reservationDao.findByIds(doc.reservations);
      const files = await pdfToAttach(voided, { note: true });
      await notifier.notify(
        doc.tenant,
        ...T.notaDeCreditoEmitida(doc.tenant, {
          cancelled: turns.some((r) => r.status === 'cancelada'),
          periodLabel: rangeLabel(range.from, range.to),
          pointOfSale: doc.pointOfSale,
          number: r.numero,
          invoiceNumber: doc.number,
          amount: doc.amount,
          cae: r.cae,
          caeDue: r.caeVence,
          attached: files.length > 0,
        }),
        { files },
      );
    }
  }

  /** Emite (o termina de confirmar) la nota de crédito de una factura. Se llama con el candado tomado. */
  async function issueCreditNote(invoice, { ticket, by }) {
    const cuit = invoice.emitterCuit;
    const pv = invoice.pointOfSale;
    let doc = invoice;
    if (invoice.creditNote?.status !== 'incierta') {
      const today = localNow(clock()).date;
      const c = invoice.comprobante;
      doc = await invoiceDao.prepareCreditNote(invoice._id, {
        by,
        comprobante: {
          tipo: TIPO.notaCredito.C,
          docTipo: c.docTipo,
          docNro: c.docNro,
          condicionIva: c.condicionIva,
          total: c.total,
          fecha: today,
          servicioDesde: c.servicioDesde,
          servicioHasta: c.servicioHasta,
          vencePago: today,
          asociado: { tipo: c.tipo, puntoVenta: pv, numero: invoice.number, cuit, fecha: c.fecha },
        },
      });
      if (!doc) throw new ErrorArca('factura_cambio', 'La factura cambió mientras tanto: recargá la página');
    }
    const note = doc.creditNote;
    let r;
    try {
      r = await emitirComprobante({
        ambiente: doc.env,
        cred: { token: ticket.token, sign: ticket.sign, cuit },
        comprobante: { ...note.comprobante, puntoVenta: pv, concepto: CONCEPTO.servicios },
        antesDeEnviar: async (number) => {
          if (!(await invoiceDao.reserveCreditNoteNumber(doc._id, { number, at: clock() })))
            throw new ErrorArca('factura_cambio', 'La factura cambió mientras tanto: recargá la página');
        },
        pendiente:
          note.status === 'incierta' && note.number ? { numero: note.number, desde: note.numberAt } : null,
        fetchFn,
        ahora: clock(),
      });
    } catch (e) {
      if (e instanceof ErrorArca && e.codigo === 'incierto') return { status: 'incierta', number: e.numero };
      if (e instanceof ErrorArca && e.codigo === 'pendiente_no_coincide') {
        await invoiceDao.setCreditNoteStatus(doc._id, 'revisar', [{ codigo: 0, mensaje: e.message }]);
        return { status: 'revisar', motivo: e.message };
      }
      throw e;
    }
    const notes = [...r.errores, ...r.observaciones];
    if (r.resultado !== 'A') {
      await invoiceDao.setCreditNoteStatus(doc._id, 'rechazada', notes);
      return { status: 'rechazada', motivo: notesText(notes) || 'ARCA la rechazó sin decir por qué' };
    }
    await completeCreditNote(doc, r, notes);
    return { status: 'emitida', id: String(doc._id), number: r.numero, cae: r.cae };
  }

  /**
   * Anula una factura emitida: nota de crédito C por el total. Sirve si se cancelaron turnos y también si salió
   * mal (otra CUIT, otra condición). Los turnos que no se cancelaron quedan libres para facturarlos de nuevo. Las notas tienen su propia numeración (y su candado); si hay otra
   * en duda en esa numeración, primero se confirma esa.
   */
  async function creditNote(id, by) {
    if (mode === 'apagado')
      throw new AppError(
        409,
        'ARCA_APAGADO',
        'La facturación con ARCA todavía no está prendida en el servidor.',
      );
    const invoice = mongoose.isValidObjectId(id) ? await invoiceDao.findById(id) : null;
    if (!invoice || invoice.env !== mode) throw notFound('No encontramos esa factura.');
    const assertCanVoid = (i) => {
      if (i?.status === 'anulada') throw conflict('Esa factura ya está anulada con una nota de crédito.');
      if (i?.status !== 'emitida') throw conflict('Solo se anula una factura emitida.');
      if (i.creditNote?.status === 'revisar')
        throw conflict(
          'La nota de crédito de esa factura quedó para revisar: resolvela en «Para revisar con ARCA».',
        );
    };
    assertCanVoid(invoice);

    const owner = crypto.randomUUID();
    const key = `arca:${mode}:${invoice.emitterCuit}:${invoice.pointOfSale}:${TIPO.notaCredito.C}`;
    const take = async () => {
      if (!(await invoiceDao.lock(key, owner, LOCK_SECONDS, clock())))
        throw new ErrorArca('ocupado', 'Ya se está haciendo una nota de crédito: probá en un par de minutos');
    };
    try {
      await take();
      const ticket = await ticketFor(mode, owner);
      const uncertain = await invoiceDao.findUncertainCreditNotes(
        mode,
        invoice.emitterCuit,
        invoice.pointOfSale,
      );
      for (const other of uncertain.filter((x) => x.id !== invoice.id)) {
        await take();
        if ((await issueCreditNote(other, { ticket, by })).status === 'incierta')
          throw new ErrorArca(
            'otra_en_duda',
            `Primero hay que confirmar la nota de crédito de ${other.tenant?.name ?? 'otra profesional'}, que quedó en duda: probá en unos minutos`,
          );
      }
      await take();
      const fresh = await invoiceDao.findById(invoice._id); // con el candado: pudo cambiar mientras se esperaba
      assertCanVoid(fresh);
      return await issueCreditNote(fresh, { ticket, by });
    } catch (e) {
      return arcaProblem(e, 'Falló la nota de crédito con ARCA');
    } finally {
      await invoiceDao.unlock(key, owner).catch(() => {});
    }
  }

  /** La factura (o la nota de crédito) que quedó para revisar, con lo que se le mandó a ARCA. */
  async function reviewTarget(id) {
    if (mode === 'apagado')
      throw new AppError(
        409,
        'ARCA_APAGADO',
        'La facturación con ARCA todavía no está prendida en el servidor.',
      );
    const doc = mongoose.isValidObjectId(id) ? await invoiceDao.findById(id) : null;
    if (!doc || doc.env !== mode) throw notFound('No encontramos esa factura.');
    const isNote = doc.status === 'emitida' && doc.creditNote?.status === 'revisar';
    if (!isNote && doc.status !== 'revisar') throw conflict('Esa factura no está para revisar.');
    const sent = isNote ? doc.creditNote : doc;
    return { doc, isNote, number: sent.number, comprobante: sent.comprobante };
  }

  /**
   * Qué tiene ARCA con ese número y qué corresponde hacer. No lo elige la administradora, así no se factura dos
   * veces ni se pierde una factura:
   *  - «vincular»: es para la misma CUIT y por el mismo monto (y, si es una nota, anula la misma factura): es la nuestra;
   *  - «liberar»: es otra cosa, o no hay nada: la nuestra no salió y se puede volver a hacer.
   */
  async function askArca({ doc, number, comprobante: c }, owner) {
    const ticket = await ticketFor(mode, owner);
    const cred = { token: ticket.token, sign: ticket.sign, cuit: doc.emitterCuit };
    const found = await consultarComprobante(mode, cred, doc.pointOfSale, c.tipo, number, fetchFn);
    const digits = (v) => String(v ?? '').replace(/\D/g, '');
    const ours =
      found?.resultado === 'A' &&
      /^\d{14}$/.test(found.cae ?? '') &&
      found.docTipo === c.docTipo &&
      digits(found.docNro) === digits(c.docNro) &&
      Math.round(found.total * 100) === Math.round(c.total * 100) &&
      (!c.asociado ||
        found.asociados.some(
          (a) =>
            a.tipo === c.asociado.tipo &&
            a.puntoVenta === c.asociado.puntoVenta &&
            a.numero === c.asociado.numero,
        ));
    return { found, action: ours ? 'vincular' : 'liberar' };
  }

  const arcaProblem = (e, what) => {
    if (e instanceof AppError) throw e;
    logger.error({ code: e?.codigo, msg: messageOf(e), cause: e?.cause?.code ?? e?.cause?.name }, what);
    return { status: 'error', codigo: e instanceof ErrorArca ? e.codigo : 'falla', motivo: reasonOf(e) };
  };

  /** Para el cartel de «Revisar con ARCA»: lo nuestro, lo de ARCA y qué corresponde. No cambia nada. */
  async function review(id) {
    const target = await reviewTarget(id);
    try {
      const { found, action } = await askArca(target, crypto.randomUUID());
      const c = target.comprobante;
      return {
        status: 'ok',
        kind: target.isNote ? 'nota' : 'factura',
        number: target.number,
        pointOfSale: target.doc.pointOfSale,
        ours: { docNro: c.docNro, total: c.total, fecha: c.fecha },
        arca: found && { docNro: found.docNro, total: found.total, fecha: found.fecha, cae: found.cae },
        action,
      };
    } catch (e) {
      return arcaProblem(e, 'No se pudo revisar la factura con ARCA');
    }
  }

  /** Resuelve una factura para revisar. Se le vuelve a preguntar a ARCA: si ya no corresponde eso, no hace nada. */
  async function resolveReview(id, action, by) {
    const { doc: seen, comprobante } = await reviewTarget(id);
    const owner = crypto.randomUUID();
    const key = `arca:${mode}:${seen.emitterCuit}:${seen.pointOfSale}:${comprobante.tipo}`;
    if (!(await invoiceDao.lock(key, owner, LOCK_SECONDS, clock())))
      throw conflict('Se está facturando en este momento: probá de nuevo en un par de minutos.');
    try {
      const target = await reviewTarget(id); // con el candado: pudo cambiar mientras se esperaba
      const { doc, isNote, number } = target;
      const now = await askArca(target, owner);
      if (now.action !== action)
        throw conflict('Lo que tiene ARCA cambió desde que abriste el cartel: volvé a abrirlo.');
      if (action === 'vincular') {
        const q = now.found;
        // Lo que se imprime tiene que ser lo que ARCA autorizó.
        const authorized = {
          ...target.comprobante,
          fecha: q.fecha,
          servicioDesde: q.servicioDesde,
          servicioHasta: q.servicioHasta,
          vencePago: q.vencePago,
          condicionIva: q.condicionIva ?? target.comprobante.condicionIva,
        };
        if (isNote) await completeCreditNote(doc, q, [], authorized);
        else
          await notifyIssued(
            await invoiceDao.setResult(doc._id, {
              status: 'emitida',
              comprobante: authorized,
              cae: q.cae,
              caeDue: q.caeVence,
              notes: [],
            }),
          );
      } else {
        const notes = [{ codigo: 0, mensaje: `El número ${number} no era de este comprobante: se liberó` }];
        if (isNote) await invoiceDao.setCreditNoteStatus(doc._id, 'rechazada', notes);
        else await invoiceDao.setResult(doc._id, { status: 'rechazada', notes });
      }
      await invoiceDao.setReview(doc._id, { action, by, at: clock() });
      return { status: 'ok', action };
    } catch (e) {
      return arcaProblem(e, 'No se pudo resolver la factura para revisar');
    } finally {
      await invoiceDao.unlock(key, owner).catch(() => {});
    }
  }

  /** "Probar la conexión con ARCA": servidores, ticket, puntos de venta y último número. No emite nada. */
  async function testConnection() {
    if (mode === 'apagado') return { mode };
    const ambiente = mode;
    const from = await emitter();
    const out = { mode, pointOfSale: from.pointOfSale };
    try {
      out.servers = await estadoServidores(ambiente, fetchFn);
      const ticket = await ticketFor(ambiente, crypto.randomUUID());
      out.ticketExpires = ticket.vence;
      const cred = { token: ticket.token, sign: ticket.sign, cuit: from.cuit };
      out.pointsOfSale = (await puntosVenta(ambiente, cred, fetchFn)).map((p) => p.numero);
      out.lastNumber = await ultimoAutorizado(ambiente, cred, from.pointOfSale, TIPO.factura.C, fetchFn);
      out.ok = true;
    } catch (e) {
      out.ok = false;
      out.error = { codigo: e instanceof ErrorArca ? e.codigo : 'falla', mensaje: reasonOf(e) };
    }
    return out;
  }

  /** El PDF de una factura emitida o, con note, el de la nota de crédito que la anuló: { buffer, name }. */
  async function pdfOf(invoice, { note = false } = {}) {
    const { tenant } = invoice;
    const billing = (await settingsService.get()).billing ?? {};
    const { from, to } = rangeOf(invoice);
    return {
      buffer: await renderInvoicesPdf([
        { invoice: note ? creditNoteAsInvoice(invoice) : invoice, tenant, billing },
      ]),
      name: `${note ? 'Nota de crédito' : 'Factura'} - ${tenant?.name ?? 'Profesional'} - ${rangeLabel(from, to, true)}.pdf`,
    };
  }

  /** own: si la pide la profesional, que sea de las suyas (ownOf). */
  async function pdfForId(id, own) {
    const invoice = mongoose.isValidObjectId(id) ? await invoiceDao.findIssuedById(id, own) : null;
    if (!invoice) throw notFound('No encontramos esa factura.');
    return pdfOf(invoice);
  }

  async function pdfForCreditNote(id, own) {
    const invoice = mongoose.isValidObjectId(id) ? await invoiceDao.findIssuedById(id, own) : null;
    if (invoice?.status !== 'anulada') throw notFound('Esa factura no tiene una nota de crédito emitida.');
    return pdfOf(invoice, { note: true });
  }

  /* ---------- Lo que ve la profesional ---------- */

  /** Las suyas. */
  const ownOf = (user) => ({ tenant: user._id, env: current });

  /** «Mis facturas»: solo lo que se muestra. test: son de prueba. */
  async function mine(user) {
    const list = await invoiceDao.findIssuedOf(user._id, current);
    return {
      test: current === 'prueba',
      invoices: list.map((i) => ({
        id: String(i._id),
        ...rangeOf(i),
        pointOfSale: i.pointOfSale,
        number: i.number,
        amount: i.amount,
        date: i.comprobante.fecha,
        status: i.status,
        ...(i.status === 'anulada' && { creditNoteNumber: i.creditNote?.number }),
      })),
    };
  }
  const myPdf = (user, id) => pdfForId(id, ownOf(user));
  const myCreditNotePdf = (user, id) => pdfForCreditNote(id, ownOf(user));

  async function pdfForPeriod(from, to) {
    if (!to && /^\d{4}-\d{2}$/.test(from ?? '')) ({ from, to } = monthRange(from));
    assertRange(from, to);
    const period = rangeKey(from, to);
    const reservations = await reservationDao.findInDateRange(from, to);
    const invoices =
      mode === 'apagado'
        ? []
        : (
            await invoiceDao.findRelevant(
              period,
              mode,
              reservations.map((r) => r._id),
            )
          ).filter((i) => ['emitida', 'anulada'].includes(i.status));
    if (!invoices.length) throw notFound('No hay facturas emitidas para esas fechas.');
    const billing = (await settingsService.get()).billing ?? {};
    return {
      buffer: await renderInvoicesPdf(
        // Una anulada va con su nota de crédito atrás.
        invoices.flatMap((invoice) =>
          [invoice, ...(invoice.status === 'anulada' ? [creditNoteAsInvoice(invoice)] : [])].map((i) => ({
            invoice: i,
            tenant: invoice.tenant,
            billing,
          })),
        ),
      ),
      name: `Facturas ${rangeLabel(from, to, true)}.pdf`,
    };
  }

  return {
    overview,
    isBilled,
    releaseTurn,
    runMonth,
    runRange,
    creditNote,
    review,
    resolveReview,
    testConnection,
    pdfForId,
    pdfForCreditNote,
    pdfForPeriod,
    mine,
    myPdf,
    myCreditNotePdf,
    representativeCuit,
    padron,
    fillAddressFromArca,
    mode: () => mode,
  };
}
