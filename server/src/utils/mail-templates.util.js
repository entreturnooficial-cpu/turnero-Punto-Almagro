import { daysBetween, fmtDate, fmtDateShort, range } from './time.util.js';
import { money } from './money.util.js';
import { isRented } from './machine.util.js';

/*
 * Textos de los avisos y mails. Salen de notify(...) en demo/js/store.js para que el sistema real
 * diga exactamente lo mismo que la demo que vio Yanina.
 *
 * Cada uno devuelve [asunto, texto, look]. look dice cómo se ve en el mail con diseño (mail-html.util.js):
 * la etiqueta de arriba (tag), su color (tone) y el botón. Si el texto trae el link del botón en un renglón
 * aparte, el botón va ahí; si no, va al final.
 */

const look = (tag, tone, label, path) => ({ tag, tone, ...(path && { button: { label, path } }) });
const lookLink = (tag, tone, label, url) => ({ tag, tone, button: { label, url } });
/*
 * A dónde llevan los botones, que son también los de la campanita (notifications.service.js). Los de un turno van derecho a
 * ese: la página lo busca por ?turno=.
 */
const MIS_RESERVAS = ['Ver mis reservas', '/mis-reservas'];
const MIS_FACTURAS = ['Ver mis facturas', '/mis-reservas?ver=facturas'];
const miReserva = (r) => ['Ver el turno', `/mis-reservas?turno=${r._id}`];
const DEVOLUCIONES = ['Ver devoluciones', '/admin/pagos'];
/** La que ya salió sola: no está entre las que faltan, está en lo que se devolvió. */
const PAGOS = ['Ver en Pagos', '/admin/pagos'];
const enAgenda = (r) => ['Ver en la agenda', `/admin/agenda?dia=${r.date}&turno=${r._id}`];

const hour = (min) => (min % 60 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : min / 60);
/**
 * "Mar 5/1, 8 a 12 h": de qué turno se trata, en el asunto, después de « · ». La campanita muestra solo el asunto; en el
 * título del mail, lo que sigue a « · » se corta (abajo ya está la tarjeta del turno). year: «2026», si hace falta decirlo.
 */
const slot = (r, year = '') =>
  `${fmtDateShort(r.date)}${year && `/${year.slice(2)}`}, ${hour(r.start)} a ${hour(r.end)} h`;
/** Lo mismo, si son varios: "4 turnos desde el mar 5/1, 8 a 12 h". */
const slots = (rs, year) =>
  rs.length > 1 ? `${rs.length} turnos desde el ${slot(rs[0], year).toLowerCase()}` : slot(rs[0], year);

const RECENT = 180; // en días: uno de diciembre contado en enero se entiende sin el año
/** «2026», si ese turno es de otro año y de hace rato: sin eso, «Mar 13/1» parece el de la semana que viene. */
const yearOf = ({ date }, today = date) =>
  date.slice(0, 4) !== today.slice(0, 4) && daysBetween(date, today) > RECENT ? date.slice(0, 4) : '';
const ofYear = (r, today) => (yearOf(r, today) ? ` de ${yearOf(r, today)}` : '');

export const registroRecibido = (u) => [
  'Recibimos tu solicitud',
  `Hola ${u.name}:\n\nRecibimos tu solicitud para alquilar consultorios en Punto Almagro. Desde la administración se van a comunicar con vos para coordinar una entrevista.\n\nCuando tu cuenta esté aprobada, te avisamos por este medio.`,
  look('Solicitud recibida', 'info'),
];

export const nuevaSolicitud = (u) => [
  `Nueva solicitud de acceso: ${u.name}`,
  `${u.name} (${u.profession}) pidió acceso para alquilar consultorios.\n\nTeléfono: ${u.phone}\nMail: ${u.email}\n\nPodés aprobarla o rechazarla desde la sección Profesionales.`,
  look('Solicitud nueva', 'warn', 'Ver la solicitud', '/admin/profesionales'),
];

