/* Pantallas del inquilino: reservar, mis reservas y reglamento. */
(function (App) {
  const U = App.util;
  const S = App.store;
  const UI = App.ui;
  const esc = U.esc;
  const HINT_KEY = 'turnero-onzari-ayuda-vista';

  // ---------- Agenda ----------
  function slotHtml(it, box, date, pos, me) {
    const cls = 'slot' + (pos.compact ? ' compact' : '');
    const time = '<span class="slot-time">' + U.shortRange(it.start, it.end) + '</span>';
    const st = ' style="' + pos.style + '"';
    if (it.kind === 'libre') {
      if (it.past) return '<div class="' + cls + ' slot-past"' + st + '>' + time + '</div>';
      const q = S.quote(it.start, it.end);
      return '<button class="' + cls + ' slot-free"' + st + ' data-action="book" data-box="' + box.id + '" data-date="' + date +
        '" data-start="' + it.start + '" data-end="' + it.end + '" aria-label="Reservar ' + esc(box.name) + ' de ' + U.range(it.start, it.end) + ' por ' + U.money(q.total) + '">' +
        time + '<span class="slot-price">' + U.money(q.total) + '</span>' +
        (it.extra ? '<span class="tag">Extra</span>' : '') + '<span class="slot-cta">' + UI.icon('plus', 16) + 'Reservar</span></button>';
    }
    if (it.kind === 'reserva' && it.ref.tenantId === me.id) {
      const pending = it.ref.status === 'pendiente';
      return '<button class="' + cls + ' slot-mine' + (pending ? ' is-pending' : '') + '"' + st + ' data-action="go" data-view="mis-reservas">' + time +
        '<span class="slot-label">' + (pending ? 'Verificando pago' : UI.icon('check', 15) + 'Tu turno') + '</span></button>';
    }
    const past = U.isPast(date, it.start);
    if (past) return '<div class="' + cls + ' slot-busy"' + st + '>' + time + '<span class="slot-label">Ocupado</span></div>';
    const waiting = S.waitFor(me.id, box.id, date, it.start, it.end);
    return '<button class="' + cls + ' slot-busy' + (waiting ? ' is-waiting' : '') + '"' + st + ' data-action="waitlist" data-box="' + box.id + '" data-date="' + date +
      '" data-start="' + it.start + '" data-end="' + it.end + '">' + time + '<span class="slot-label">Ocupado</span>' +
      '<span class="slot-cta">' + UI.icon('bellplus', 15) + (waiting ? 'Te avisamos' : 'Avisame') + '</span></button>';
  }

  App.actions.waitlist = function (el) {
    const me = App.currentUser();
    const d = el.dataset;
    const start = Number(d.start);
    const end = Number(d.end);
    const on = !!S.waitFor(me.id, d.box, d.date, start, end);
    UI.openModal({
      title: 'Horario ocupado',
      body: '<div class="wait-box">' + UI.icon('bellplus', 30) + '<p><strong>' + esc(S.getBox(d.box).name) + ' · ' + U.fmtDate(d.date) + ' · ' + U.range(start, end) + '</strong></p>' +
        '<p class="muted">' + (on ? 'Ya estás en la lista de espera. Si se libera, te llega un mail y una notificación.' : 'Si alguien cancela, te mandamos un mail y una notificación para que lo reserves.') + '</p></div>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cerrar</button>' +
        '<button class="btn ' + (on ? 'btn-ghost' : 'btn-primary') + '" id="wait-toggle">' + (on ? 'Salir de la lista' : UI.icon('bellplus', 18) + 'Avisame si se libera') + '</button>',
      onMount: (m) => m.querySelector('#wait-toggle').addEventListener('click', () => {
        const added = S.toggleWait(me.id, d.box, d.date, start, end);
        UI.closeModal();
        UI.toast(added ? 'Listo: te avisamos si se libera.' : 'Saliste de la lista de espera.');
        App.render();
      }),
    });
  };

  function hint() {
    let seen = false;
    try { seen = localStorage.getItem(HINT_KEY) === '1'; } catch (e) { /* nada */ }
    if (seen) return '';
    return '<div class="hint">' +
      '<ol><li><b>1</b>Tocá un horario libre</li><li><b>2</b>Elegí cuánto y cómo pagar</li><li><b>3</b>¡Listo! Te llega la confirmación por mail</li></ol>' +
      '<button class="icon-btn" data-action="hide-hint" aria-label="Ocultar ayuda"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>';
  }
  App.actions['hide-hint'] = function (el) {
    try { localStorage.setItem(HINT_KEY, '1'); } catch (e) { /* nada */ }
    el.closest('.hint').remove();
  };

  function agenda(ui, me) {
    const s = S.state.settings;
    const next = S.state.reservations
      .filter((r) => r.tenantId === me.id && S.isActive(r) && !U.isPast(r.date, r.end))
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)[0];
    return '<section class="page-head"><div><p class="eyebrow">Hola, ' + esc(me.name.split(' ')[0]) + '</p><h1>Reservá tu box</h1>' +
      '<p class="muted">Turnos de ' + s.slotHours + ' h · ' + U.money(s.pricePerHour) + ' la hora</p></div>' +
      (next ? '<button class="next-chip" data-action="go" data-view="mis-reservas">' + UI.icon('calendar', 18) +
        '<span><small>Tu próximo turno · ' + U.relDays(next.date) + '</small><strong>' + esc(S.getBox(next.boxId).name) + ' · ' + U.fmtDateShort(next.date) + ' · ' + U.shortRange(next.start, next.end) + '</strong></span></button>' : '') +
      '</section>' + hint() +
      UI.calendar(ui, 'tenant', (it, b, d, pos) => slotHtml(it, b, d, pos, me)) +
      UI.legend([['free', 'Libre: tocalo para reservar'], ['mine', 'Tus turnos'], ['busy', 'Ocupado: tocalo y te avisamos si se libera']]);
  }

  // ---------- Reserva en 3 pasos ----------
  let bk = null;

  App.actions.book = function (el) {
    bk = {
      boxId: el.dataset.box, date: el.dataset.date, start: Number(el.dataset.start), end: Number(el.dataset.end),
      step: 1, payType: null, method: null, receipt: null, op: '', terms: false, weeks: 1,
    };
    const modal = UI.openModal({ title: 'Reservar turno', body: '<div id="bk"></div>', cls: 'bk-modal', noFocus: true });
    const host = modal.querySelector('#bk');
    host.addEventListener('click', onBkClick);
    host.addEventListener('input', onBkInput);
    host.addEventListener('change', onBkInput);
    drawBk();
  };

  // Fechas que se van a reservar (una o varias semanas).
  function bkDates() {
    if (bk.weeks <= 1) return [bk.date];
    return S.seriesAvailability(bk.boxId, bk.date, bk.start, bk.end, bk.weeks).filter((x) => x.ok).map((x) => x.date);
  }
  function amountNow() {
    const q = S.quote(bk.start, bk.end);
    return (bk.payType === 'sena' ? q.deposit : q.total) * bkDates().length;
  }
  const totalAll = () => S.quote(bk.start, bk.end).total * bkDates().length;

  function stepper() {
    const names = ['Monto', 'Medio de pago', 'Confirmar'];
    return '<ol class="steps" aria-label="Pasos">' + names.map((n, i) => {
      const k = i + 1;
      const st = k < bk.step ? 'is-done' : k === bk.step ? 'is-current' : '';
      return '<li class="' + st + '"' + (k === bk.step ? ' aria-current="step"' : '') + '><span>' + (k < bk.step ? UI.icon('check', 14) : k) + '</span>' + n + '</li>';
    }).join('') + '</ol>';
  }

  function ticket() {
    const box = S.getBox(bk.boxId);
    const q = S.quote(bk.start, bk.end);
    const n = bkDates().length;
    return '<div class="ticket" style="--box: var(--box' + (S.state.boxes.indexOf(box) + 1) + ')">' +
      '<div><span class="ticket-box"><i class="box-dot"></i>' + esc(box.name) + (n > 1 ? ' · ' + n + ' semanas' : '') + '</span><strong>' + (n > 1 ? 'Cada ' + U.DAYS[U.fromISO(bk.date).getDay()].toLowerCase() + ' desde el ' + U.fromISO(bk.date).getDate() + '/' + (U.fromISO(bk.date).getMonth() + 1) : U.fmtDate(bk.date)) + '</strong>' +
      '<span class="muted">' + U.range(bk.start, bk.end) + ' · ' + U.hoursLabel(bk.end - bk.start) + '</span></div>' +
      '<div class="ticket-total"><small>' + (n > 1 ? n + ' turnos' : 'Total') + '</small><strong>' + U.money(q.total * n) + '</strong></div></div>';
  }

  function option(key, value, title, amount, sub, iconName, extra) {
    const sel = bk[key] === value;
    return '<button type="button" class="opt' + (sel ? ' selected' : '') + '" data-bk="' + key + '" data-v="' + value + '" aria-pressed="' + sel + '">' +
      (iconName ? '<span class="opt-ico">' + UI.icon(iconName, 22) + '</span>' : '') +
      '<span class="opt-text"><strong>' + title + '</strong><small>' + sub + '</small></span>' +
      (amount ? '<span class="opt-amount">' + amount + '</span>' : '') + (extra || '') + '</button>';
  }

  function drawBk() {
    const host = document.getElementById('bk');
    if (!host) return;
    const s = S.state.settings;
    const q = S.quote(bk.start, bk.end);
    let html = '';

    if (bk.step === 'paying') {
      host.innerHTML = '<div class="paying"><div class="spinner" aria-hidden="true"></div><p><strong>Procesando el pago…</strong></p>' +
        '<p class="muted small">Simulación: en la versión real, acá se abre Mercado Pago.</p></div>';
      return;
    }
    if (bk.step === 'done') {
      const ok = bk.method === 'mp';
      host.innerHTML = '<div class="done">' + UI.successMark(ok ? 'ok' : 'warn') +
        '<h3>' + (ok ? (bk.count > 1 ? '¡' + bk.count + ' turnos reservados!' : '¡Turno reservado!') : '¡Comprobante enviado!') + '</h3>' +
        '<p>' + (ok ? 'Te mandamos la confirmación por mail.' : 'El horario ya es tuyo. Cuando se verifique la transferencia, te avisamos por mail.') + '</p>' +
        ticket() +
        '<div class="done-actions"><button class="btn btn-ghost" data-action="close-modal">Reservar otro</button>' +
        '<button class="btn btn-primary" data-action="go" data-view="mis-reservas">Ver mis reservas</button></div></div>';
      return;
    }

    html += stepper() + ticket();

    if (bk.step === 1) {
      const n = bkDates().length;
      const weeks = [[1, 'Solo este día'], [4, '4 semanas'], [8, '8 semanas']];
      html += '<div class="repeat"><span class="repeat-label">¿Lo querés fijo todas las semanas?</span><div class="seg" role="group" aria-label="Repetir">' +
        weeks.map((w) => '<button type="button" class="' + (bk.weeks === w[0] ? 'on' : '') + '" data-bk="weeks" data-v="' + w[0] + '" aria-pressed="' + (bk.weeks === w[0]) + '">' + w[1] + '</button>').join('') + '</div>';
      if (bk.weeks > 1) {
        const av = S.seriesAvailability(bk.boxId, bk.date, bk.start, bk.end, bk.weeks);
        html += '<div class="series">' + av.map((x) => '<span class="' + (x.ok ? 'ok' : 'no') + '" title="' + (x.ok ? 'Disponible' : 'Ocupado') + '">' +
          (x.ok ? UI.icon('check', 13) : '×') + U.fmtDateShort(x.date) + '</span>').join('') + '</div>' +
          (av.some((x) => !x.ok) ? '<p class="small muted">Las fechas ocupadas se saltean. Se reservan ' + n + ' de ' + bk.weeks + '.</p>' : '');
      }
      html += '</div>';
      html += '<h3 class="q">¿Cuánto pagás ahora?</h3><div class="opts">' +
        option('payType', 'total', 'Todo ahora', U.money(q.total * n), n > 1 ? n + ' turnos abonados' : 'Ya queda todo abonado', null, '<span class="opt-flag">Recomendado</span>') +
        option('payType', 'sena', 'Seña del ' + s.depositPct + '%', U.money(q.deposit * n), 'El resto (' + U.money((q.total - q.deposit) * n) + ') ' + (n > 1 ? 'antes de cada turno' : 'antes del turno')) +
        '</div>';
    }

    if (bk.step === 2) {
      html += '<h3 class="q">¿Cómo pagás ' + U.money(amountNow()) + '?</h3><div class="opts">' +
        option('method', 'mp', 'Mercado Pago', '', 'Tarjeta o dinero en cuenta · Se confirma al instante', 'card') +
        option('method', 'transfer', 'Transferencia', '', 'Subís el comprobante y se verifica', 'bank') +
        '</div>';
      if (bk.method === 'transfer') {
        html += '<div class="transfer">' +
          '<p class="transfer-title">Transferí <strong>' + U.money(amountNow()) + '</strong> a:</p>' +
          copyRow('Alias', s.alias) + copyRow('CBU', s.cbu) +
          '<p class="small muted">Titular: ' + esc(s.holder) + '</p>' +
          '<label class="drop' + (bk.receipt ? ' has-file' : '') + '" for="bk-file">' +
          (bk.receipt
            ? (bk.receipt.dataUrl && bk.receipt.dataUrl.startsWith('data:image') ? '<img src="' + bk.receipt.dataUrl + '" alt="Vista previa del comprobante">' : UI.icon('check', 22)) +
              '<span><strong>' + esc(bk.receipt.name) + '</strong><small>Tocá para cambiarlo</small></span>'
            : UI.icon('upload', 26) + '<span><strong>Subí el comprobante</strong><small>Arrastralo acá o tocá para elegir (foto o PDF)</small></span>') +
          '<input type="file" id="bk-file" accept="image/*,application/pdf"></label>' +
          '<label class="field"><span>N.º de operación</span><input type="text" id="bk-op" inputmode="numeric" placeholder="Figura en el comprobante" value="' + esc(bk.op) + '"></label>' +
          '<button type="button" class="btn btn-primary btn-block" data-bk="next"' + (bk.receipt && bk.op.trim() ? '' : ' disabled') + '>Continuar</button>' +
          '</div>';
      }
    }

    if (bk.step === 3) {
      const balance = totalAll() - amountNow();
      html += '<h3 class="q">Revisá y confirmá</h3><dl class="recap">' +
        '<dt>Pagás ahora</dt><dd><strong>' + U.money(amountNow()) + '</strong> · ' + (bk.payType === 'total' ? 'total' : 'seña') + '</dd>' +
        (bkDates().length > 1 ? '<dt>Turnos</dt><dd>' + bkDates().map((x) => U.fmtDateShort(x)).join(', ') + '</dd>' : '') +
        (balance > 0 ? '<dt>Saldo</dt><dd>' + U.money(balance) + ' ' + (bkDates().length > 1 ? 'antes de cada turno' : 'antes del turno') + '</dd>' : '') +
        '<dt>Medio</dt><dd>' + (bk.method === 'mp' ? 'Mercado Pago' : 'Transferencia · comprobante adjunto') + '</dd></dl>' +
        '<details class="policy"><summary>¿Y si tengo que cancelar?</summary><ul>' + S.policyLines().map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul></details>' +
        '<label class="check-card' + (bk.terms ? ' on' : '') + '"><input type="checkbox" id="bk-terms"' + (bk.terms ? ' checked' : '') + '>' +
        '<span>Acepto los <a href="#" data-action="show-terms">términos y condiciones</a>: dejo el box limpio y ordenado al terminar.</span></label>' +
        '<p class="form-error" hidden></p>' +
        '<button type="button" class="btn btn-primary btn-block btn-lg" data-bk="confirm"' + (bk.terms ? '' : ' disabled') + '>' +
        (bk.method === 'mp' ? UI.icon('lock', 18) + 'Pagar ' + U.money(amountNow()) : 'Enviar comprobante y reservar') + '</button>';
    }

    if (bk.step > 1) html += '<button type="button" class="back-link" data-bk="back">' + UI.icon('left', 16) + 'Volver</button>';

    host.innerHTML = '<div class="bk-step">' + html + '</div>';

    // Arrastrar y soltar el comprobante.
    const drop = host.querySelector('.drop');
    if (drop) {
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('over')));
      drop.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]); });
    }
  }

  function copyRow(label, value) {
    return '<div class="copy-row"><span><small>' + label + '</small><strong>' + esc(value) + '</strong></span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-copy="' + esc(value) + '" data-label="' + label + '">' + UI.icon('copy', 16) + 'Copiar</button></div>';
  }

  function readFile(file) {
    return new Promise((resolve) => {
      if (file.size > 1.5 * 1024 * 1024) return resolve({ name: file.name, dataUrl: null }); // en la demo no guardamos archivos grandes
      const fr = new FileReader();
      fr.onload = () => resolve({ name: file.name, dataUrl: fr.result });
      fr.onerror = () => resolve({ name: file.name, dataUrl: null });
      fr.readAsDataURL(file);
    });
  }
  async function setFile(file) {
    bk.receipt = await readFile(file);
    drawBk();
  }

  function onBkInput(e) {
    const t = e.target;
    if (t.id === 'bk-file' && t.files[0] && e.type === 'change') setFile(t.files[0]);
    if (t.id === 'bk-op') {
      bk.op = t.value;
      const btn = document.querySelector('[data-bk=next]');
      if (btn) btn.disabled = !(bk.receipt && bk.op.trim());
    }
    if (t.id === 'bk-terms' && e.type === 'change') {
      bk.terms = t.checked;
      t.closest('.check-card').classList.toggle('on', t.checked);
      document.querySelector('[data-bk=confirm]').disabled = !t.checked;
    }
  }

  function onBkClick(e) {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const done = () => UI.toast(copy.dataset.label + ' copiado');
      try {
        navigator.clipboard.writeText(copy.dataset.copy).then(done, () => selectText(copy));
      } catch (err) { selectText(copy); }
      return;
    }
    const el = e.target.closest('[data-bk]');
    if (!el) return;
    const k = el.dataset.bk;
    if (k === 'weeks') { bk.weeks = Number(el.dataset.v); return drawBk(); }
    if (k === 'payType') { bk.payType = el.dataset.v; bk.step = 2; return drawBk(); }
    if (k === 'method') {
      bk.method = el.dataset.v;
      if (bk.method === 'mp') bk.step = 3;
      return drawBk();
    }
    if (k === 'next') { bk.step = 3; return drawBk(); }
    if (k === 'back') { bk.step = Math.max(1, bk.step - 1); return drawBk(); }
    if (k === 'confirm') confirmBooking();
  }

  function selectText(btn) {
    const strong = btn.parentElement.querySelector('strong');
    const r = document.createRange();
    r.selectNodeContents(strong);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    UI.toast('Texto seleccionado: copialo con Ctrl+C');
  }

  function confirmBooking() {
    const data = {
      tenantId: App.currentUser().id, boxId: bk.boxId, date: bk.date, dates: bkDates(), start: bk.start, end: bk.end,
      payType: bk.payType, method: bk.method,
      receipt: bk.method === 'transfer' ? { name: bk.receipt.name, dataUrl: bk.receipt.dataUrl, op: bk.op.trim() } : null,
    };
    const fail = (msg) => {
      bk.step = 3;
      drawBk();
      const er = document.querySelector('#bk .form-error');
      er.textContent = msg;
      er.hidden = false;
    };
    const finish = () => {
      try { bk.count = S.book(data).length; } catch (ex) { return fail(ex.message); }
      bk.step = 'done';
      App.render();
      drawBk();
    };
    if (bk.method === 'mp') {
      bk.step = 'paying';
      drawBk();
      setTimeout(finish, 1300);
    } else finish();
  }

  App.actions['show-terms'] = function () {
    const s = S.state.settings;
    const terms = s.terms.split('\n').filter(Boolean);
    const html = '<ol class="terms">' + terms.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol>' +
      '<h3 class="sub">Cancelaciones</h3><ul class="terms">' + S.policyLines().map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>';
    // Se muestra encima de la reserva sin cerrarla.
    const host = document.createElement('div');
    host.className = 'modal-backdrop stacked';
    host.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-label="Términos y condiciones"><header class="modal-head"><h2>Términos y condiciones</h2>' +
      '<button class="icon-btn" data-close-top aria-label="Cerrar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="modal-body">' + html + '</div>' +
      '<footer class="modal-foot"><button class="btn btn-primary" data-close-top>Entendido</button></footer></div>';
    host.addEventListener('click', (e) => { if (e.target === host || e.target.closest('[data-close-top]')) host.remove(); });
    UI.layer().appendChild(host);
  };

  // ---------- Mis reservas ----------
  // Enlace para agregar el turno al Google Calendar del inquilino.
  function gcalUrl(r) {
    const stamp = (min) => r.date.replace(/-/g, '') + 'T' + U.minToStr(min).replace(':', '') + '00';
    const box = S.getBox(r.boxId);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent('Turno ' + box.name + ' · Consultorio Onzari') +
      '&dates=' + stamp(r.start) + '/' + stamp(r.end) +
      '&ctz=America/Argentina/Buenos_Aires' +
      '&details=' + encodeURIComponent('Reserva de ' + box.name + '. Recordá dejar el box limpio y ordenado al terminar.');
  }

  function reservationCard(r) {
    const box = S.getBox(r.boxId);
    const future = !U.isPast(r.date, r.start);
    const balance = r.total - r.paid;
    const active = S.isActive(r);
    const actions = [];
    if (future && r.status === 'confirmada' && balance > 0) actions.push('<button class="btn btn-primary btn-sm" data-action="pay-balance" data-id="' + r.id + '">Pagar saldo ' + U.money(balance) + '</button>');
    if (future && active) actions.push('<a class="btn btn-ghost btn-sm" href="' + gcalUrl(r) + '" target="_blank" rel="noopener">' + UI.icon('gcal', 16) + 'Agregar a Google Calendar</a>');
    if (future && active) actions.push('<button class="btn btn-ghost btn-sm" data-action="tenant-cancel" data-id="' + r.id + '">Cancelar</button>');
    const pct = Math.round((r.paid / r.total) * 100);
    const d = U.fromISO(r.date);
    return '<article class="res-card' + (active ? '' : ' faded') + '" style="--box: var(--box' + (S.state.boxes.indexOf(box) + 1) + ')">' +
      '<div class="res-date"><span>' + U.DAYS_SHORT[d.getDay()] + '</span><strong>' + d.getDate() + '</strong><span>' + U.monthName(d.getMonth()).slice(0, 3) + '</span></div>' +
      '<div class="res-info"><div class="res-top">' + (future && active ? '<span class="when">' + U.relDays(r.date) + '</span>' : '') + UI.badge(r.status) +
      (r.groupId ? '<span class="badge muted">Semanal</span>' : '') + '</div>' +
      '<h3><i class="box-dot"></i>' + esc(box.name) + ' · ' + U.shortRange(r.start, r.end) + '</h3>' +
      '<p class="muted small">' + UI.payLabel(r) + '</p>' +
      (active ? '<div class="paid"><div class="paid-bar"><i style="width:' + pct + '%"></i></div><span>' + U.money(r.paid) + ' de ' + U.money(r.total) + '</span></div>' : '') +
      (r.cancel ? '<p class="small muted">' + esc(r.cancel.rule) + ' Devolución: <strong>' + U.money(r.cancel.refund) + '</strong>.</p>' : '') +
      (actions.length ? '<div class="res-actions">' + actions.join('') + '</div>' : '') +
      '</div></article>';
  }

  function misReservas(ui, me) {
    const mine = S.state.reservations.filter((r) => r.tenantId === me.id);
    const upcoming = mine.filter((r) => !U.isPast(r.date, r.start) && S.isActive(r)).sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const rest = mine.filter((r) => !upcoming.includes(r)).sort((a, b) => b.date.localeCompare(a.date));
    return '<section class="page-head"><div><h1>Mis reservas</h1><p class="muted">' +
      (upcoming.length ? 'Tenés ' + upcoming.length + (upcoming.length === 1 ? ' turno próximo.' : ' turnos próximos.') : 'Todavía no tenés turnos próximos.') + '</p></div>' +
      '<button class="btn btn-primary" data-action="go" data-view="agenda">' + UI.icon('plus', 18) + 'Nueva reserva</button></section>' +
      (upcoming.length ? '<div class="res-list">' + upcoming.map(reservationCard).join('') + '</div>'
        : '<div class="empty-state">' + UI.icon('calendar', 32) + '<p>Elegí un horario libre en la agenda y reservalo en tres pasos.</p><button class="btn btn-primary" data-action="go" data-view="agenda">Ver horarios libres</button></div>') +
      (rest.length ? '<h2 class="section-title">Historial</h2><div class="res-list">' + rest.map(reservationCard).join('') + '</div>' : '');
  }

  App.actions['tenant-cancel'] = function (el) {
    const r = S.state.reservations.find((x) => x.id === el.dataset.id);
    const refund = S.refundFor(r);
    UI.confirm({
      title: 'Cancelar reserva',
      body: '<p><strong>' + esc(S.reservationText(r)) + '</strong></p><p class="muted">' + esc(refund.rule) + '</p>' +
        '<div class="refund-box"><span>Te devolvemos</span><strong>' + U.money(refund.amount) + '</strong></div>',
      okLabel: 'Sí, cancelar',
      cancelLabel: 'No, mantener',
      danger: true,
      onOk: () => { S.cancelReservation(r.id, false); UI.toast('Reserva cancelada. Te mandamos el detalle por mail.'); App.render(); },
    });
  };

  App.actions['pay-balance'] = function (el) {
    const r = S.state.reservations.find((x) => x.id === el.dataset.id);
    const amount = r.total - r.paid;
    const m = UI.openModal({
      title: 'Pagar saldo',
      body: '<div class="mp-sim"><span class="sim-tag">Simulación de Mercado Pago</span><p class="muted">' + esc(S.reservationText(r)) + '</p>' +
        '<p class="mp-amount">' + U.money(amount) + '</p></div>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cancelar</button><button class="btn btn-primary" id="mp-pay">' + UI.icon('lock', 18) + 'Pagar ' + U.money(amount) + '</button>',
    });
    m.querySelector('#mp-pay').addEventListener('click', () => {
      m.querySelector('.modal-body').innerHTML = '<div class="paying"><div class="spinner" aria-hidden="true"></div><p><strong>Procesando el pago…</strong></p></div>';
      m.querySelector('.modal-foot').remove();
      setTimeout(() => {
        S.payBalance(r.id, false);
        App.render();
        m.querySelector('.modal-body').innerHTML = '<div class="done">' + UI.successMark('ok') + '<h3>¡Saldo pagado!</h3><p>Ya está todo abonado.</p>' +
          '<div class="done-actions"><button class="btn btn-primary" data-action="close-modal">Listo</button></div></div>';
      }, 1100);
    });
  };

  // ---------- Reglamento ----------
  function info() {
    const s = S.state.settings;
    const days = s.openDays.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => U.DAYS[d]).join(', ');
    return '<section class="page-head"><div><h1>Boxes y reglamento</h1><p class="muted">Lo que tenés que saber antes de reservar.</p></div></section>' +
      '<div class="info-grid">' + S.state.boxes.map((b, i) => '<article class="info-box" style="--box: var(--box' + (i + 1) + ')"><h3><i class="box-dot"></i>' + esc(b.name) + '</h3><p>' + esc(b.desc) + '</p></article>').join('') + '</div>' +
      '<div class="facts">' +
      '<div><small>Días</small><strong>' + esc(days) + '</strong></div>' +
      '<div><small>Horario</small><strong>' + U.minToStr(s.openMin) + ' a ' + U.minToStr(s.closeMin) + ' h</strong></div>' +
      '<div><small>Turno</small><strong>' + s.slotHours + ' h · ' + U.money(s.pricePerHour * s.slotHours) + '</strong></div>' +
      '<div><small>Seña</small><strong>' + s.depositPct + '%</strong></div></div>' +
      '<article class="prose"><h2>Términos y condiciones</h2><ol>' + s.terms.split('\n').filter(Boolean).map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol>' +
      '<h2>Cancelaciones</h2><ul>' + S.policyLines().map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
      '<p class="muted small">A veces se publican horarios extra más cortos: aparecen en la agenda con la etiqueta "Extra".</p></article>';
  }

  App.tenantViews = {
    nav: [['agenda', 'Reservar', 'calendar'], ['mis-reservas', 'Mis reservas', 'list'], ['info', 'Reglamento', 'book']],
    agenda, 'mis-reservas': misReservas, info,
  };
})(window.App);
