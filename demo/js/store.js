/*
 * Datos y reglas de negocio.
 * En la demo todo se guarda en el navegador (localStorage).
 * En la versión real, cada función de este archivo pasa a ser una llamada al servidor.
 */
(function (App) {
  const U = App.util;
  const KEY = 'turnero-onzari-demo-v2';
  let state = null;

  // ---------- Configuración inicial ----------
  function defaultSettings() {
    return {
      pricePerHour: 10000,
      slotHours: 4,
      openMin: 8 * 60,
      closeMin: 20 * 60,
      openDays: [1, 2, 3, 4, 5, 6], // lunes a sábado
      depositPct: 50,
      cancelDays: 7,
      lateRefundPct: 50, // devolución si pagó el total y cancela tarde
      alias: 'CONSULTORIO.ONZARI',
      cbu: '0000003100099887766554',
      holder: 'Yanina Onzari',
      terms: [
        'El box se entrega limpio y ordenado, y debe quedar en las mismas condiciones al terminar el turno (camilla, superficies, residuos y elementos utilizados).',
        'El turno empieza y termina en el horario reservado. Al terminar, el box tiene que quedar libre para el siguiente profesional.',
        'Cada profesional es responsable de sus pacientes, de sus insumos y de la atención que brinda.',
        'Cualquier daño o faltante en el equipamiento debe informarse enseguida a la administración.',
        'Los pagos por transferencia quedan sujetos a la verificación del comprobante.',
      ].join('\n'),
    };
  }

  // Comprobante de ejemplo (imagen SVG) para mostrar la verificación de transferencias.
  function sampleReceipt(amount, op) {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="460" viewBox="0 0 360 460">' +
      '<rect width="360" height="460" rx="18" fill="#ffffff" stroke="#d9d4ce"/>' +
      '<rect width="360" height="70" rx="18" fill="#1b6a5f"/><rect y="50" width="360" height="20" fill="#1b6a5f"/>' +
      '<text x="24" y="44" font-family="sans-serif" font-size="20" fill="#fff" font-weight="700">Comprobante de transferencia</text>' +
      '<text x="24" y="110" font-family="sans-serif" font-size="13" fill="#777">Monto</text>' +
      '<text x="24" y="142" font-family="sans-serif" font-size="30" fill="#222" font-weight="700">' + U.money(amount) + '</text>' +
      '<text x="24" y="190" font-family="sans-serif" font-size="13" fill="#777">Destinatario</text>' +
      '<text x="24" y="212" font-family="sans-serif" font-size="16" fill="#222">Yanina Onzari</text>' +
      '<text x="24" y="250" font-family="sans-serif" font-size="13" fill="#777">Alias</text>' +
      '<text x="24" y="272" font-family="sans-serif" font-size="16" fill="#222">CONSULTORIO.ONZARI</text>' +
      '<text x="24" y="310" font-family="sans-serif" font-size="13" fill="#777">N.º de operación</text>' +
      '<text x="24" y="332" font-family="sans-serif" font-size="16" fill="#222">' + op + '</text>' +
      '<text x="24" y="420" font-family="sans-serif" font-size="12" fill="#aaa">Imagen de ejemplo para la demo</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function seed() {
    const s = defaultSettings();
    const w = U.startOfWeek(U.today());
    const d = (n) => U.addDays(w, n);
    const H = (h) => h * 60;
    const now = new Date().toISOString();

    const users = [
      { id: 'u_admin', role: 'admin', status: 'aprobado', name: 'Yanina Onzari', email: 'yanina@demo.com', password: 'demo', phone: '11 5555-0000', profession: 'Médica esteticista', createdAt: now },
      { id: 'u_laura', role: 'tenant', status: 'aprobado', name: 'Laura Gómez', email: 'laura@demo.com', password: 'demo', phone: '11 5555-1111', profession: 'Kinesióloga', createdAt: now },
      { id: 'u_martin', role: 'tenant', status: 'aprobado', name: 'Martín Ruiz', email: 'martin@demo.com', password: 'demo', phone: '11 5555-2222', profession: 'Nutricionista', createdAt: now },
      { id: 'u_sofia', role: 'tenant', status: 'aprobado', name: 'Sofía Benítez', email: 'sofia@demo.com', password: 'demo', phone: '11 5555-3333', profession: 'Cosmetóloga', createdAt: now },
      { id: 'u_carolina', role: 'tenant', status: 'pendiente', name: 'Carolina Díaz', email: 'carolina@demo.com', password: 'demo', phone: '11 5555-4444', profession: 'Podóloga', createdAt: now },
    ];

    const boxes = [
      { id: 'b1', name: 'Box 1', desc: 'Camilla eléctrica, lavatorio y luz de trabajo.' },
      { id: 'b2', name: 'Box 2', desc: 'Camilla, escritorio y dos sillas. Ideal para consultas.' },
      { id: 'b3', name: 'Box 3', desc: 'Camilla, lavatorio y espacio para aparatología.' },
    ];

    function res(id, tenantId, boxId, date, sh, eh, payType, method, status, extra) {
      const total = (eh - sh) * s.pricePerHour;
      const paid = payType === 'total' ? total : (total * s.depositPct) / 100;
      const op = String(40000000 + Math.floor(Math.random() * 9999999));
      return Object.assign({
        id, tenantId, boxId, date, start: H(sh), end: H(eh), payType, method, total, paid, status,
        receipt: method === 'transfer' ? { name: 'comprobante.jpg', op, dataUrl: sampleReceipt(paid, op) } : null,
        createdAt: now, cancel: null, groupId: null, byAdmin: false,
      }, extra || {});
    }

    const reservations = [
      res('r1', 'u_laura', 'b1', d(0), 8, 12, 'total', 'mp', 'confirmada'),
      res('r2', 'u_martin', 'b2', d(1), 12, 16, 'sena', 'mp', 'confirmada'),
      res('r3', 'u_sofia', 'b3', d(2), 16, 20, 'total', 'transfer', 'confirmada'),
      res('r4', 'u_sofia', 'b2', d(4), 8, 12, 'total', 'efectivo', 'confirmada', { byAdmin: true }),
      res('r5', 'u_martin', 'b3', d(5), 8, 12, 'sena', 'mp', 'confirmada'),
      res('r6', 'u_laura', 'b2', d(8), 8, 12, 'sena', 'transfer', 'pendiente'),
      res('r7', 'u_martin', 'b1', d(10), 16, 20, 'total', 'mp', 'confirmada', { groupId: 'g1' }),
      res('r8', 'u_laura', 'b3', d(9), 12, 16, 'total', 'mp', 'confirmada'),
      res('r9', 'u_sofia', 'b1', d(11), 12, 16, 'sena', 'transfer', 'pendiente'),
      res('r10', 'u_martin', 'b1', d(17), 16, 20, 'total', 'mp', 'confirmada', { groupId: 'g1' }),
      res('r11', 'u_sofia', 'b3', d(15), 8, 12, 'total', 'mp', 'confirmada'),
    ];
    // Una cancelación con devolución pendiente, para mostrar esa parte del panel.
    const rc = res('r12', 'u_laura', 'b2', d(12), 16, 20, 'total', 'mp', 'cancelada');
    rc.cancel = { at: now, by: 'tenant', refund: rc.total / 2, rule: 'Canceló con menos de 7 días de anticipación y había pagado el total: se devuelve el 50%.', refunded: false };
    reservations.push(rc);

    // Yanina usa el Box 1: un día ya publicó el rato libre, otro día todavía no.
    const blocks = [
      { id: 'k1', boxId: 'b1', date: d(3), start: H(8), end: H(14), note: 'Pacientes propios' },
      { id: 'k2', boxId: 'b1', date: d(8), start: H(8), end: H(14), note: 'Pacientes propios' },
    ];
    const windows = [{ id: 'w1', boxId: 'b1', date: d(3), start: H(14), end: H(16) }];

    state = { settings: s, users, boxes, reservations, blocks, windows, waitlist: [], emails: [], notifs: [], tour: {} };

    notify('u_admin', 'Nueva solicitud de acceso: Carolina Díaz',
      'Carolina Díaz (Podóloga) pidió acceso para alquilar boxes.\nTeléfono: 11 5555-4444\n\nPodés aprobarla o rechazarla desde la sección Inquilinos.');
    notify('u_admin', 'Transferencia para verificar: Laura Gómez',
      'Laura Gómez subió un comprobante por ' + U.money(reservations[5].paid) + ' (seña).\nTurno: Box 2 · ' + U.fmtDate(d(8)) + ' · 08:00 a 12:00.\n\nRevisalo en la sección Pagos.');
    save();
  }

  // ---------- Persistencia ----------
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* sin almacenamiento: la demo sigue en memoria */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        state = JSON.parse(raw);
        state.waitlist = state.waitlist || [];
        state.tour = state.tour || {};
        return;
      }
    } catch (e) { /* datos dañados o sin acceso: se vuelve a sembrar */ }
    seed();
  }
  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) { /* nada */ }
    seed();
  }

  // Pasos del recorrido de la demo que ya se hicieron.
  function mark(step) {
    if (!state.tour[step]) { state.tour[step] = true; save(); }
  }

  // ---------- Usuarios ----------
  const users = () => state.users;
  const tenants = () => state.users.filter((u) => u.role === 'tenant');
  const getUser = (id) => state.users.find((u) => u.id === id);
  const admin = () => state.users.find((u) => u.role === 'admin');
  const getBox = (id) => state.boxes.find((b) => b.id === id);
  const getRes = (id) => state.reservations.find((r) => r.id === id);

  function login(email, password) {
    const u = state.users.find((x) => x.email.toLowerCase() === String(email).trim().toLowerCase());
    if (!u || u.password !== password) throw new Error('El mail o la contraseña no son correctos.');
    return u;
  }

  function register(data) {
    const email = data.email.trim().toLowerCase();
    if (state.users.some((u) => u.email.toLowerCase() === email)) throw new Error('Ya existe una cuenta con ese mail.');
    const u = {
      id: U.uid('u'), role: 'tenant', status: 'pendiente', name: data.name.trim(), email,
      password: data.password, phone: data.phone.trim(), profession: data.profession.trim(),
      createdAt: new Date().toISOString(),
    };
    state.users.push(u);
    notify(u.id, 'Recibimos tu solicitud',
      'Hola ' + u.name + ':\n\nRecibimos tu solicitud para alquilar boxes en el consultorio. La Dra. Onzari se va a comunicar con vos para coordinar una entrevista.\n\nCuando tu cuenta esté aprobada, te avisamos por este medio.');
    notify(admin().id, 'Nueva solicitud de acceso: ' + u.name,
      u.name + ' (' + u.profession + ') pidió acceso para alquilar boxes.\nTeléfono: ' + u.phone + '\nMail: ' + u.email + '\n\nPodés aprobarla o rechazarla desde la sección Inquilinos.');
    save();
    return u;
  }

  function setUserStatus(id, status) {
    const u = getUser(id);
    u.status = status;
    const msgs = {
      aprobado: ['¡Tu cuenta fue aprobada!', 'Hola ' + u.name + ':\n\nTu cuenta ya está habilitada. Desde ahora podés entrar y reservar los boxes disponibles.'],
      rechazado: ['Tu solicitud no fue aprobada', 'Hola ' + u.name + ':\n\nPor el momento tu solicitud no fue aprobada. Ante cualquier duda, comunicate con la administración.'],
      suspendido: ['Tu cuenta fue suspendida', 'Hola ' + u.name + ':\n\nTu cuenta fue suspendida y no vas a poder hacer nuevas reservas. Comunicate con la administración para más información.'],
    };
    if (msgs[status]) notify(u.id, msgs[status][0], msgs[status][1]);
    if (status === 'aprobado') mark('aprobar_inquilino');
    save();
  }

  // ---------- Agenda ----------
  const isActive = (r) => r.status === 'confirmada' || r.status === 'pendiente';

  /*
   * Arma la lista de franjas de un box en un día:
   *  - 'reserva'  → turno tomado (confirmado o con pago en verificación)
   *  - 'bloqueo'  → horario que usa Yanina
   *  - 'libre'    → turno disponible (fijo o publicado aparte)
   *  - 'hueco'    → (solo administradora) rato libre que todavía no está publicado
   */
  function dayItems(boxId, date, opts) {
    const s = state.settings;
    const open = s.openDays.includes(U.fromISO(date).getDay());
    const occupied = [];
    state.reservations
      .filter((r) => r.boxId === boxId && r.date === date && isActive(r))
      .forEach((r) => occupied.push({ kind: 'reserva', start: r.start, end: r.end, ref: r }));
    state.blocks
      .filter((b) => b.boxId === boxId && b.date === date)
      .forEach((b) => occupied.push({ kind: 'bloqueo', start: b.start, end: b.end, ref: b }));

    const candidates = [];
    if (open) {
      const dur = s.slotHours * 60;
      for (let t = s.openMin; t + dur <= s.closeMin; t += dur) candidates.push({ start: t, end: t + dur, extra: false });
    }
    state.windows
      .filter((w) => w.boxId === boxId && w.date === date)
      .forEach((w) => candidates.push({ start: w.start, end: w.end, extra: true, ref: w }));

    const free = [];
    candidates.forEach((c) => {
      if (occupied.some((o) => U.overlap(o, c)) || free.some((f) => U.overlap(f, c))) return;
      free.push(Object.assign({ kind: 'libre', past: U.isPast(date, c.start) }, c));
    });

    const items = occupied.concat(free);
    if (opts && opts.gaps && open) {
      const sorted = items.slice().sort((a, b) => a.start - b.start);
      let cursor = s.openMin;
      const gaps = [];
      sorted.forEach((it) => {
        if (it.start > cursor) gaps.push({ start: cursor, end: Math.min(it.start, s.closeMin) });
        cursor = Math.max(cursor, it.end);
      });
      if (cursor < s.closeMin) gaps.push({ start: cursor, end: s.closeMin });
      gaps
        .filter((g) => g.end - g.start >= 30 && !U.isPast(date, g.start))
        .forEach((g) => items.push({ kind: 'hueco', start: g.start, end: g.end }));
    }
    return items.sort((a, b) => a.start - b.start);
  }

  function freeGaps(boxId, date) {
    return dayItems(boxId, date, { gaps: true }).filter((i) => i.kind === 'hueco');
  }

  function quote(start, end) {
    const s = state.settings;
    const total = ((end - start) / 60) * s.pricePerHour;
    return { hours: (end - start) / 60, total, deposit: (total * s.depositPct) / 100 };
  }

  function isFreeRange(boxId, date, start, end) {
    return !dayItems(boxId, date).some((i) => U.overlap(i, { start, end }));
  }

  function isSlotFree(boxId, date, start, end) {
    return dayItems(boxId, date).some((i) => i.kind === 'libre' && !i.past && i.start === start && i.end === end);
  }

  // Disponibilidad del mismo horario durante varias semanas seguidas.
  function seriesAvailability(boxId, date, start, end, weeks) {
    const out = [];
    for (let i = 0; i < weeks; i++) {
      const dt = U.addDays(date, i * 7);
      out.push({ date: dt, ok: isSlotFree(boxId, dt, start, end) });
    }
    return out;
  }

  function reservationText(r) {
    return getBox(r.boxId).name + ' · ' + U.fmtDate(r.date) + ' · ' + U.range(r.start, r.end);
  }

  const METHOD = { mp: 'Mercado Pago', transfer: 'transferencia', efectivo: 'efectivo' };

  /*
   * Reserva hecha por un inquilino. data.dates permite reservar el mismo horario varias semanas.
   * Devuelve la lista de reservas creadas.
   */
  function book(data) {
    const tenant = getUser(data.tenantId);
    if (!tenant || tenant.status !== 'aprobado') throw new Error('Tu cuenta no está habilitada para reservar.');
    const dates = data.dates && data.dates.length ? data.dates : [data.date];
    dates.forEach((dt) => {
      if (!isSlotFree(data.boxId, dt, data.start, data.end)) {
        throw new Error('El horario del ' + U.fmtDate(dt) + ' ya no está disponible. Elegí otro.');
      }
    });

    const q = quote(data.start, data.end);
    const paid = data.payType === 'total' ? q.total : q.deposit;
    const groupId = dates.length > 1 ? U.uid('g') : null;
    const status = data.method === 'mp' ? 'confirmada' : 'pendiente';
    const created = dates.map((dt) => {
      const r = {
        id: U.uid('r'), tenantId: tenant.id, boxId: data.boxId, date: dt, start: data.start, end: data.end,
        payType: data.payType, method: data.method, total: q.total, paid, status,
        receipt: data.receipt || null, createdAt: new Date().toISOString(), cancel: null, groupId, byAdmin: false,
      };
      state.reservations.push(r);
      return r;
    });

    const n = created.length;
    const list = created.map((r) => '• ' + reservationText(r)).join('\n');
    const totalPaid = paid * n;
    const pago = (data.payType === 'total' ? 'Pago total' : 'Seña') + ' de ' + U.money(totalPaid) + (n > 1 ? ' (' + n + ' turnos)' : '');
    const saldo = q.total - paid > 0 ? '\nSaldo a abonar antes de cada turno: ' + U.money(q.total - paid) : '';
    const titleWhen = n > 1 ? n + ' turnos' : U.fmtDateShort(created[0].date);
    if (status === 'confirmada') {
      notify(tenant.id, (n > 1 ? 'Reservas confirmadas · ' : 'Reserva confirmada · ') + titleWhen,
        'Hola ' + tenant.name + ':\n\n' + (n > 1 ? 'Tus reservas quedaron confirmadas:' : 'Tu reserva quedó confirmada:') + '\n' + list + '\n\n' + pago + ' por Mercado Pago.' + saldo +
        '\n\nRecordá dejar el box limpio y ordenado al terminar.');
      notify(admin().id, 'Nueva reserva: ' + tenant.name,
        tenant.name + ' reservó:\n' + list + '\n\n' + pago + ' por Mercado Pago.' + saldo);
      mark('reserva_mp');
    } else {
      notify(tenant.id, 'Recibimos tu comprobante · ' + titleWhen,
        'Hola ' + tenant.name + ':\n\nRecibimos tu comprobante de transferencia por ' + U.money(totalPaid) + '.\n' + list +
        '\n\nEl horario ya quedó reservado a tu nombre. Te avisamos por este medio cuando se verifique el pago.');
      notify(admin().id, 'Transferencia para verificar: ' + tenant.name,
        tenant.name + ' subió un comprobante por ' + U.money(totalPaid) + ' (' + (data.payType === 'total' ? 'pago total' : 'seña') + ').\n' + list +
        '\nN.º de operación: ' + (data.receipt && data.receipt.op) + '\n\nRevisalo en la sección Pagos.');
      mark('reserva_transfer');
    }
    save();
    return created;
  }

  // Reserva cargada por la administradora (por ejemplo, alguien que pagó en efectivo).
  function adminBook(data) {
    const t = getUser(data.tenantId);
    if (!isSlotFree(data.boxId, data.date, data.start, data.end)) throw new Error('Ese horario ya no está libre.');
    const q = quote(data.start, data.end);
    const paid = data.charge === 'total' ? q.total : data.charge === 'sena' ? q.deposit : 0;
    const r = {
      id: U.uid('r'), tenantId: t.id, boxId: data.boxId, date: data.date, start: data.start, end: data.end,
      payType: data.charge === 'total' ? 'total' : 'sena', method: data.method, total: q.total, paid,
      status: 'confirmada', receipt: null, createdAt: new Date().toISOString(), cancel: null, groupId: null, byAdmin: true,
    };
    state.reservations.push(r);
    notify(t.id, 'Te reservaron un turno · ' + U.fmtDateShort(r.date),
      'Hola ' + t.name + ':\n\nLa Dra. Onzari te reservó este turno:\n' + reservationText(r) +
      '\n\n' + (paid ? 'Abonado: ' + U.money(paid) + ' en ' + METHOD[r.method] + '.' : 'Todavía no está abonado.') +
      (q.total - paid > 0 ? '\nSaldo: ' + U.money(q.total - paid) + '.' : '') + '\n\nLo vas a ver en "Mis reservas".');
    save();
    return r;
  }

  function verifyTransfer(id, ok) {
    const r = getRes(id);
    const t = getUser(r.tenantId);
    if (ok) {
      r.status = 'confirmada';
      notify(t.id, 'Pago verificado · reserva confirmada',
        'Hola ' + t.name + ':\n\nVerificamos tu transferencia de ' + U.money(r.paid) + '. Tu reserva quedó confirmada.\n' + reservationText(r));
      mark('aprobar_pago');
    } else {
      r.status = 'rechazada';
      notify(t.id, 'No pudimos verificar tu transferencia',
        'Hola ' + t.name + ':\n\nNo pudimos verificar el comprobante de tu reserva:\n' + reservationText(r) +
        '\n\nEl horario se liberó. Si creés que es un error, comunicate con la administración.');
      notifyWaitlist(r.boxId, r.date);
    }
    save();
  }

  function payBalance(id, byAdmin) {
    const r = getRes(id);
    const t = getUser(r.tenantId);
    const amount = r.total - r.paid;
    r.paid = r.total;
    notify(t.id, 'Pago del saldo registrado',
      'Hola ' + t.name + ':\n\nRegistramos el pago del saldo (' + U.money(amount) + ') de tu reserva:\n' + reservationText(r) + '\n\nYa está todo abonado.');
    if (!byAdmin) notify(admin().id, 'Saldo pagado: ' + t.name, t.name + ' pagó el saldo de ' + U.money(amount) + ' por Mercado Pago.\n' + reservationText(r));
    save();
  }

  // Política de cancelación.
  function refundFor(r) {
    const s = state.settings;
    const days = U.daysUntil(r.date, r.start);
    if (days >= s.cancelDays) {
      return { amount: r.paid, rule: 'Cancelás con ' + s.cancelDays + ' días o más de anticipación: se devuelve todo lo abonado.' };
    }
    if (r.payType === 'total') {
      return { amount: Math.min(r.paid, (r.total * s.lateRefundPct) / 100), rule: 'Cancelás con menos de ' + s.cancelDays + ' días de anticipación y pagaste el total: se devuelve el ' + s.lateRefundPct + '%.' };
    }
    return { amount: Math.max(0, r.paid - (r.total * s.depositPct) / 100), rule: 'Cancelás con menos de ' + s.cancelDays + ' días de anticipación: la seña no se devuelve.' };
  }

  function policyLines() {
    const s = state.settings;
    return [
      'Con ' + s.cancelDays + ' días o más de anticipación: se devuelve todo lo abonado (seña o total).',
      'Con menos de ' + s.cancelDays + ' días: si dejaste seña, no se devuelve; si pagaste el total, se devuelve el ' + s.lateRefundPct + '%.',
    ];
  }

  function cancelReservation(id, byAdmin) {
    const r = getRes(id);
    const t = getUser(r.tenantId);
    const refund = byAdmin ? { amount: r.paid, rule: 'Cancelado por la administración: se devuelve todo lo abonado.' } : refundFor(r);
    r.status = 'cancelada';
    r.cancel = { at: new Date().toISOString(), by: byAdmin ? 'admin' : 'tenant', refund: refund.amount, rule: refund.rule, refunded: refund.amount === 0 };
    const devol = refund.amount > 0 ? 'Te vamos a devolver ' + U.money(refund.amount) + '.' : 'No corresponde devolución.';
    notify(t.id, 'Reserva cancelada · ' + U.fmtDateShort(r.date),
      'Hola ' + t.name + ':\n\n' + (byAdmin ? 'La administración canceló tu reserva:' : 'Cancelaste tu reserva:') + '\n' + reservationText(r) + '\n\n' + refund.rule + '\n' + devol);
    if (!byAdmin) {
      notify(admin().id, 'Cancelación: ' + t.name,
        t.name + ' canceló ' + reservationText(r) + '.\n' + refund.rule + '\nDevolución a realizar: ' + U.money(refund.amount) + '.');
      mark('cancelar');
    }
    notifyWaitlist(r.boxId, r.date);
    save();
    return refund;
  }

  function markRefunded(id) {
    const r = getRes(id);
    r.cancel.refunded = true;
    const t = getUser(r.tenantId);
    notify(t.id, 'Te devolvimos ' + U.money(r.cancel.refund),
      'Hola ' + t.name + ':\n\nYa te devolvimos ' + U.money(r.cancel.refund) + ' por la reserva cancelada:\n' + reservationText(r) + '\n\nPuede tardar unos días en verse reflejado.');
    save();
  }

  function addBlock(b) {
    if (b.end <= b.start) throw new Error('La hora de fin tiene que ser posterior a la de inicio.');
    const clash = state.reservations.find((r) => r.boxId === b.boxId && r.date === b.date && isActive(r) && U.overlap(r, b));
    if (clash) throw new Error('En ese horario hay una reserva de ' + getUser(clash.tenantId).name + ' (' + U.range(clash.start, clash.end) + '). Cancelala primero si necesitás el box.');
    if (state.blocks.some((x) => x.boxId === b.boxId && x.date === b.date && U.overlap(x, b))) throw new Error('Ya tenés ese horario bloqueado.');
    // Si había ratos publicados que se pisan, se quitan.
    const removed = state.windows.filter((w) => w.boxId === b.boxId && w.date === b.date && U.overlap(w, b));
    state.windows = state.windows.filter((w) => !removed.includes(w));
    const block = Object.assign({ id: U.uid('k') }, b);
    state.blocks.push(block);
    mark('bloqueo');
    save();
    return { block, removed };
  }
  function removeBlock(id) {
    const b = state.blocks.find((x) => x.id === id);
    state.blocks = state.blocks.filter((x) => x.id !== id);
    if (b) notifyWaitlist(b.boxId, b.date);
    save();
    return b;
  }
  function restoreBlock(b, windows) {
    state.blocks.push(b);
    (windows || []).forEach((w) => state.windows.push(w));
    save();
  }
  function addWindow(w) {
    if (w.end <= w.start) throw new Error('La hora de fin tiene que ser posterior a la de inicio.');
    if (U.isPast(w.date, w.start)) throw new Error('Ese horario ya pasó.');
    if (!isFreeRange(w.boxId, w.date, w.start, w.end)) throw new Error('Ese horario se superpone con un turno disponible, una reserva o un horario tuyo.');
    const win = Object.assign({ id: U.uid('w') }, w);
    state.windows.push(win);
    mark('publicar');
    notifyWaitlist(w.boxId, w.date);
    save();
    return win;
  }
  function removeWindow(id) {
    state.windows = state.windows.filter((w) => w.id !== id);
    save();
  }

  // ---------- Lista de espera ----------
  function waitFor(userId, boxId, date, start, end) {
    return state.waitlist.find((x) => x.userId === userId && x.boxId === boxId && x.date === date && x.start === start && x.end === end);
  }
  function toggleWait(userId, boxId, date, start, end) {
    const existing = waitFor(userId, boxId, date, start, end);
    if (existing) {
      state.waitlist = state.waitlist.filter((x) => x !== existing);
      save();
      return false;
    }
    state.waitlist.push({ id: U.uid('e'), userId, boxId, date, start, end, at: new Date().toISOString() });
    save();
    return true;
  }
  // Cuando se libera algo, avisa a quienes esperaban ese box ese día.
  function notifyWaitlist(boxId, date) {
    const free = dayItems(boxId, date).filter((i) => i.kind === 'libre' && !i.past);
    state.waitlist.filter((x) => x.boxId === boxId && x.date === date).forEach((x) => {
      const slot = free.find((f) => U.overlap(f, x));
      if (!slot) return;
      const u = getUser(x.userId);
      notify(u.id, '¡Se liberó un horario que esperabas!',
        'Hola ' + u.name + ':\n\nSe liberó ' + getBox(boxId).name + ' el ' + U.fmtDate(date) + ' de ' + U.range(slot.start, slot.end) + '.\n\nEntrá a reservarlo antes de que lo tome otra persona.');
      state.waitlist = state.waitlist.filter((y) => y !== x);
    });
  }

  // ---------- Notificaciones (en la app + mail) ----------
  function notify(userId, subject, body) {
    const u = getUser(userId);
    const at = new Date().toISOString();
    state.emails.unshift({ id: U.uid('m'), to: u.email, toId: u.id, toName: u.name, subject, body, at });
    state.notifs.unshift({ id: U.uid('n'), userId, text: subject, at, read: false });
  }
  const notifsFor = (userId) => state.notifs.filter((n) => n.userId === userId);
  function markNotifsRead(userId) {
    state.notifs.forEach((n) => { if (n.userId === userId) n.read = true; });
    save();
  }

  function sendReminders() {
    const tomorrow = U.addDays(U.today(), 1);
    const list = state.reservations.filter((r) => r.date === tomorrow && r.status === 'confirmada');
    list.forEach((r) => {
      const t = getUser(r.tenantId);
      const saldo = r.total - r.paid > 0 ? '\nTenés un saldo pendiente de ' + U.money(r.total - r.paid) + '.' : '';
      notify(t.id, 'Recordatorio: mañana tenés turno', 'Hola ' + t.name + ':\n\nTe recordamos tu turno de mañana:\n' + reservationText(r) + saldo + '\n\n¡Te esperamos!');
    });
    save();
    return list.length;
  }

  // ---------- Resumen ----------
  function netIncome(r) {
    if (r.status === 'confirmada') return r.paid;
    if (r.status === 'cancelada') return r.paid - (r.cancel ? r.cancel.refund : 0);
    return 0;
  }

  function stats() {
    const now = new Date();
    const ym = U.toISO(now).slice(0, 7);
    const monthRes = state.reservations.filter((r) => r.date.slice(0, 7) === ym);
    const byBox = state.boxes.map((b) => ({
      box: b,
      income: monthRes.filter((r) => r.boxId === b.id).reduce((a, r) => a + netIncome(r), 0),
    }));
    const week = U.startOfWeek(U.today());
    let offered = 0;
    let booked = 0;
    for (let i = 0; i < 7; i++) {
      const date = U.addDays(week, i);
      state.boxes.forEach((b) => {
        dayItems(b.id, date).forEach((it) => {
          if (it.kind === 'libre') offered += it.end - it.start;
          if (it.kind === 'reserva') { offered += it.end - it.start; booked += it.end - it.start; }
        });
      });
    }
    return {
      monthLabel: U.monthName(now.getMonth()),
      income: byBox.reduce((a, x) => a + x.income, 0),
      byBox,
      count: monthRes.filter(isActive).length,
      occupancy: offered ? Math.round((booked / offered) * 100) : 0,
      toVerify: state.reservations.filter((r) => r.status === 'pendiente'),
      pendingUsers: tenants().filter((u) => u.status === 'pendiente'),
      balances: state.reservations.filter((r) => r.status === 'confirmada' && r.paid < r.total && !U.isPast(r.date, r.end)),
      refunds: state.reservations.filter((r) => r.status === 'cancelada' && r.cancel && r.cancel.refund > 0 && !r.cancel.refunded),
    };
  }

  function tenantSummary(id) {
    const list = state.reservations.filter((r) => r.tenantId === id);
    return {
      list,
      upcoming: list.filter((r) => isActive(r) && !U.isPast(r.date, r.end)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
      paid: list.reduce((a, r) => a + netIncome(r), 0),
      hours: list.filter((r) => r.status === 'confirmada').reduce((a, r) => a + (r.end - r.start) / 60, 0),
      cancelled: list.filter((r) => r.status === 'cancelada').length,
    };
  }

  function updateSettings(patch) {
    Object.assign(state.settings, patch);
    save();
  }

  load();

  App.store = {
    get state() { return state; }, save, reset, mark,
    users, tenants, getUser, admin, getBox, getRes, login, register, setUserStatus,
    dayItems, freeGaps, quote, isActive, isSlotFree, seriesAvailability, book, adminBook, verifyTransfer, payBalance,
    refundFor, policyLines, cancelReservation, markRefunded, addBlock, removeBlock, restoreBlock, addWindow, removeWindow,
    waitFor, toggleWait, reservationText, notifsFor, markNotifsRead, sendReminders, stats, tenantSummary, updateSettings,
    METHOD,
  };
})(window.App);