export const cambioDeEstado = {
  aprobado: (u) => [
    '¡Tu cuenta fue aprobada!',
    `Hola ${u.name}:\n\nTu cuenta ya está habilitada. Desde ahora podés entrar y reservar los consultorios disponibles.`,
    look('Cuenta aprobada', 'ok', 'Agendá tu espacio', '/agenda'),
  ],
  rechazado: (u) => [
    'Tu solicitud no fue aprobada',
    `Hola ${u.name}:\n\nPor el momento tu solicitud no fue aprobada. Ante cualquier duda, comunicate con la administración.`,
    look('Tu solicitud', 'danger'),
  ],
  /** dropped: cuántos turnos sin pagar se le liberaron. */
  suspendido: (u, dropped = 0) => [
    'Tu cuenta fue suspendida',
    `Hola ${u.name}:\n\nTu cuenta fue suspendida y no vas a poder hacer nuevas reservas.${
      dropped > 1
        ? ` Los ${dropped} turnos que te faltaba pagar se liberaron.`
        : dropped
          ? ' El turno que te faltaba pagar se liberó.'
          : ''
    } Comunicate con la administración para más información.`,
    look('Tu cuenta', 'danger'),
  ],
};

export const restablecerClave = (u, link) => [
  'Restablecé tu contraseña',
  `Hola ${u.name}:\n\nPediste restablecer tu contraseña. Para elegir una nueva, entrá acá (vence en 1 hora):\n${link}\n\nSi no fuiste vos, ignorá este mail: tu contraseña no cambia.`,
  lookLink('Tu cuenta', 'info', 'Elegir contraseña nueva', link),
];

export const claveCambiada = (u) => [
  'Cambiaste tu contraseña',
  `Hola ${u.name}:\n\nTu contraseña se cambió correctamente. Si no fuiste vos, ${
    u.role === 'admin'
      ? 'elegí otra enseguida: en Ingresar, tocá «¿Olvidaste tu contraseña?»'
      : 'comunicate enseguida con la administración'
  }.`,
  look('Tu cuenta', 'ok'),
];

/* ---------- Reservas ---------- */

/** "Box 2 · Martes 1 de diciembre · 08:00 a 12:00" (reservationText de la demo). Necesita el box poblado. */
export const reservationText = (r) => `${r.box.name} · ${fmtDate(r.date)} · ${range(r.start, r.end)}`;
/** Lo mismo, con el año si hace falta: «Martes 13 de enero de 2026». */
const withYear = (r, today) =>
  `${r.box.name} · ${fmtDate(r.date)}${ofYear(r, today)} · ${range(r.start, r.end)}`;

/** Si no había pagado nada, la regla ya lo dice: no hace falta repetir que no hay devolución. */
export const reservaCancelada = (t, r, refund, byAdmin) => [
  `Reserva cancelada · ${slot(r)}`,
  `Hola ${t.name}:\n\n${byAdmin ? 'La administración canceló tu reserva:' : 'Cancelaste tu reserva:'}\n${reservationText(r)}\n\n${refund.rule}${
    refund.amount > 0
      ? `\nTe vamos a devolver ${money(refund.amount)}.`
      : r.paid > 0
        ? '\nNo corresponde devolución.'
        : ''
  }`,
  look('Tu reserva', 'danger', ...miReserva(r)),
];

/** Qué tiene que hacer la administradora con lo que se devuelve: nada con lo de Mercado Pago (sale solo), pagar lo de efectivo. */
function refundsText(refunds) {
  const sum = (method) => refunds.filter((x) => x.method === method).reduce((a, x) => a + x.amount, 0);
  const [auto, byHand] = [sum('mp'), sum('manual')];
  return [
    auto > 0 && `El sistema le devuelve ${money(auto)} por Mercado Pago: no tenés que hacer nada.`,
    byHand > 0 &&
      `Le tenés que devolver ${money(byHand)} en mano, porque lo cobraste en efectivo. Cuando lo hagas, marcalo en Pagos.`,
    !auto && !byHand && 'No corresponde devolución.',
  ]
    .filter(Boolean)
    .join('\n');
}
const refundsButton = (refunds, r) =>
  refunds.some((x) => x.method === 'manual') ? DEVOLUCIONES : enAgenda(r);

/** La regla le habla a quien canceló («Cancelás con…»): a la administración se le cuenta. */
const ruleForAdmin = (rule) =>
  rule
    .replace(/^Cancelás\b/, 'Canceló')
    .replace('y pagaste el total', 'y había pagado el total')
    .replace('no habías abonado', 'no había abonado');

