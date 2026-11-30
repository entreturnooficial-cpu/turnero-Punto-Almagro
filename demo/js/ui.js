/* Componentes de interfaz compartidos: íconos, modales, avisos, etiquetas y agenda. */
(function (App) {
  const U = App.util;
  const S = App.store;
  const esc = U.esc;

  App.actions = {}; // data-action="nombre" → función
  App.forms = {};   // <form id="nombre"> → función al enviar

  // ---------- Íconos (trazo simple, heredan el color del texto) ----------
  const ICONS = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
    book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
    wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
    chart: '<path d="M3 20h18M6 20v-7M11 20V5M16 20v-10"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
    bank: '<path d="M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    logout: '<path d="M14 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
    bellplus: '<path d="M6 16V11a6 6 0 0 1 9-5.2M18 11v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0M19 3v5M16.5 5.5h5"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    gcal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  };
  function icon(name, size) {
    return '<svg class="ico" viewBox="0 0 24 24" width="' + (size || 20) + '" height="' + (size || 20) + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  // Capa donde se montan ventanas y avisos (dentro del marco, para que funcione la vista celular).
  const layer = () => document.getElementById('shell') || document.body;

  // ---------- Modal ----------
  function openModal(opts) {
    closeModal();
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML =
      '<div class="modal' + (opts.wide ? ' wide' : '') + (opts.cls ? ' ' + opts.cls : '') + '" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<header class="modal-head"><h2 id="modal-title">' + opts.title + '</h2>' +
      '<button class="icon-btn" data-action="close-modal" aria-label="Cerrar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>' +
      '<div class="modal-body">' + opts.body + '</div>' +
      (opts.footer ? '<footer class="modal-foot">' + opts.footer + '</footer>' : '') +
      '</div>';
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeModal(); });
    layer().appendChild(wrap);
    document.body.classList.add('no-scroll');
    const modal = wrap.querySelector('.modal');
    if (opts.onMount) opts.onMount(modal);
    const first = wrap.querySelector('input:not([type=hidden]):not([type=file]), select, textarea, .btn-primary');
    if (first && !opts.noFocus) first.focus();
    return modal;
  }
  function closeModal() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.remove());
    document.querySelectorAll('.drawer-backdrop').forEach((m) => m.remove());
    document.body.classList.remove('no-scroll');
  }
  function confirm(opts) {
    openModal({
      title: opts.title,
      body: opts.body,
      footer:
        '<button class="btn btn-ghost" data-action="close-modal">' + (opts.cancelLabel || 'Volver') + '</button>' +
        '<button class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" id="confirm-ok">' + opts.okLabel + '</button>',
      onMount: (m) => m.querySelector('#confirm-ok').addEventListener('click', () => { closeModal(); opts.onOk(); }),
    });
  }

  // ---------- Avisos ----------
  // undo (opcional): función que revierte la acción; muestra el botón "Deshacer".
  function toast(msg, kind, undo) {
    let host = document.getElementById('toasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toasts';
      host.setAttribute('role', 'status');
      layer().appendChild(host);
    }
    while (host.children.length > 1) host.firstChild.remove();
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || 'ok');
    t.innerHTML = (kind === 'error' ? '' : icon('check', 18)) + '<span>' + esc(msg) + '</span>' +
      (undo ? '<button type="button" class="toast-undo">Deshacer</button>' : '');
    if (undo) {
      t.querySelector('.toast-undo').addEventListener('click', () => { t.remove(); undo(); });
    }
    host.appendChild(t);
    const life = undo ? 6000 : 3000;
    setTimeout(() => t.classList.add('out'), life);
    setTimeout(() => t.remove(), life + 500);
  }

  // Check animado para confirmaciones.
  function successMark(kind) {
    return '<div class="success ' + (kind || 'ok') + '"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24"/>' +
      (kind === 'warn' ? '<path d="M26 14v14M26 36v1"/>' : '<path d="m15 27 7.5 7.5L38 19"/>') + '</svg></div>';
  }

  // ---------- Etiquetas ----------
  const STATUS = {
    confirmada: ['Confirmada', 'ok'],
    pendiente: ['Verificando pago', 'warn'],
    cancelada: ['Cancelada', 'muted'],
    rechazada: ['Pago rechazado', 'danger'],
    aprobado: ['Aprobado', 'ok'],
    pendiente_u: ['Pendiente', 'warn'],
    suspendido: ['Suspendido', 'danger'],
    rechazado: ['Rechazado', 'muted'],
  };
  function badge(key, label) {
    const s = STATUS[key] || [label || key, 'muted'];
    return '<span class="badge ' + s[1] + '">' + esc(label || s[0]) + '</span>';
  }
  function payLabel(r) {
    const m = { mp: 'Mercado Pago', transfer: 'Transferencia', efectivo: 'Efectivo' }[r.method];
    if (r.byAdmin && r.paid === 0) return 'Cargada por la administración · a cobrar';
    return (r.payType === 'total' ? 'Pago total' : 'Seña') + ' · ' + m + (r.byAdmin ? ' · cargada por la administración' : '');
  }
  const boxIndex = (boxId) => S.state.boxes.findIndex((b) => b.id === boxId) + 1;
  function boxDot(boxId) {
    return '<i class="box-dot" style="--box: var(--box' + boxIndex(boxId) + ')"></i>';
  }

  // ---------- Agenda (vista tipo calendario) ----------
  // renderItem(item, box, date, pos) devuelve el HTML de cada bloque; pos.style lo ubica en la grilla.
  function calendar(ui, mode, renderItem) {
    const s = S.state.settings;
    const boxes = S.state.boxes;
    const todayIso = U.today();
    const days = [];
    for (let i = 0; i < 7; i++) days.push(U.addDays(ui.weekStart, i));

    const strip = days.map((date) => {
      let free = 0;
      let total = 0;
      boxes.forEach((b) => S.dayItems(b.id, date).forEach((it) => {
        if (it.kind === 'libre' && !it.past) free++;
        if (it.kind !== 'hueco') total++;
      }));
      const d = U.fromISO(date);
      const past = date < todayIso;
      const closed = total === 0;
      const pct = total ? Math.round((free / total) * 100) : 0;
      const info = closed ? 'Cerrado' : past ? 'Pasado' : free === 0 ? 'Completo' : free + (free === 1 ? ' libre' : ' libres');
      return '<button class="day-btn' + (date === ui.day ? ' active' : '') + (date === todayIso ? ' is-today' : '') +
        (closed || past || free === 0 ? ' dim' : '') + '" data-action="pick-day" data-date="' + date + '" aria-pressed="' + (date === ui.day) + '">' +
        '<span class="dow">' + (date === todayIso ? 'Hoy' : U.DAYS_SHORT[d.getDay()]) + '</span><span class="dnum">' + d.getDate() + '</span>' +
        '<span class="meter" aria-hidden="true"><i style="width:' + (past ? 0 : pct) + '%"></i></span>' +
        '<span class="dinfo">' + info + '</span></button>';
    }).join('');

    const lists = boxes.map((b) => S.dayItems(b.id, ui.day, { gaps: mode === 'admin' }));
    const all = lists.flat();
    let grid;
    if (!all.length) {
      grid = '<div class="tl-empty"><p><strong>Este día el consultorio está cerrado.</strong></p>' +
        '<button class="btn btn-ghost btn-sm" data-action="shift-day" data-dir="1">Ver el día siguiente ' + icon('right', 16) + '</button></div>';
    } else {
      let from = s.openMin;
      let to = s.closeMin;
      all.forEach((i) => { from = Math.min(from, i.start); to = Math.max(to, i.end); });
      from = Math.floor(from / 60) * 60;
      to = Math.ceil(to / 60) * 60;
      const hours = (to - from) / 60;
      let labels = '';
      for (let k = 0; k <= hours; k++) {
        labels += '<span class="tl-hour" style="top:calc(var(--hour) * ' + k + ')">' + U.minToStr(from + k * 60) + '</span>';
      }
      const heads = boxes.map((b, i) => '<button class="tl-boxhead" data-action="box-info" data-box="' + b.id + '" style="--box: var(--box' + (i + 1) + ')">' +
        '<i class="box-dot"></i><span>' + esc(b.name) + '</span>' + icon('info', 15) + '</button>').join('');
      const cols = boxes.map((b, bi) => '<div class="tl-col" style="--box: var(--box' + (bi + 1) + ')">' + lists[bi].map((it, n) => {
        const top = (it.start - from) / 60;
        const h = (it.end - it.start) / 60;
        const pos = {
          style: 'top:calc(var(--hour) * ' + top + ' + 2px);height:calc(var(--hour) * ' + h + ' - 4px);--i:' + (n + bi),
          compact: it.end - it.start < 90,
        };
        return renderItem(it, b, ui.day, pos);
      }).join('') + '</div>').join('');
      let now = '';
      if (ui.day === todayIso) {
        const d = new Date();
        const m = d.getHours() * 60 + d.getMinutes();
        if (m > from && m < to) now = '<div class="tl-now" style="top:calc(var(--hour) * ' + ((m - from) / 60) + ')"><span>' + U.minToStr(m) + '</span></div>';
      }
      grid = '<div class="tl"><div class="tl-head"><span></span>' + heads + '</div>' +
        '<div class="tl-body" style="height:calc(var(--hour) * ' + hours + ')"><div class="tl-times">' + labels + '</div>' + cols + now + '</div></div>';
    }

    return '<div class="cal">' +
      '<div class="cal-top">' +
      '<button class="icon-btn round" data-action="week" data-dir="-1" aria-label="Semana anterior">' + icon('left') + '</button>' +
      '<strong class="week-label">' + U.fmtWeek(ui.weekStart) + '</strong>' +
      '<button class="icon-btn round" data-action="week" data-dir="1" aria-label="Semana siguiente">' + icon('right') + '</button>' +
      (ui.weekStart !== U.startOfWeek(todayIso) || ui.day !== todayIso ? '<button class="btn btn-ghost btn-sm" data-action="week" data-dir="0">Hoy</button>' : '') +
      '</div>' +
      '<div class="day-strip">' + strip + '</div>' +
      '<div class="day-bar">' +
      '<button class="icon-btn round" data-action="shift-day" data-dir="-1" aria-label="Día anterior">' + icon('left', 18) + '</button>' +
      '<h2 class="day-title">' + U.fmtDate(ui.day) + '</h2>' +
      '<button class="icon-btn round" data-action="shift-day" data-dir="1" aria-label="Día siguiente">' + icon('right', 18) + '</button>' +
      '</div>' +
      grid +
      '<p class="swipe-hint">Deslizá para cambiar de día</p>' +
      '</div>';
  }

  // ---------- Vista semanal (administradora) ----------
  function weekView(ui, chip) {
    const boxes = S.state.boxes;
    const todayIso = U.today();
    const days = [];
    for (let i = 0; i < 7; i++) days.push(U.addDays(ui.weekStart, i));
    const head = '<div class="wk-corner"></div>' + days.map((d) => {
      const dt = U.fromISO(d);
      return '<button class="wk-day' + (d === todayIso ? ' is-today' : '') + '" data-action="open-day" data-date="' + d + '"><span>' + U.DAYS_SHORT[dt.getDay()] + '</span><strong>' + dt.getDate() + '</strong></button>';
    }).join('');
    const rows = boxes.map((b, bi) => '<div class="wk-box" style="--box: var(--box' + (bi + 1) + ')"><i class="box-dot"></i>' + esc(b.name) + '</div>' +
      days.map((d) => {
        const items = S.dayItems(b.id, d, { gaps: true });
        return '<div class="wk-cell' + (d < todayIso ? ' past' : '') + '">' + (items.length ? items.map((it) => chip(it, b, d)).join('') : '<span class="wk-closed">Cerrado</span>') + '</div>';
      }).join('')).join('');
    return '<div class="cal"><div class="cal-top">' +
      '<button class="icon-btn round" data-action="week" data-dir="-1" aria-label="Semana anterior">' + icon('left') + '</button>' +
      '<strong class="week-label">' + U.fmtWeek(ui.weekStart) + '</strong>' +
      '<button class="icon-btn round" data-action="week" data-dir="1" aria-label="Semana siguiente">' + icon('right') + '</button>' +
      '</div><div class="wk-scroll"><div class="wk">' + head + rows + '</div></div></div>';
  }

  // Mantiene el foco del teclado dentro de la ventana abierta.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const all = document.querySelectorAll('.modal-backdrop .modal, .drawer');
    const m = all[all.length - 1];
    if (!m) return;
    const f = Array.from(m.querySelectorAll('button:not([disabled]), [href], input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null || x.type === 'file');
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (!m.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  function legend(items) {
    return '<div class="legend">' + items.map((i) => '<span><i class="sw ' + i[0] + '"></i>' + i[1] + '</span>').join('') + '</div>';
  }

  App.actions['box-info'] = function (el) {
    const b = S.getBox(el.dataset.box);
    const s = S.state.settings;
    openModal({
      title: boxDot(b.id) + ' ' + esc(b.name),
      body: '<p class="lead">' + esc(b.desc) + '</p><dl class="details"><dt>Turno</dt><dd>' + s.slotHours + ' horas · ' + U.money(s.pricePerHour * s.slotHours) + '</dd>' +
        '<dt>Valor hora</dt><dd>' + U.money(s.pricePerHour) + '</dd><dt>Horario</dt><dd>' + U.minToStr(s.openMin) + ' a ' + U.minToStr(s.closeMin) + ' h</dd></dl>',
      footer: '<button class="btn btn-primary" data-action="close-modal">Listo</button>',
    });
  };

  App.ui = { icon, layer, openModal, closeModal, confirm, toast, successMark, badge, payLabel, boxDot, calendar, weekView, legend };
})(window.App);
