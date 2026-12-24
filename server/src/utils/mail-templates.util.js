import { fmtDate, fmtDateShort, range } from './time.util.js';
import { money } from './money.util.js';
import { currentSite } from './site-context.util.js';

/*
 * Textos de los avisos y mails. Salen de notify(...) en demo/js/store.js para que el sistema real
 * diga exactamente lo mismo que la demo que vio Yanina. Donde hace falta, nombran al consultorio en curso.
 *
 * Cada uno devuelve [asunto, texto, look]. look dice cómo se ve en el mail con diseño (mail-html.util.js):
 * la etiqueta de arriba (tag), su color (tone) y el botón. Si el texto trae el link del botón en un renglón
 * aparte, el botón va ahí; si no, va al final.
 */

const look = (tag, tone, label, path) => ({ tag, tone, ...(path && { button: { label, path } }) });
const lookLink = (tag, tone, label, url) => ({ tag, tone, button: { label, url } });
const MIS_RESERVAS = ['Ver mis reservas', '/mis-reservas'];
const DEVOLUCIONES = ['Ver devoluciones', '/admin/pagos'];
const enAgenda = (r) => ['Ver en la agenda', `/admin/agenda?dia=${r.date}`];

const place = () => currentSite()?.name ?? 'el consultorio';

export const registroRecibido = (u) => [
  'Recibimos tu solicitud',
  `Hola ${u.name}:\n\nRecibimos tu solicitud para alquilar boxes en ${place()}. Desde la administración se van a comunicar con vos para coordinar una entrevista.\n\nCuando tu cuenta esté aprobada, te avisamos por este medio.`,
  look('Solicitud recibida', 'info'),
];

export const nuevaSolicitud = (u) => [
  `Nueva solicitud de acceso: ${u.name}`,
  `${u.name} (${u.profession}) pidió acceso para alquilar boxes.\n\nTeléfono: ${u.phone}\nMail: ${u.email}\n\nPodés aprobarla o rechazarla desde la sección Profesionales.`,
  look('Solicitud nueva', 'warn', 'Ver la solicitud', '/admin/profesionales'),
];