export const cancelacionParaAdmin = (t, r, refund, refunds) => [
  `Cancelación: ${t.name} · ${slot(r)}`,
  `${t.name} canceló su reserva:\n${reservationText(r)}\n\n${ruleForAdmin(refund.rule)}${r.paid > 0 ? `\n${refundsText(refunds)}` : ''}`,
  look('Cancelación', 'danger', ...refundsButton(refunds, r)),
];

/** amount: lo que devolvió la administradora; si una parte volvió sola por Mercado Pago, de esa ya le llegó su mail. cash: en mano. */
export const devolucionHecha = (t, r, { amount = r.cancel.refund, cash = false } = {}) => [
  `Te devolvimos ${money(amount)}`,
  `Hola ${t.name}:\n\nYa te devolvimos ${money(amount)}${cash ? ' en efectivo' : ''} por la reserva cancelada:\n${reservationText(r)}${
    cash ? '' : '\n\nPuede tardar unos días en verse reflejado.'
  }`,
  look('Devolución', 'ok', ...miReserva(r)),
];

/* ---------- Pagos (book y payBalance de la demo) ---------- */

/** "Con Radiofrecuencia." (todo el turno) o "Con Depiladora láser de 10:00 a 12:00.", cada una en su renglón. */
const machinesText = (r, each = 'Con') =>
  (r.machines ?? []).map((m) => `\n${each} ${isRented(m) ? rentalText(m) : m.name}.`).join('');

/** Los turnos que se reservaron juntos y los equipos que se les sumaron: son los mismos en todos. */
const listOf = (rs) =>
  `${rs.map((r) => `• ${reservationText(r)}`).join('\n')}${machinesText(rs[0], rs.length > 1 ? 'Todos con' : 'Con')}`;
const pagoText = (rs, each) =>
  `${rs[0].payType === 'total' ? 'Pago total' : 'Seña'} de ${money(each * rs.length)}${rs.length > 1 ? ` (${rs.length} turnos)` : ''}`;
const saldoText = (rs) => {
  const each = rs[0].total - rs[0].paid;
  if (each <= 0) return '';
  return rs.length > 1
    ? `\nSaldo a abonar antes de cada turno: ${money(each)} (${money(each * rs.length)} en total)`
    : `\nSaldo a abonar antes del turno: ${money(each)}`;
};

export const reservaConfirmadaMP = (t, rs, each) => [
  `${rs.length > 1 ? 'Reservas confirmadas · ' : 'Reserva confirmada · '}${slots(rs)}`,
  `Hola ${t.name}:\n\n${rs.length > 1 ? 'Tus reservas quedaron confirmadas:' : 'Tu reserva quedó confirmada:'}\n${listOf(rs)}\n\n${pagoText(rs, each)} por Mercado Pago.${saldoText(rs)}\n\nRecordá dejar el espacio limpio y ordenado al terminar.`,
  look('¡Listo!', 'ok', ...(rs.length > 1 ? MIS_RESERVAS : miReserva(rs[0]))),
];

export const nuevaReservaParaAdmin = (t, rs, each) => [
  `Nueva reserva: ${t.name} · ${slots(rs)}`,
  `${t.name} reservó:\n${listOf(rs)}\n\n${pagoText(rs, each)} por Mercado Pago.${saldoText(rs)}`,
  look('Reserva nueva', 'ok', ...enAgenda(rs[0])),
];

/** left: lo que todavía debe, si el turno pasó a salir más mientras lo pagaba. today: el día en que se manda. */
export const saldoRegistrado = (t, r, amount, { left = 0, today } = {}) => [
  `Pago del saldo registrado · ${slot(r, yearOf(r, today))}`,
  `Hola ${t.name}:\n\nRegistramos el pago del saldo (${money(amount)}) de tu reserva:\n${withYear(r, today)}\n\n${
    left > 0
      ? `Todavía quedan ${money(left)} por pagar: el precio del turno cambió.`
      : 'Ya está todo abonado.'
  }`,
  look('Pago recibido', 'ok', ...miReserva(r)),
];

/** Los saldos de varios turnos que le pagó juntos a la administradora: un solo mail. paid: [{ r, amount }]. */
export const saldosRegistrados = (t, paid, { today } = {}) => {
  const list = paid.map(({ r, amount }) => `• ${withYear(r, today)} · ${money(amount)}`).join('\n');
  const total = paid.reduce((sum, { amount }) => sum + amount, 0);
  return [
    `Pago de los saldos registrado · ${slots(
      paid.map(({ r }) => r),
      yearOf(paid[0].r, today),
    )}`,
    `Hola ${t.name}:\n\nRegistramos el pago en efectivo de estos saldos:\n${list}\n\nTotal: ${money(total)}.\n\nEsos turnos ya están abonados.`,
    look('Pago recibido', 'ok', ...MIS_RESERVAS),
  ];
};

export const saldoPagadoParaAdmin = (t, r, amount, { today } = {}) => [
  `Saldo pagado: ${t.name} · ${slot(r, yearOf(r, today))}`,
  `${t.name} pagó el saldo de ${money(amount)} por Mercado Pago.\n${withYear(r, today)}`,
  look('Pago recibido', 'ok', ...enAgenda(r)),
];

/** Pago acreditado tarde: el turno se liberó y lo tomó otra persona. Hay que devolver la plata. */
export const pagoSinTurno = (t, amount) => [
  'Tu pago llegó cuando el turno ya se había liberado',
  `Hola ${t.name}:\n\nRecibimos tu pago de ${money(amount)} por Mercado Pago, pero llegó después de que venciera el tiempo para pagar y el turno ya lo reservó otra persona.\n\nTe vamos a devolver el total. Disculpá las molestias.`,
  look('Devolución', 'warn', 'Elegir otro turno', '/agenda'),
];

/** Un pago que no correspondía: no está entre las devoluciones que faltan, así que no se la manda a buscarlo ahí. */
const VUELVE_SOLO =
  'El sistema le devuelve ese pago entero por Mercado Pago: no tenés que hacer nada. Si no pudiera, lo vas a ver en Pagos → Devoluciones.';

/** Pagó por Mercado Pago un saldo que ya no debía: la plata vuelve sola. */
export const saldoDeMasParaAdmin = (t, r, amount, why) => [
  `Saldo pagado de más: ${t.name} · ${slot(r)}`,
  `${t.name} pagó ${money(amount)} por Mercado Pago, pero ${why}:\n${reservationText(r)}\n\n${VUELVE_SOLO}`,
  look('Devolución', 'warn', ...PAGOS),
];

/** why: por qué no correspondía («ese turno ya estaba pagado»). rs: los turnos que quería pagar. */
export const pagoSinTurnoParaAdmin = (t, amount, paymentId, why, rs = []) => [
  `Un pago que se devuelve: ${t.name}${rs.length ? ` · ${slots(rs)}` : ''}`,
  `${t.name} pagó ${money(amount)} por Mercado Pago (pago N.º ${paymentId}), pero ${why}${rs.length ? `:\n${listOf(rs)}` : '.'}\n\n${VUELVE_SOLO}`,
  look('Devolución', 'warn', ...PAGOS),
];

/* ---------- Máquinas alquiladas por horas ---------- */

/** "Depiladora láser de 10:00 a 12:00" */
const rentalText = (m) => `${m.name} de ${range(m.start, m.end)}`;

export const maquinaAlquilada = (t, r, m, amount) => [
  `Equipo alquilado · ${slot(m)}`,
  `Hola ${t.name}:\n\nAlquilaste ${rentalText(m)} para tu turno:\n${reservationText(r)}\n\nPagaste ${money(amount)} por Mercado Pago.`,
  look('¡Listo!', 'ok', ...miReserva(r)),
];

export const maquinaAlquiladaParaAdmin = (t, r, m, amount) => [
  `Equipo alquilado: ${t.name} · ${slot(m)}`,
  `${t.name} alquiló ${rentalText(m)} para su turno:\n${reservationText(r)}\n\nPagó ${money(amount)} por Mercado Pago.`,
  look('Equipo alquilado', 'ok', ...enAgenda(r)),
];