export const cambioDeEstado = {
  aprobado: (u) => [
    '¡Tu cuenta fue aprobada!',
    `Hola ${u.name}:\n\nTu cuenta ya está habilitada. Desde ahora podés entrar y reservar los boxes disponibles.`,
    look('Cuenta aprobada', 'ok', 'Reservar un box', '/agenda'),
  ],
  rechazado: (u) => [
    'Tu solicitud no fue aprobada',
    `Hola ${u.name}:\n\nPor el momento tu solicitud no fue aprobada. Ante cualquier duda, comunicate con la administración.`,
    look('Tu solicitud', 'danger'),
  ],
  suspendido: (u) => [
    'Tu cuenta fue suspendida',
    `Hola ${u.name}:\n\nTu cuenta fue suspendida y no vas a poder hacer nuevas reservas. Comunicate con la administración para más información.`,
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
  `Hola ${u.name}:\n\nTu contraseña se cambió correctamente. Si no fuiste vos, comunicate enseguida con la administración.`,
  look('Tu cuenta', 'ok'),
];

/* ---------- Reservas ---------- */

/** "Box 2 · Martes 1 de diciembre · 08:00 a 12:00" (reservationText de la demo). Necesita el box poblado. */
export const reservationText = (r) => `${r.box.name} · ${fmtDate(r.date)} · ${range(r.start, r.end)}`;

export const reservaCancelada = (t, r, refund, byAdmin) => [
  `Reserva cancelada · ${fmtDateShort(r.date)}`,
  `Hola ${t.name}:\n\n${byAdmin ? 'La administración canceló tu reserva:' : 'Cancelaste tu reserva:'}\n${reservationText(r)}\n\n${refund.rule}\n${
    refund.amount > 0 ? `Te vamos a devolver ${money(refund.amount)}.` : 'No corresponde devolución.'
  }`,
  look('Tu reserva', 'danger', ...MIS_RESERVAS),
];

export const cancelacionParaAdmin = (t, r, refund) => [
  `Cancelación: ${t.name}`,
  `${t.name} canceló su reserva:\n${reservationText(r)}\n\n${refund.rule}\nDevolución a realizar: ${money(refund.amount)}.`,
  look('Cancelación', 'danger', ...(refund.amount > 0 ? DEVOLUCIONES : enAgenda(r))),
];

export const devolucionHecha = (t, r) => [
  `Te devolvimos ${money(r.cancel.refund)}`,
  `Hola ${t.name}:\n\nYa te devolvimos ${money(r.cancel.refund)} por la reserva cancelada:\n${reservationText(r)}\n\nPuede tardar unos días en verse reflejado.`,
  look('Devolución', 'ok', ...MIS_RESERVAS),
];

/* ---------- Pagos (book y payBalance de la demo) ---------- */

const listOf = (rs) => rs.map((r) => `• ${reservationText(r)}`).join('\n');
const titleWhen = (rs) => (rs.length > 1 ? `${rs.length} turnos` : fmtDateShort(rs[0].date));
const pagoText = (rs, each) =>
  `${rs[0].payType === 'total' ? 'Pago total' : 'Seña'} de ${money(each * rs.length)}${rs.length > 1 ? ` (${rs.length} turnos)` : ''}`;
const saldoText = (r) =>
  r.total - r.paid > 0 ? `\nSaldo a abonar antes de cada turno: ${money(r.total - r.paid)}` : '';

export const reservaConfirmadaMP = (t, rs, each) => [
  `${rs.length > 1 ? 'Reservas confirmadas · ' : 'Reserva confirmada · '}${titleWhen(rs)}`,
  `Hola ${t.name}:\n\n${rs.length > 1 ? 'Tus reservas quedaron confirmadas:' : 'Tu reserva quedó confirmada:'}\n${listOf(rs)}\n\n${pagoText(rs, each)} por Mercado Pago.${saldoText(rs[0])}\n\nRecordá dejar el box limpio y ordenado al terminar.`,
  look('¡Listo!', 'ok', ...MIS_RESERVAS),
];

export const nuevaReservaParaAdmin = (t, rs, each) => [
  `Nueva reserva: ${t.name}`,
  `${t.name} reservó:\n${listOf(rs)}\n\n${pagoText(rs, each)} por Mercado Pago.${saldoText(rs[0])}`,
  look('Reserva nueva', 'ok', ...enAgenda(rs[0])),
];

export const saldoRegistrado = (t, r, amount) => [
  'Pago del saldo registrado',
  `Hola ${t.name}:\n\nRegistramos el pago del saldo (${money(amount)}) de tu reserva:\n${reservationText(r)}\n\nYa está todo abonado.`,
  look('Pago recibido', 'ok', ...MIS_RESERVAS),
];

export const saldoPagadoParaAdmin = (t, r, amount) => [
  `Saldo pagado: ${t.name}`,
  `${t.name} pagó el saldo de ${money(amount)} por Mercado Pago.\n${reservationText(r)}`,
  look('Pago recibido', 'ok', ...enAgenda(r)),
];

/** Pago acreditado tarde: el turno se liberó y lo tomó otra persona. Hay que devolver la plata. */
export const pagoSinTurno = (t, amount) => [
  'Tu pago llegó cuando el turno ya se había liberado',
  `Hola ${t.name}:\n\nRecibimos tu pago de ${money(amount)} por Mercado Pago, pero llegó después de que venciera el tiempo para pagar y el turno ya lo reservó otra persona.\n\nTe vamos a devolver el total. Disculpá las molestias.`,
  look('Devolución', 'warn', 'Elegir otro turno', '/agenda'),
];

/** Pagó por Mercado Pago un saldo que ya no debía: la plata vuelve sola. */
export const saldoDeMasParaAdmin = (t, r, amount, why) => [
  `Saldo pagado de más: ${t.name}`,
  `${t.name} pagó ${money(amount)} por Mercado Pago, pero ${why}:\n${reservationText(r)}\n\nEl sistema le devuelve ese pago entero por Mercado Pago (lo ves en Pagos → Devoluciones).`,
  look('Devolución', 'warn', ...DEVOLUCIONES),
];

export const pagoSinTurnoParaAdmin = (t, amount, paymentId) => [
  `Devolver pago sin turno: ${t.name}`,
  `${t.name} pagó ${money(amount)} por Mercado Pago (pago N.º ${paymentId}), pero el turno ya lo había tomado otra persona.\n\nEl sistema le devuelve el total por Mercado Pago (lo ves en Pagos → Devoluciones).`,
  look('Devolución', 'warn', ...DEVOLUCIONES),
];

/* ---------- Lista de espera, reservas de la admin y recordatorios ---------- */

export const seLiberoHorario = (u, box, date, slot) => [
  '¡Se liberó un horario que esperabas!',
  `Hola ${u.name}:\n\nSe liberó este horario:\n${box.name} · ${fmtDate(date)} · ${range(slot.start, slot.end)}\n\nEntrá a reservarlo antes de que lo tome otra persona.`,
  look('Lista de espera', 'ok', 'Reservar ahora', '/agenda'),
];

const METHOD = { mp: 'Mercado Pago', efectivo: 'efectivo' };

export const teReservaronUnTurno = (t, r) => [
  `Te reservaron un turno · ${fmtDateShort(r.date)}`,
  `Hola ${t.name}:\n\nDesde ${place()} te reservaron este turno:\n${reservationText(r)}\n\n${
    r.paid ? `Abonado: ${money(r.paid)} en ${METHOD[r.method]}.` : 'Todavía no está abonado.'
  }${r.total - r.paid > 0 ? `\nSaldo: ${money(r.total - r.paid)}.` : ''}\n\nLo vas a ver en "Mis reservas".`,
  look('Turno nuevo', 'ok', ...MIS_RESERVAS),
];

/** answerLink: si la pasaron de box y no respondió, dónde puede hacerlo. */
export const recordatorioManana = (t, r, answerLink) => [
  'Recordatorio: mañana tenés turno',
  `Hola ${t.name}:\n\nTe recordamos tu turno de mañana:\n${reservationText(r)}${
    r.total - r.paid > 0 ? `\nTenés un saldo pendiente de ${money(r.total - r.paid)}.` : ''
  }${
    answerLink
      ? `\n\nTe habíamos cambiado de box y todavía no nos dijiste si te sirve. Podés responder acá:\n${answerLink}`
      : ''
  }\n\n¡Te esperamos!`,
  answerLink
    ? lookLink('Es mañana', 'info', 'Ver mis opciones', answerLink)
    : look('Es mañana', 'info', 'Ver mi turno', '/mis-reservas'),
];

export const mpCuentaCaida = () => [
  'Volvé a conectar tu Mercado Pago',
  'Hola:\n\nMercado Pago dejó de aceptar la conexión con el consultorio (por ejemplo, porque se quitó el permiso a la aplicación). Mientras tanto, las reservas no se pueden pagar por Mercado Pago.\n\nEntrá a Ajustes → Mercado Pago y tocá "Conectar mi Mercado Pago".',
  look('Hace falta tu ayuda', 'danger', 'Ir a Ajustes', '/admin/ajustes'),
];

/* ---------- Cambios de día ---------- */

const slotText = (s) => `${s.box?.name ?? 'Box'} · ${fmtDate(s.date)} · ${range(s.start, s.end)}`;

// Al pasarlo de box: si cambió el precio, cuánto sale ahora y lo que falta o se le devuelve.
const newPriceText = (before, after) => {
  if (before.total === after.total)
    return String(before.box?._id) === String(after.box?._id) ? '' : ' El precio del turno no cambia.';
  const owed = after.total - after.paid;
  return ` El precio del turno pasó de ${money(before.total)} a ${money(after.total)}${
    before.refund > 0
      ? `: te devolvemos ${money(before.refund)}, lo que habías pagado de más`
      : before.undone > 0 && owed <= 0
        ? `, así que ya no hace falta devolverte los ${money(before.undone)} de diferencia`
        : owed > 0
          ? `: quedan ${money(owed)} por pagar, desde "Mis reservas"`
          : ''
  }.`;
};

export const reservaCambiadaDeDia = (t, before, after, byAdmin) => [
  `Tu turno cambió de día · ${fmtDateShort(after.date)}`,
  `Hola ${t.name}:

${byAdmin ? 'La administración cambió tu turno:' : 'Cambiaste tu turno:'}
Antes: ${slotText(before)}
Ahora: ${slotText(after)}

Lo que pagaste sigue valiendo.${newPriceText(before, after)}`,
  look('Cambio de turno', 'info', ...MIS_RESERVAS),
];

/** answering: lo cambió porque no le servía el box al que la pasaron. */
export const reservaCambiadaParaAdmin = (t, before, after, answering) => [
  `Cambio de día: ${t.name}`,
  `${answering ? `A ${t.name} no le servía el cambio de box y eligió otro turno.` : `${t.name} cambió su turno.`}
Antes: ${slotText(before)}
Ahora: ${slotText(after)}`,
  look('Cambio de turno', 'info', ...enAgenda(after)),
];

/* ---------- Cambios de box por un imprevisto: la profesional dice si le sirve ---------- */

export const cambioDeBoxParaConfirmar = (t, before, after, link) => [
  `Te cambiamos de box, ¿te sirve? · ${fmtDateShort(after.date)}`,
  `Hola ${t.name}:

Tuvimos un imprevisto y te cambiamos el turno:
Antes: ${slotText(before)}
Ahora: ${slotText(after)}

Lo que pagaste sigue valiendo.${newPriceText(before, after)}

Decinos si te sirve. Desde acá podés confirmar el cambio, elegir otro día o cancelar (si cancelás, te devolvemos todo lo que pagaste):
${link}

Si no respondés, el turno queda como te lo dejamos.`,
  lookLink('Necesitamos tu respuesta', 'warn', 'Ver mis opciones', link),
];

export const cambioDeBoxConfirmado = (t, r) => [
  `${t.name} confirmó el cambio de box`,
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

export const confirmarMail = (u, link) => [
  'Confirmá tu mail',
  `Hola ${u.name}:

Para terminar de pedir acceso a ${place()}, confirmá tu mail con este link (vence en 24 horas):
${link}

Si no fuiste vos, ignorá este mensaje.`,
  lookLink('Falta un paso', 'warn', 'Confirmar mi mail', link),
];

/* ---------- Facturas ---------- */

export const notaDeCreditoEmitida = (t, n) => [
  `Se anuló la factura del alquiler ${n.periodLabel.startsWith('del ') ? '' : 'de '}${n.periodLabel}`,
  `Hola ${t.name}:

${n.cancelled ? 'Se canceló un turno que ya estaba facturado, así que se' : 'Hubo que corregir tu factura: se'} anuló la factura C N.º ${String(n.pointOfSale).padStart(5, '0')}-${String(n.invoiceNumber).padStart(8, '0')} con la nota de crédito C N.º ${String(n.pointOfSale).padStart(5, '0')}-${String(n.number).padStart(8, '0')} por ${money(n.amount)}.
CAE: ${n.cae} (vence el ${n.caeDue}).

${n.cancelled ? 'Si en esa factura había otros turnos, te va a llegar una factura nueva por esos.' : 'Te va a llegar una factura nueva por esos turnos.'}`,
  look('Factura anulada', 'warn'),
];

export const facturaEmitida = (t, inv) => [
  `Factura del alquiler ${inv.periodLabel.startsWith('del ') ? '' : 'de '}${inv.periodLabel}`,
  `Hola ${t.name}:

Se emitió la factura C N.º ${String(inv.pointOfSale).padStart(5, '0')}-${String(inv.number).padStart(8, '0')} por ${money(inv.amount)}, del alquiler de boxes ${inv.periodLabel.startsWith('del ') ? '' : 'de '}${inv.periodLabel}.
CAE: ${inv.cae} (vence el ${inv.caeDue}).`,
  look('Factura', 'info'),
];

/* ---------- Copia de seguridad ---------- */

export const copiaFallo = (detail) => [
  'La copia de seguridad no se pudo hacer',
  `La copia de seguridad diaria no se pudo hacer: ${detail}

El sistema la vuelve a intentar mañana. Si se repite, revisá el almacenamiento (R2) y la llave de las copias.`,
  look('Aviso del sistema', 'danger'),
];

/* ---------- La prueba gratis ---------- */

const MI_PLAN = ['Ver mi plan', '/admin/ajustes#plan'];

export const bienvenida = (u, site, url) => [
  'Tu página ya está lista',
  `Hola ${u.name}:\n\n${site.name} ya tiene su página. Esta es la dirección, para vos y para tus profesionales:\n${url}\n\nEntrás con este mail y la contraseña que elegiste. Para cobrar las reservas te falta un paso: conectar tu Mercado Pago, en Ajustes.\n\nLa prueba es gratis hasta el ${fmtDate(site.plan.until)} y no hace falta tarjeta.\n\nSi no creaste esta página, respondé este mail y la damos de baja.`,
  lookLink('Prueba gratis', 'ok', 'Entrar a mi página', url),
];

/** key: 'por_terminar' o 'terminado'. */
export const avisoDelPlan = (key, { until, paid }) => {
  const que = paid ? 'plan' : 'prueba gratis';
  return key === 'terminado'
    ? [
        `Se terminó tu ${que}`,
        `Tu ${que} terminó el ${fmtDate(until)}, así que tu página dejó de tomar reservas nuevas. No se borró nada: las reservas hechas siguen en pie y tus datos te esperan.\n\nPara seguir, elegí un plan desde Ajustes.`,
        look('Tu plan', 'warn', ...MI_PLAN),
      ]
    : [
        `Tu ${que} termina el ${fmtDateShort(until)}`,
        `Tu ${que} termina el ${fmtDate(until)}. Después tu página deja de tomar reservas nuevas, y no se borra nada.\n\nPara seguir sin cortes, elegí un plan desde Ajustes.`,
        look('Tu plan', 'info', ...MI_PLAN),
      ];
};

/** A Entreturno. */
export const pruebaNueva = ({ business, name, email, phone, url, until }) => [
  `Consultorio nuevo en prueba: ${business}`,
  `${name} creó la página de ${business}.\n\nTeléfono: ${phone}\nMail: ${email}\nPrueba hasta: ${fmtDate(until)}\n\n${url}`,
  lookLink('Prueba nueva', 'ok', 'Ver la página', url),
];
export const pruebaTerminada = ({ name, url, paid }) => [
  `Se terminó ${paid ? 'el plan' : 'la prueba'} de ${name}`,
  `La página de ${name} dejó de tomar reservas nuevas.\n\n${url}`,
  lookLink('Plan', 'warn', 'Ver la página', url),
];