/** Pagó una máquina que ya no se podía sumar a su turno: la plata vuelve sola. */
export const maquinaSinLugarParaAdmin = (t, m, amount) => [
  `Se devuelve el pago de un equipo: ${t.name} · ${slot(m)}`,
  `${t.name} pagó ${money(amount)} por Mercado Pago para alquilar ${rentalText(m)} el ${fmtDate(m.date)}, pero ya no se podía sumar a su turno.\n\n${VUELVE_SOLO}`,
  look('Devolución', 'warn', ...PAGOS),
];

export const maquinaQuitada = (t, r, m, byAdmin) => [
  `Equipo quitado del turno · ${slot(r)}`,
  `Hola ${t.name}:\n\n${byAdmin ? 'La administración quitó' : 'Quitaste'} ${rentalText(m)} de tu turno:\n${reservationText(r)}\n\nEl turno sigue en pie. Te vamos a devolver ${money(m.amount)}.`,
  look('Tu reserva', 'warn', ...miReserva(r)),
];

export const maquinaQuitadaParaAdmin = (t, r, m, refunds) => [
  `Quitó un equipo: ${t.name} · ${slot(r)}`,
  `${t.name} quitó ${rentalText(m)} de su turno:\n${reservationText(r)}\n\nEl turno sigue en pie.\n${refundsText(refunds)}`,
  look('Equipo liberado', 'warn', ...refundsButton(refunds, r)),
];

/* ---------- Lista de espera, reservas de la admin y recordatorios ---------- */

export const seLiberoHorario = (u, box, date, { start, end }) => [
  `¡Se liberó un horario que esperabas! · ${slot({ date, start, end })}`,
  `Hola ${u.name}:\n\nSe liberó este horario:\n${reservationText({ box, date, start, end })}\n\nEntrá a reservarlo antes de que lo tome otra persona.`,
  look('Lista de espera', 'ok', 'Reservarlo', `/agenda/${box._id}?dia=${date}&turno=${start}-${end}`),
];

/** Cuántos se listan: los de una semana. Con muchos más, el mail no se puede leer y Gmail lo corta antes del botón. */
const MAX_LISTED = 21;

/** Varios a la vez (slots: [{ box, date, start, end }], en orden). */
export const seLiberaronHorarios = (u, slots) => {
  const [first] = slots;
  const list = slots.slice(0, MAX_LISTED).map((s) => `• ${reservationText(s)}`);
  if (slots.length > MAX_LISTED) list.push(`Y ${slots.length - MAX_LISTED} más.`);
  // El botón abre la agenda en el primero: si son de varios días, la semana; si son de dos boxes, antes elige cuál.
  const box = slots.every((s) => String(s.box._id) === String(first.box._id)) ? `/${first.box._id}` : '';
  const view = slots.every((s) => s.date === first.date) ? '' : '&vista=semana';
  return [
    `¡Se liberaron ${slots.length} horarios que esperabas! · desde el ${slot(first).toLowerCase()}`,
    `Hola ${u.name}:\n\nSe liberaron estos horarios:\n${list.join('\n')}\n\nEntrá a reservar el que te sirva antes de que lo tome otra persona.`,
    look('Lista de espera', 'ok', 'Ver los horarios', `/agenda${box}?dia=${first.date}${view}`),
  ];
};

const METHOD = { mp: 'Mercado Pago', efectivo: 'efectivo' };

export const teReservaronUnTurno = (t, r) => [
  `Te reservaron un turno · ${slot(r)}`,
  `Hola ${t.name}:\n\nDesde Punto Almagro te reservaron este turno:\n${reservationText(r)}\n\n${
    r.paid ? `Abonado: ${money(r.paid)} en ${METHOD[r.method]}.` : 'Todavía no está abonado.'
  }${r.total - r.paid > 0 ? `\nSaldo: ${money(r.total - r.paid)}.` : ''}\n\nLo vas a ver en "Mis reservas".`,
  look('Turno nuevo', 'ok', ...miReserva(r)),
];

/**
 * Uno que ya pasó (o está en curso) y que la administradora anotó después: no es una reserva por venir. online: si el saldo
 * se puede pagar por Mercado Pago (sin la cuenta conectada, no). today: el día en que se manda.
 */
export const turnoAnotado = (t, r, { online = true, today } = {}) => [
  `Anotamos un turno tuyo · ${slot(r, yearOf(r, today))}`,
  `Hola ${t.name}:\n\nDesde Punto Almagro anotamos este turno tuyo${ofYear(r, today)}:\n${reservationText(r)}\n\n${
    r.paid ? `Abonado: ${money(r.paid)} en ${METHOD[r.method]}.` : 'Todavía no está abonado.'
  }${
    r.total - r.paid > 0
      ? `\nSaldo: ${money(r.total - r.paid)}.\n\nEl saldo ${online ? 'lo podés pagar por Mercado Pago desde «Mis reservas»' : 'arreglalo con la administración'}.`
      : ''
  }\n\n¿No es tuyo? Avisale a la administración.`,
  look('Turno anotado', 'info', ...miReserva(r)),
];

/** La administradora se lo había anotado por error (turnoAnotado) y lo sacó. En Mis reservas ya no está. */
export const turnoSacado = (t, r, { today } = {}) => [
  `Sacamos un turno que te habíamos anotado · ${slot(r, yearOf(r, today))}`,
  `Hola ${t.name}:\n\nTe habíamos anotado este turno${ofYear(r, today)} por error y ya lo sacamos:\n${reservationText(r)}\n\nNo tenés que hacer nada: no figura más en tus reservas y no lo tenés que pagar.`,
  look('Corrección', 'info', ...MIS_RESERVAS),
];

/** answerLink: si la pasaron de box y no respondió, dónde puede hacerlo. */
export const recordatorioManana = (t, r, answerLink) => [
  `Recordatorio: mañana tenés turno · ${slot(r)}`,
  `Hola ${t.name}:\n\nTe recordamos tu turno de mañana:\n${reservationText(r)}${machinesText(r)}${
    r.total - r.paid > 0 ? `\nTenés un saldo pendiente de ${money(r.total - r.paid)}.` : ''
  }${
    answerLink
      ? `\n\nTe habíamos cambiado de consultorio y todavía no nos dijiste si te sirve. Podés responder acá:\n${answerLink}`
      : ''
  }\n\n¡Te esperamos!`,
  answerLink
    ? lookLink('Es mañana', 'info', 'Responder', answerLink)
    : look('Es mañana', 'info', ...miReserva(r)),
];

export const mpCuentaCaida = () => [
  'Volvé a conectar tu Mercado Pago',
  'Hola:\n\nMercado Pago dejó de aceptar la conexión con el consultorio (por ejemplo, porque se quitó el permiso a la aplicación). Mientras tanto, las reservas no se pueden pagar por Mercado Pago.\n\nEntrá a Ajustes → Mercado Pago y tocá "Conectar mi Mercado Pago".',
  look('Hace falta tu ayuda', 'danger', 'Ir a Ajustes', '/admin/ajustes'),
];

/* ---------- Cambios de día ---------- */

const slotText = (s) => `${s.box?.name ?? 'Consultorio'} · ${fmtDate(s.date)} · ${range(s.start, s.end)}`;

// Al pasarlo de box: si cambió el precio, cuánto sale ahora y lo que falta o se le devuelve. online: como en turnoAnotado.
const newPriceText = (before, after, online) => {
  if (before.total === after.total)
    return String(before.box?._id) === String(after.box?._id) ? '' : 'El precio del turno no cambia.';
  const owed = after.total - after.paid;
  return `El precio del turno pasó de ${money(before.total)} a ${money(after.total)}${
    before.refund > 0
      ? `: te devolvemos ${money(before.refund)}, lo que habías pagado de más`
      : before.undone > 0 && owed <= 0
        ? `, así que ya no hace falta devolverte los ${money(before.undone)} de diferencia`
        : owed > 0
          ? `: quedan ${money(owed)} por pagar${online ? ', desde «Mis reservas»' : '. Arreglalos con la administración'}`
          : ''
  }.`;
};

/** Un párrafo con lo que pagó y el precio de ahora. Si no pagó nada no se le dice que sigue valiendo, y puede quedar vacío. */
const moneyText = (before, after, online) => {
  const kept = after.paid > 0 || before.refund > 0 ? 'Lo que pagaste sigue valiendo.' : '';
  const text = [kept, newPriceText(before, after, online)].filter(Boolean).join(' ');
  return text && `\n\n${text}`;
};

/** Si se lo adelantó la administración sin que lo pidiera (after.noticeFrom), no pierde la anticipación que tenía. */
export const reservaCambiadaDeDia = (t, before, after, byAdmin, { online = true } = {}) => [
  `${before.date === after.date ? 'Cambió tu turno' : 'Tu turno cambió de día'} · ${fmtDateShort(after.date)}`,
  `Hola ${t.name}:

${byAdmin ? 'La administración cambió tu turno:' : 'Cambiaste tu turno:'}
Antes: ${slotText(before)}
Ahora: ${slotText(after)}${moneyText(before, after, online)}${
    after.noticeFrom?.date
      ? '\n\nSi no te sirve, la anticipación para cancelarlo o cambiarlo de día se cuenta como si no te lo hubiéramos cambiado.'
      : ''
  }`,
  look('Cambio de turno', 'info', ...miReserva(after)),
];

/** answering: lo cambió porque no le servía el box al que la pasaron. */
export const reservaCambiadaParaAdmin = (t, before, after, answering) => [
  `Cambio de día: ${t.name} · ${slot(after)}`,
  `${answering ? `A ${t.name} no le servía el cambio de consultorio y eligió otro turno.` : `${t.name} cambió su turno.`}
Antes: ${slotText(before)}
Ahora: ${slotText(after)}`,
  look('Cambio de turno', 'info', ...enAgenda(after)),
];

/* ---------- Cambios de box por un imprevisto: la profesional dice si le sirve ---------- */

export const cambioDeBoxParaConfirmar = (t, before, after, link, { online = true } = {}) => [
  `Te cambiamos de consultorio, ¿te sirve? · ${slot(after)}`,
  `Hola ${t.name}:

Tuvimos un imprevisto y te cambiamos el turno:
Antes: ${slotText(before)}
Ahora: ${slotText(after)}${moneyText(before, after, online)}

Decinos si te sirve. Desde acá podés confirmar el cambio${t.status === 'suspendido' ? '' : ', elegir otro día'} o cancelar${after.paid > 0 ? ' (si cancelás, te devolvemos todo lo que pagaste)' : ''}:
${link}

Si no respondés, el turno queda como te lo dejamos.`,
  lookLink('Necesitamos tu respuesta', 'warn', 'Responder', link),
];

export const cambioDeBoxConfirmado = (t, r) => [
  `${t.name} confirmó el cambio de consultorio · ${slot(r)}`,
  `A ${t.name} le sirve el cambio. El turno queda así:
${reservationText(r)}`,
  look('Cambio confirmado', 'ok', ...enAgenda(r)),
];

/* ---------- Devoluciones ---------- */

export const devolucionMpHecha = (t, amount, text) => [
  `Te devolvimos ${money(amount)}`,
  `Hola ${t.name}:

Te devolvimos ${money(amount)} por Mercado Pago${text ? ` (${text})` : ''}. Puede tardar unos días en verse en tu cuenta o tu tarjeta.`,
  look('Devolución', 'ok', ...MIS_RESERVAS),
];

/** La que marcó como hecha la administradora: en mano (cash) o desde su Mercado Pago. */
export const devolucionAMano = (t, amount, cash) => [
  `Te devolvimos ${money(amount)}`,
  `Hola ${t.name}:

Te devolvimos ${money(amount)}${cash ? ' en efectivo' : '. Puede tardar unos días en verse en tu cuenta o tu tarjeta'}.`,
  look('Devolución', 'ok', ...MIS_RESERVAS),
];

export const devolucionTrabadaParaAdmin = (list) => [
  'Hay devoluciones de Mercado Pago que no se pudieron hacer',
  `Mercado Pago no pudo hacer ${list.length === 1 ? 'una devolución' : `${list.length} devoluciones`}:
${list.map((r) => `• ${money(r.amount)} a ${r.tenant?.name ?? 'una profesional'}: ${r.lastError ?? 'sin respuesta'}`).join('\n')}

Suele ser porque la cuenta no tiene saldo disponible. El sistema lo vuelve a intentar solo; también podés entrar a Pagos → Devoluciones y tocar "Intentar ahora" o, si la hiciste vos, "Ya la devolví yo".`,
  look('Hace falta tu ayuda', 'danger', ...DEVOLUCIONES),
];

export const pagoSobrante = (t, amount, why) => [
  `Te devolvemos ${money(amount)}`,
  `Hola ${t.name}:

Recibimos un pago de ${money(amount)} por Mercado Pago que no correspondía (${why}). Te lo devolvemos entero; puede tardar unos días en verse.`,
  look('Devolución', 'info', ...MIS_RESERVAS),
];

/* ---------- Cuenta: confirmar el mail ---------- */

/** again: ya había pedido acceso con ese mail y no lo confirmó. Valen los datos de la primera vez. */
export const confirmarMail = (u, link, { again = false } = {}) => [
  'Confirmá tu mail',
  `Hola ${u.name}:

${again ? 'Ya habías pedido acceso al consultorio con este mail. Para terminar' : 'Para terminar de pedir acceso al consultorio'}, confirmá tu mail acá (vence en 24 horas):
${link}
${
  again
    ? '\nValen los datos y la contraseña que pusiste la primera vez. Si no te la acordás, después de confirmar entrá a Ingresar y tocá «¿Olvidaste tu contraseña?».\n'
    : ''
}
Si no fuiste vos, ignorá este mensaje.`,
  lookLink('Falta un paso', 'warn', 'Confirmar mi mail', link),
];

/* ---------- Facturas ---------- */

/** ARCA da el vencimiento como "2027-01-10": "10/01/2027". */
const dueDate = (iso) => iso.split('-').reverse().join('/');

/** attached: el PDF va en el mail. Si no se pudo armar, no se nombra: lo baja desde «Ver mis facturas». */
export const notaDeCreditoEmitida = (t, n) => [
  `Se anuló la factura del alquiler ${n.periodLabel.startsWith('del ') ? '' : 'de '}${n.periodLabel}`,
  `Hola ${t.name}:

${n.cancelled ? 'Se canceló un turno que ya estaba facturado, así que se' : 'Hubo que corregir tu factura: se'} anuló la factura C N.º ${String(n.pointOfSale).padStart(5, '0')}-${String(n.invoiceNumber).padStart(8, '0')} con la nota de crédito C N.º ${String(n.pointOfSale).padStart(5, '0')}-${String(n.number).padStart(8, '0')} por ${money(n.amount)}.
CAE: ${n.cae} (vence el ${dueDate(n.caeDue)}).

${n.cancelled ? 'Si en esa factura había otros turnos, te va a llegar una factura nueva por esos.' : 'Si hay que volver a facturar esos turnos, te va a llegar una factura nueva.'}${n.attached ? '\n\nLa nota de crédito va adjunta en PDF.' : ''}`,
  look('Factura anulada', 'warn', ...MIS_FACTURAS),
];

export const facturaEmitida = (t, inv) => [
  `Factura del alquiler ${inv.periodLabel.startsWith('del ') ? '' : 'de '}${inv.periodLabel}`,
  `Hola ${t.name}:

Se emitió la factura C N.º ${String(inv.pointOfSale).padStart(5, '0')}-${String(inv.number).padStart(8, '0')} por ${money(inv.amount)}, del alquiler de consultorios ${inv.periodLabel.startsWith('del ') ? '' : 'de '}${inv.periodLabel}.
CAE: ${inv.cae} (vence el ${dueDate(inv.caeDue)}).${inv.attached ? '\n\nLa factura va adjunta en PDF, para guardarla o mandársela a tu contador.' : ''}`,
  look('Factura', 'info', ...MIS_FACTURAS),
];

/* ---------- Copia de seguridad ---------- */

export const copiaFallo = (detail) => [
  'La copia de seguridad no se pudo hacer',
  `La copia de seguridad diaria no se pudo hacer: ${detail}

El sistema la vuelve a intentar mañana. Si se repite, revisá el almacenamiento (R2) y la llave de las copias.`,
  look('Aviso del sistema', 'danger'),
];
