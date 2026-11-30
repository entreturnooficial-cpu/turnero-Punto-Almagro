/* Panel de la administradora: agenda completa, pagos, inquilinos, resumen y ajustes. */
(function (App) {
  const U = App.util;
  const S = App.store;
  const UI = App.ui;
  const esc = U.esc;

  // ---------- Agenda ----------
  function slotHtml(it, box, date, pos) {
    const cls = 'slot' + (pos.compact ? ' compact' : '');
    const st = ' style="' + pos.style + '"';
    const time = '<span class="slot-time">' + U.shortRange(it.start, it.end) + '</span>';
    const data = ' data-box="' + box.id + '" data-date="' + date + '" data-start="' + it.start + '" data-end="' + it.end + '"';
    if (it.kind === 'reserva') {
      const r = it.ref;
      const t = S.getUser(r.tenantId);
      const pending = r.status === 'pendiente';
      return '<button class="' + cls + ' slot-res' + (pending ? ' is-pending' : '') + '"' + st + ' data-action="res-detail" data-id="' + r.id + '">' + time +
        '<span class="slot-label">' + esc(t.name) + '</span><span class="slot-sub">' + esc(t.profession) + '</span>' +
        (pending ? '<span class="tag warn">Verificar pago</span>' : (r.paid < r.total ? '<span class="tag">Saldo ' + U.money(r.total - r.paid) + '</span>' : '')) +
        '</button>';
    }
    if (it.kind === 'bloqueo') {
      return '<button class="' + cls + ' slot-block"' + st + ' data-action="block-detail" data-id="' + it.ref.id + '">' + time + '<span class="slot-label">Uso propio</span>' +
        (it.ref.note ? '<span class="slot-sub">' + esc(it.ref.note) + '</span>' : '') + '</button>';
    }
    if (it.kind === 'hueco') {
      return '<button class="' + cls + ' slot-gap"' + st + ' data-action="publish-gap"' + data + '>' + time +
        '<span class="slot-cta">' + UI.icon('plus', 16) + 'Publicar</span></button>';
    }
    if (it.past) return '<div class="' + cls + ' slot-past"' + st + '>' + time + '</div>';
    return '<button class="' + cls + ' slot-free"' + st + ' data-action="admin-free"' + data + (it.extra ? ' data-window="' + it.ref.id + '"' : '') + '>' + time +
      '<span class="slot-label">Libre</span>' + (it.extra ? '<span class="tag">Extra</span>' : '') + '</button>';
  }

  function agenda(ui) {
    const st = S.stats();
    const alerts = [];
    if (st.toVerify.length) alerts.push('<button class="alert-chip warn" data-action="go" data-view="pagos">' + UI.icon('wallet', 18) + st.toVerify.length + (st.toVerify.length === 1 ? ' transferencia para verificar' : ' transferencias para verificar') + UI.icon('right', 16) + '</button>');
    if (st.pendingUsers.length) alerts.push('<button class="alert-chip" data-action="go" data-view="inquilinos">' + UI.icon('users', 18) + st.pendingUsers.length + (st.pendingUsers.length === 1 ? ' solicitud nueva' : ' solicitudes nuevas') + UI.icon('right', 16) + '</button>');
    return '<section class="page-head"><div><p class="eyebrow">Hola, Yanina</p><h1>Agenda de boxes</h1>' +
      '<p class="muted">Tocá cualquier bloque para ver o cambiar. Los inquilinos solo ven "Ocupado".</p></div>' +
      '<div class="head-actions"><button class="btn btn-ghost" data-action="block-form">' + UI.icon('lock', 18) + 'Lo uso yo</button>' +
      '<button class="btn btn-primary" data-action="window-form">' + UI.icon('plus', 18) + 'Publicar horario</button></div></section>' +
      '<div class="agenda-bar">' + (alerts.length ? '<div class="alerts">' + alerts.join('') + '</div>' : '<span></span>') +
      '<div class="seg" role="group" aria-label="Vista"><button class="' + (ui.adminMode !== 'semana' ? 'on' : '') + '" data-action="admin-mode" data-mode="dia" aria-pressed="' + (ui.adminMode !== 'semana') + '">Día</button>' +
      '<button class="' + (ui.adminMode === 'semana' ? 'on' : '') + '" data-action="admin-mode" data-mode="semana" aria-pressed="' + (ui.adminMode === 'semana') + '">Semana</button></div></div>' +
      (ui.adminMode === 'semana' ? UI.weekView(ui, weekChip) : UI.calendar(ui, 'admin', slotHtml)) +
      UI.legend([['free', 'Libre'], ['res', 'Reservado'], ['pending', 'Pago por verificar'], ['block', 'Uso propio'], ['gap', 'Sin publicar']]);
  }

  // Fichas de la vista semanal: mismas acciones que en la vista por día.
  function weekChip(it, box, date) {
    const t = U.shortRange(it.start, it.end);
    const data = ' data-box="' + box.id + '" data-date="' + date + '" data-start="' + it.start + '" data-end="' + it.end + '"';
    if (it.kind === 'reserva') {
      const r = it.ref;
      return '<button class="chip chip-res' + (r.status === 'pendiente' ? ' is-pending' : '') + '" data-action="res-detail" data-id="' + r.id + '"><b>' + t + '</b>' + esc(S.getUser(r.tenantId).name.split(' ')[0]) + '</button>';
    }
    if (it.kind === 'bloqueo') return '<button class="chip chip-block" data-action="block-detail" data-id="' + it.ref.id + '"><b>' + t + '</b>Vos</button>';
    if (it.kind === 'hueco') return '<button class="chip chip-gap" data-action="publish-gap"' + data + '><b>' + t + '</b>Publicar</button>';
    if (it.past) return '<span class="chip chip-past"><b>' + t + '</b></span>';
    return '<button class="chip chip-free" data-action="admin-free"' + data + (it.extra ? ' data-window="' + it.ref.id + '"' : '') + '><b>' + t + '</b>Libre</button>';
  }

  App.actions['admin-mode'] = function (el) {
    App.uiState().adminMode = el.dataset.mode;
    App.render();
  };
  App.actions['open-day'] = function (el) {
    App.uiState().adminMode = 'dia';
    App.goToDay(el.dataset.date);
  };

  App.actions['block-detail'] = function (el) {
    const b = S.state.blocks.find((x) => x.id === el.dataset.id);
    UI.openModal({
      title: 'Uso propio · ' + esc(S.getBox(b.boxId).name),
      body: '<p>' + U.fmtDate(b.date) + ' · ' + U.range(b.start, b.end) + '</p>' + (b.note ? '<p class="muted">' + esc(b.note) + '</p>' : '') +
        '<p class="muted small">Para los inquilinos figura como "Ocupado".</p>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cerrar</button><button class="btn btn-primary" data-action="unblock" data-id="' + b.id + '">Liberar horario</button>',
    });
  };

  function boxOptions(selected) {
    return S.state.boxes.map((b) => '<option value="' + b.id + '"' + (b.id === selected ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('');
  }
  function rangeForm(id, intro, v) {
    return '<form id="' + id + '" class="stack" novalidate><p class="muted">' + intro + '</p>' +
      '<div class="grid-2"><label class="field"><span>Box</span><select name="boxId">' + boxOptions(v.boxId) + '</select></label>' +
      '<label class="field"><span>Día</span><input type="date" name="date" value="' + v.date + '" required></label>' +
      '<label class="field"><span>Desde</span><input type="time" name="start" step="1800" value="' + v.start + '" required></label>' +
      '<label class="field"><span>Hasta</span><input type="time" name="end" step="1800" value="' + v.end + '" required></label></div>' +
      (id === 'block-form' ? '<label class="field"><span>Nota (solo la ves vos)</span><input type="text" name="note" placeholder="Ej.: pacientes propios"></label>' : '') +
      '<p class="form-error" hidden></p></form>';
  }
  function readRange(form) {
    return { boxId: form.boxId.value, date: form.date.value, start: U.strToMin(form.start.value), end: U.strToMin(form.end.value) };
  }

  App.actions['block-form'] = function (el) {
    const ui = App.uiState();
    const v = { boxId: (el && el.dataset.box) || 'b1', date: (el && el.dataset.date) || ui.day,
      start: el && el.dataset.start ? U.minToStr(Number(el.dataset.start)) : '08:00',
      end: el && el.dataset.end ? U.minToStr(Number(el.dataset.end)) : '12:00' };
    UI.openModal({
      title: 'Bloquear horario',
      body: rangeForm('block-form', 'Marcá cuándo usás vos el box. Para los inquilinos va a figurar como "Ocupado".', v),
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cancelar</button><button class="btn btn-primary" type="submit" form="block-form">Bloquear</button>',
    });
  };
  App.forms['block-form'] = function (form) {
    const b = readRange(form);
    b.note = form.note.value.trim();
    let res;
    try { res = S.addBlock(b); } catch (e) { return showErr(form, e.message); }
    App.goToDay(b.date);
    const undo = () => { S.removeBlock(res.block.id); res.removed.forEach((w) => S.state.windows.push(w)); S.save(); App.render(); UI.toast('Listo, se deshizo el bloqueo.'); };
    const gaps = S.freeGaps(b.boxId, b.date);
    if (!gaps.length) { UI.closeModal(); UI.toast('Horario bloqueado.', 'ok', undo); return; }
    // Ofrecer publicar los ratos que quedaron libres.
    UI.openModal({
      title: 'Horario bloqueado',
      body: '<p>Te quedaron estos ratos libres en el <strong>' + esc(S.getBox(b.boxId).name) + '</strong> el ' + U.fmtDate(b.date) + '. ¿Querés publicarlos para que alguien los pueda reservar?</p>' +
        '<div class="gap-list">' + gaps.map((g) => '<div class="gap-row"><span>' + U.range(g.start, g.end) + ' · ' + U.hoursLabel(g.end - g.start) + ' · ' + U.money(S.quote(g.start, g.end).total) + '</span>' +
          '<button class="btn btn-sm btn-primary" data-action="publish-gap" data-keep="1" data-box="' + b.boxId + '" data-date="' + b.date + '" data-start="' + g.start + '" data-end="' + g.end + '">Publicar</button></div>').join('') + '</div>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Ahora no</button>',
    });
  };

  App.actions['window-form'] = function () {
    const ui = App.uiState();
    UI.openModal({
      title: 'Publicar horario libre',
      body: rangeForm('window-form', 'Usalo para ofrecer un rato que no coincide con los turnos fijos (por ejemplo, 2 horas que te quedaron libres).', { boxId: 'b1', date: ui.day, start: '14:00', end: '16:00' }),
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cancelar</button><button class="btn btn-primary" type="submit" form="window-form">Publicar</button>',
    });
  };
  App.forms['window-form'] = function (form) {
    const w = readRange(form);
    let win;
    try { win = S.addWindow(w); } catch (e) { return showErr(form, e.message); }
    UI.closeModal();
    App.goToDay(w.date);
    UI.toast('Horario publicado: ' + U.range(w.start, w.end) + '.', 'ok', () => { S.removeWindow(win.id); App.render(); });
  };

  App.actions['publish-gap'] = function (el) {
    const w = { boxId: el.dataset.box, date: el.dataset.date, start: Number(el.dataset.start), end: Number(el.dataset.end) };
    let win;
    try { win = S.addWindow(w); } catch (e) { UI.toast(e.message, 'error'); return; }
    UI.toast('Publicado: ' + U.range(w.start, w.end) + '. Ya se puede reservar.', 'ok', () => { S.removeWindow(win.id); App.render(); });
    if (el.dataset.keep) {
      el.closest('.gap-row').innerHTML = '<span>' + U.range(w.start, w.end) + '</span><span class="badge ok">Publicado</span>';
    }
    App.render();
  };

  App.actions.unblock = function (el) {
    const b = S.removeBlock(el.dataset.id);
    UI.closeModal();
    UI.toast('Horario liberado: ya se puede reservar.', 'ok', () => { S.restoreBlock(b); App.render(); });
    App.render();
  };

  App.actions['admin-free'] = function (el) {
    const { box, date, window: win } = el.dataset;
    const start = Number(el.dataset.start);
    const end = Number(el.dataset.end);
    const data = ' data-box="' + box + '" data-date="' + date + '" data-start="' + start + '" data-end="' + end + '"';
    UI.openModal({
      title: S.getBox(box).name + ' · ' + U.range(start, end),
      body: '<p>' + U.fmtDate(date) + ' · Libre' + (win ? ' (horario extra publicado por vos)' : '') + '. ¿Qué querés hacer?</p>' +
        '<div class="action-list">' +
        '<button class="action-item" data-action="admin-book-form"' + data + '>' + UI.icon('users', 22) + '<span><strong>Reservar para un inquilino</strong><small>Por ejemplo, alguien que te pagó en efectivo o te escribió</small></span></button>' +
        '<button class="action-item" data-action="block-form"' + data + '>' + UI.icon('lock', 22) + '<span><strong>Lo uso yo</strong><small>Para los inquilinos figura como "Ocupado"</small></span></button>' +
        (win ? '<button class="action-item" id="rm-win">' + UI.icon('refresh', 22) + '<span><strong>Quitar publicación</strong><small>Este horario extra deja de ofrecerse</small></span></button>' : '') +
        '</div>',
      onMount: (m) => {
        const rm = m.querySelector('#rm-win');
        if (rm) rm.addEventListener('click', () => { S.removeWindow(win); UI.closeModal(); UI.toast('Publicación quitada.'); App.render(); });
      },
    });
  };

  App.actions['admin-book-form'] = function (el) {
    const d = el.dataset;
    const start = Number(d.start);
    const end = Number(d.end);
    const q = S.quote(start, end);
    const ten = S.tenants().filter((u) => u.status === 'aprobado');
    UI.openModal({
      title: 'Reservar para un inquilino',
      body: '<form id="admin-book" class="stack" novalidate>' +
        '<input type="hidden" name="boxId" value="' + d.box + '"><input type="hidden" name="date" value="' + d.date + '">' +
        '<input type="hidden" name="start" value="' + start + '"><input type="hidden" name="end" value="' + end + '">' +
        '<p class="muted">' + esc(S.getBox(d.box).name) + ' · ' + U.fmtDate(d.date) + ' · ' + U.range(start, end) + ' · <strong>' + U.money(q.total) + '</strong></p>' +
        '<label class="field"><span>Inquilino</span><select name="tenantId" id="ab-tenant">' + ten.map((u) => '<option value="' + u.id + '">' + esc(u.name) + ' · ' + esc(u.profession) + '</option>').join('') + '</select></label>' +
        '<div class="field"><span>¿Qué cobraste?</span><div class="seg wide" role="radiogroup">' +
        [['total', 'Todo · ' + U.money(q.total)], ['sena', 'Seña · ' + U.money(q.deposit)], ['nada', 'Todavía nada']].map((o, i) =>
          '<label><input type="radio" name="charge" value="' + o[0] + '"' + (i === 0 ? ' checked' : '') + '><span>' + o[1] + '</span></label>').join('') + '</div></div>' +
        '<div class="field"><span>Medio</span><div class="seg wide" role="radiogroup">' +
        [['efectivo', 'Efectivo'], ['transfer', 'Transferencia']].map((o, i) =>
          '<label><input type="radio" name="method" value="' + o[0] + '"' + (i === 0 ? ' checked' : '') + '><span>' + o[1] + '</span></label>').join('') + '</div></div>' +
        '<p class="small muted">Al inquilino le llega un mail con la reserva.</p><p class="form-error" hidden></p></form>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cancelar</button><button class="btn btn-primary" type="submit" form="admin-book">Reservar</button>',
    });
  };
  App.forms['admin-book'] = function (form) {
    try {
      S.adminBook({
        tenantId: form.tenantId.value, boxId: form.boxId.value, date: form.date.value,
        start: Number(form.start.value), end: Number(form.end.value), charge: form.charge.value, method: form.method.value,
      });
    } catch (e) { return showErr(form, e.message); }
    UI.closeModal();
    UI.toast('Reserva cargada para ' + S.getUser(form.tenantId.value).name + '. Se le avisó por mail.');
    App.render();
  };

  // ---------- Detalle de reserva ----------
  function receiptHtml(r) {
    if (!r.receipt) return '';
    const rc = r.receipt;
    let preview = '<p class="muted small">Archivo: ' + esc(rc.name) + (rc.dataUrl ? '' : ' (en la demo no se guardan archivos de más de 1,5 MB)') + '</p>';
    if (rc.dataUrl && rc.dataUrl.startsWith('data:image')) preview = '<img class="receipt-img" src="' + rc.dataUrl + '" alt="Comprobante de ' + esc(S.getUser(r.tenantId).name) + '">';
    else if (rc.dataUrl) preview = '<a class="btn btn-ghost btn-sm" href="' + rc.dataUrl + '" download="' + esc(rc.name) + '">Descargar ' + esc(rc.name) + '</a>';
    return '<div class="receipt"><h3>Comprobante</h3><p class="small">N.º de operación: <strong>' + esc(rc.op) + '</strong></p>' + preview + '</div>';
  }

  App.actions['res-detail'] = function (el) {
    const r = S.state.reservations.find((x) => x.id === el.dataset.id);
    const t = S.getUser(r.tenantId);
    const future = !U.isPast(r.date, r.start);
    const balance = r.total - r.paid;
    const btns = [];
    if (r.status === 'pendiente') {
      btns.push('<button class="btn btn-ghost" data-action="verify" data-ok="0" data-id="' + r.id + '">Rechazar pago</button>');
      btns.push('<button class="btn btn-primary" data-action="verify" data-ok="1" data-id="' + r.id + '">Aprobar pago</button>');
    }
    if (r.status === 'confirmada' && balance > 0) btns.push('<button class="btn btn-ghost" data-action="register-balance" data-id="' + r.id + '">Registrar pago del saldo</button>');
    if (future && S.isActive(r)) btns.push('<button class="btn btn-danger-ghost" data-action="admin-cancel" data-id="' + r.id + '">Cancelar reserva</button>');
    UI.openModal({
      title: 'Reserva de ' + esc(t.name),
      body: '<dl class="details">' +
        '<dt>Turno</dt><dd>' + esc(S.reservationText(r)) + '</dd>' +
        '<dt>Profesional</dt><dd>' + esc(t.name) + ' · ' + esc(t.profession) + '</dd>' +
        '<dt>Contacto</dt><dd>' + esc(t.email) + ' · ' + esc(t.phone) + '</dd>' +
        '<dt>Pago</dt><dd>' + UI.payLabel(r) + '</dd>' +
        '<dt>Abonado</dt><dd>' + U.money(r.paid) + ' de ' + U.money(r.total) + (balance > 0 ? ' · saldo ' + U.money(balance) : '') + '</dd>' +
        '<dt>Estado</dt><dd>' + UI.badge(r.status) + '</dd></dl>' + receiptHtml(r),
      footer: btns.join('') || '<button class="btn btn-ghost" data-action="close-modal">Cerrar</button>',
      noFocus: true,
    });
  };

  App.actions.verify = function (el) {
    const ok = el.dataset.ok === '1';
    const go = () => { S.verifyTransfer(el.dataset.id, ok); UI.closeModal(); UI.toast(ok ? 'Pago aprobado. Se avisó por mail.' : 'Pago rechazado. El horario se liberó.'); App.render(); };
    if (ok) return go();
    UI.confirm({ title: 'Rechazar pago', body: '<p>La reserva se cancela, el horario se libera y se le avisa por mail al inquilino.</p>', okLabel: 'Rechazar', danger: true, onOk: go });
  };

  App.actions['register-balance'] = function (el) {
    const r = S.state.reservations.find((x) => x.id === el.dataset.id);
    UI.confirm({
      title: 'Registrar pago del saldo',
      body: '<p>¿Confirmás que ' + esc(S.getUser(r.tenantId).name) + ' pagó el saldo de <strong>' + U.money(r.total - r.paid) + '</strong>?</p>',
      okLabel: 'Registrar',
      onOk: () => { S.payBalance(r.id, true); UI.toast('Saldo registrado.'); App.render(); },
    });
  };

  App.actions['admin-cancel'] = function (el) {
    const r = S.state.reservations.find((x) => x.id === el.dataset.id);
    UI.confirm({
      title: 'Cancelar reserva',
      body: '<p><strong>' + esc(S.reservationText(r)) + '</strong> de ' + esc(S.getUser(r.tenantId).name) + '.</p>' +
        '<p>Como la cancela la administración, se devuelve todo lo abonado (' + U.money(r.paid) + ') y se le avisa por mail.</p>',
      okLabel: 'Cancelar reserva',
      danger: true,
      onOk: () => { S.cancelReservation(r.id, true); UI.toast('Reserva cancelada.'); App.render(); },
    });
  };

  // ---------- Pagos ----------
  function pagos() {
    const st = S.stats();
    const row = (r, actions) => {
      const t = S.getUser(r.tenantId);
      return '<article class="list-row"><div><strong>' + esc(t.name) + '</strong><p class="muted small">' + esc(S.reservationText(r)) + '</p>' +
        '<p class="small">' + UI.payLabel(r) + '</p></div><div class="row-actions">' + actions + '</div></article>';
    };
    return '<section class="page-head"><div><h1>Pagos</h1><p class="muted">Transferencias para verificar, saldos y devoluciones.</p></div></section>' +
      '<h2 class="section-title">Transferencias por verificar <span class="count">' + st.toVerify.length + '</span></h2>' +
      (st.toVerify.length ? st.toVerify.map((r) => row(r,
        (r.receipt && r.receipt.dataUrl && r.receipt.dataUrl.startsWith('data:image') ? '<button class="thumb" data-action="res-detail" data-id="' + r.id + '" aria-label="Ver comprobante"><img src="' + r.receipt.dataUrl + '" alt=""></button>' : '') +
        '<span class="amount">' + U.money(r.paid) + '</span><button class="btn btn-ghost btn-sm" data-action="res-detail" data-id="' + r.id + '">Ver comprobante</button>' +
        '<button class="btn btn-primary btn-sm" data-action="verify" data-ok="1" data-id="' + r.id + '">Aprobar</button>')).join('')
        : '<p class="empty">' + UI.icon('check', 18) + 'No hay transferencias pendientes.</p>') +
      '<h2 class="section-title">Saldos pendientes <span class="count">' + st.balances.length + '</span></h2>' +
      (st.balances.length ? st.balances.map((r) => row(r,
        '<span class="amount">' + U.money(r.total - r.paid) + '</span><button class="btn btn-ghost btn-sm" data-action="register-balance" data-id="' + r.id + '">Registrar pago</button>')).join('')
        : '<p class="empty">No hay saldos pendientes.</p>') +
      '<h2 class="section-title">Devoluciones a realizar <span class="count">' + st.refunds.length + '</span></h2>' +
      (st.refunds.length ? st.refunds.map((r) => row(r, '<span class="amount">' + U.money(r.cancel.refund) + '</span>' +
        '<button class="btn btn-ghost btn-sm" data-action="refund-done" data-id="' + r.id + '">' + UI.icon('check', 16) + 'Ya la devolví</button>')).join('')
        : '<p class="empty">No hay devoluciones pendientes.</p>');
  }

  App.actions['refund-done'] = function (el) {
    const r = S.getRes(el.dataset.id);
    S.markRefunded(r.id);
    UI.toast('Devolución de ' + U.money(r.cancel.refund) + ' registrada. Se le avisó a ' + S.getUser(r.tenantId).name + '.');
    App.render();
  };

  // ---------- Inquilinos ----------
  function inquilinos() {
    const all = S.tenants();
    const pending = all.filter((u) => u.status === 'pendiente');
    const others = all.filter((u) => u.status !== 'pendiente');
    const count = (u) => S.state.reservations.filter((r) => r.tenantId === u.id && S.isActive(r)).length;
    return '<section class="page-head"><div><h1>Inquilinos</h1><p class="muted">Aprobá a quienes ya entrevistaste. Solo los aprobados pueden reservar.</p></div></section>' +
      '<h2 class="section-title">Solicitudes nuevas <span class="count">' + pending.length + '</span></h2>' +
      (pending.length ? pending.map((u) => '<article class="list-row"><div><strong>' + esc(u.name) + '</strong><p class="muted small">' + esc(u.profession) + ' · ' + esc(u.email) + ' · ' + esc(u.phone) + '</p></div>' +
        '<div class="row-actions"><button class="btn btn-ghost btn-sm" data-action="user-status" data-id="' + u.id + '" data-status="rechazado">Rechazar</button>' +
        '<button class="btn btn-primary btn-sm" data-action="user-status" data-id="' + u.id + '" data-status="aprobado">Aprobar</button></div></article>').join('')
        : '<p class="empty">No hay solicitudes nuevas.</p>') +
      '<h2 class="section-title">Todos</h2>' +
      '<div class="table-wrap"><table><thead><tr><th>Profesional</th><th>Contacto</th><th>Reservas activas</th><th>Estado</th><th></th></tr></thead><tbody>' +
      others.map((u) => '<tr><td><button class="link-btn plain" data-action="tenant-card" data-id="' + u.id + '"><strong>' + esc(u.name) + '</strong></button><br><span class="muted small">' + esc(u.profession) + '</span></td>' +
        '<td class="small">' + esc(u.email) + '<br>' + esc(u.phone) + '</td><td>' + count(u) + '</td><td>' + UI.badge(u.status) + '</td><td class="right">' +
        (u.status === 'aprobado' ? '<button class="link-btn" data-action="user-status" data-id="' + u.id + '" data-status="suspendido">Suspender</button>'
          : '<button class="link-btn" data-action="user-status" data-id="' + u.id + '" data-status="aprobado">Habilitar</button>') +
        '</td></tr>').join('') + '</tbody></table></div>';
  }

  App.actions['tenant-card'] = function (el) {
    const u = S.getUser(el.dataset.id);
    const sm = S.tenantSummary(u.id);
    UI.openModal({
      title: esc(u.name),
      body: '<div class="account"><span class="avatar big">' + esc(u.name.charAt(0)) + '</span><div><strong>' + esc(u.profession) + '</strong><p class="muted small">' + esc(u.email) + ' · ' + esc(u.phone) + '</p>' + UI.badge(u.status) + '</div></div>' +
        '<div class="mini-kpis"><div><small>Abonado en total</small><strong>' + U.money(sm.paid) + '</strong></div><div><small>Horas usadas</small><strong>' + sm.hours + ' h</strong></div><div><small>Cancelaciones</small><strong>' + sm.cancelled + '</strong></div></div>' +
        '<h3 class="sub">Próximos turnos</h3>' +
        (sm.upcoming.length ? '<ul class="next-list">' + sm.upcoming.map((r) => '<li><button class="link-btn plain" data-action="res-detail" data-id="' + r.id + '">' + U.fmtDateShort(r.date) + ' · ' + U.shortRange(r.start, r.end) + '</button><span>' + esc(S.getBox(r.boxId).name) + ' · ' + UI.badge(r.status) + '</span></li>').join('') + '</ul>'
          : '<p class="muted">No tiene turnos próximos.</p>'),
      footer: '<button class="btn btn-primary" data-action="close-modal">Listo</button>',
      noFocus: true,
    });
  };

  App.actions['user-status'] = function (el) {
    const u = S.getUser(el.dataset.id);
    const st = el.dataset.status;
    const labels = { aprobado: 'Se aprobó', rechazado: 'Se rechazó', suspendido: 'Se suspendió' };
    S.setUserStatus(u.id, st);
    UI.toast(labels[st] + ' la cuenta de ' + u.name + '. Se le avisó por mail.');
    App.render();
  };

  // ---------- Resumen ----------
  function resumen() {
    const st = S.stats();
    const max = Math.max(1, ...st.byBox.map((x) => x.income));
    const next = S.state.reservations
      .filter((r) => S.isActive(r) && !U.isPast(r.date, r.end) && r.date <= U.addDays(U.today(), 6))
      .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
    const kpi = (label, value, sub, view) => (view ? '<button class="kpi" data-action="go" data-view="' + view + '">' : '<div class="kpi">') +
      '<span>' + label + '</span><strong>' + value + '</strong>' + (sub ? '<small>' + sub + '</small>' : '') + (view ? '</button>' : '</div>');
    return '<section class="page-head"><div><h1>Resumen</h1><p class="muted">Cómo viene ' + st.monthLabel + '.</p></div>' +
      '<div class="head-actions"><button class="btn btn-ghost" data-action="reminders">' + UI.icon('bell', 18) + 'Enviar recordatorios de mañana</button>' +
      '<button class="btn btn-primary" data-action="propuesta">' + UI.icon('calc', 18) + 'Calcular ganancias</button></div></section>' +
      '<div class="kpis">' +
      kpi('Ingresos de ' + st.monthLabel, U.money(st.income), 'Pagos confirmados, sin devoluciones') +
      kpi('Reservas del mes', st.count) +
      kpi('Ocupación de esta semana', st.occupancy + '%', 'Horas reservadas sobre horas ofrecidas', 'agenda') +
      kpi('Para revisar', st.toVerify.length + st.pendingUsers.length, st.toVerify.length + (st.toVerify.length === 1 ? ' pago' : ' pagos') + ' · ' + st.pendingUsers.length + (st.pendingUsers.length === 1 ? ' solicitud' : ' solicitudes'), st.toVerify.length ? 'pagos' : (st.pendingUsers.length ? 'inquilinos' : null)) +
      '</div>' +
      '<div class="two-col"><article class="panel"><h2 class="card-title">Ingresos por box</h2>' +
      st.byBox.map((x, i) => '<div class="bar-row" style="--box: var(--box' + (i + 1) + ')"><span><i class="box-dot"></i>' + esc(x.box.name) + '</span><div class="bar"><i style="width:' + Math.round((x.income / max) * 100) + '%"></i></div><strong>' + U.money(x.income) + '</strong></div>').join('') +
      '</article><article class="panel"><h2 class="card-title">Próximos 7 días</h2>' +
      (next.length ? '<ul class="next-list">' + next.map((r) => '<li><button class="link-btn plain" data-action="res-detail" data-id="' + r.id + '">' + U.fmtDateShort(r.date) + ' · ' + U.shortRange(r.start, r.end) + '</button><span>' + esc(S.getBox(r.boxId).name) + ' · ' + esc(S.getUser(r.tenantId).name) + '</span></li>').join('') + '</ul>'
        : '<p class="muted">No hay reservas en los próximos días.</p>') +
      '</article></div>';
  }

  App.actions.reminders = function () {
    const n = S.sendReminders();
    UI.toast(n ? (n === 1 ? 'Se envió 1 recordatorio' : 'Se enviaron ' + n + ' recordatorios') + '. Miralos en "Mails".' : 'Mañana no hay turnos confirmados.', n ? 'ok' : 'info');
    App.render();
  };

  // ---------- Ajustes ----------
  function ajustes() {
    const s = S.state.settings;
    const dayChecks = [1, 2, 3, 4, 5, 6, 0].map((d) => '<label class="pill-check"><input type="checkbox" name="day" value="' + d + '"' + (s.openDays.includes(d) ? ' checked' : '') + '><span>' + U.DAYS_SHORT[d] + '</span></label>').join('');
    const durations = [1, 2, 3, 4, 6].map((h) => '<option value="' + h + '"' + (h === s.slotHours ? ' selected' : '') + '>' + h + (h === 1 ? ' hora' : ' horas') + '</option>').join('');
    return '<section class="page-head"><div><h1>Ajustes</h1><p class="muted">Los cambios se aplican enseguida en la agenda.</p></div></section>' +
      '<form id="settings-form" class="panel stack settings">' +
      '<h2 class="card-title">Turnos y horarios</h2><div class="grid-3">' +
      '<label class="field"><span>Duración de cada turno</span><select name="slotHours">' + durations + '</select></label>' +
      '<label class="field"><span>Abre</span><input type="time" name="open" step="1800" value="' + U.minToStr(s.openMin) + '"></label>' +
      '<label class="field"><span>Cierra</span><input type="time" name="close" step="1800" value="' + U.minToStr(s.closeMin) + '"></label></div>' +
      '<div class="field"><span>Días de atención</span><div class="pills">' + dayChecks + '</div></div>' +
      '<h2 class="card-title">Precios y pagos</h2><div class="grid-3">' +
      '<label class="field"><span>Precio por hora ($)</span><input type="number" name="price" min="0" step="500" value="' + s.pricePerHour + '"></label>' +
      '<label class="field"><span>Seña (%)</span><input type="number" name="deposit" min="0" max="100" step="5" value="' + s.depositPct + '"></label>' +
      '<label class="field"><span>Alias</span><input type="text" name="alias" value="' + esc(s.alias) + '"></label>' +
      '<label class="field"><span>CBU</span><input type="text" name="cbu" value="' + esc(s.cbu) + '"></label>' +
      '<label class="field"><span>Titular</span><input type="text" name="holder" value="' + esc(s.holder) + '"></label></div>' +
      '<h2 class="card-title">Cancelaciones</h2><div class="grid-3">' +
      '<label class="field"><span>Anticipación para devolución total (días)</span><input type="number" name="cancelDays" min="0" value="' + s.cancelDays + '"></label>' +
      '<label class="field"><span>Devolución si pagó el total y cancela tarde (%)</span><input type="number" name="lateRefund" min="0" max="100" step="5" value="' + s.lateRefundPct + '"></label></div>' +
      '<h2 class="card-title">Términos y condiciones</h2>' +
      '<label class="field"><span>Un punto por línea. Los inquilinos los aceptan al reservar.</span><textarea name="terms" rows="7">' + esc(s.terms) + '</textarea></label>' +
      '<h2 class="card-title">Boxes</h2><div class="grid-3">' +
      S.state.boxes.map((b) => '<label class="field"><span>' + esc(b.name) + '</span><textarea name="box-' + b.id + '" rows="3">' + esc(b.desc) + '</textarea></label>').join('') + '</div>' +
      '<p class="form-error" hidden></p>' +
      '<div class="form-actions"><button class="btn btn-primary" type="submit">Guardar cambios</button></div>' +
      '</form>';
  }

  App.forms['settings-form'] = function (form) {
    const open = U.strToMin(form.open.value);
    const close = U.strToMin(form.close.value);
    const slotHours = Number(form.slotHours.value);
    if (close <= open) return showErr(form, 'La hora de cierre tiene que ser posterior a la de apertura.');
    if (close - open < slotHours * 60) return showErr(form, 'El horario de atención es más corto que un turno.');
    const days = Array.from(form.querySelectorAll('input[name=day]:checked')).map((i) => Number(i.value));
    S.state.boxes.forEach((b) => { b.desc = form['box-' + b.id].value.trim(); });
    S.updateSettings({
      slotHours, openMin: open, closeMin: close, openDays: days,
      pricePerHour: Math.max(0, Number(form.price.value) || 0),
      depositPct: Math.min(100, Math.max(0, Number(form.deposit.value) || 0)),
      alias: form.alias.value.trim(), cbu: form.cbu.value.trim(), holder: form.holder.value.trim(),
      cancelDays: Math.max(0, Number(form.cancelDays.value) || 0),
      lateRefundPct: Math.min(100, Math.max(0, Number(form.lateRefund.value) || 0)),
      terms: form.terms.value.trim(),
    });
    UI.toast('Cambios guardados.');
    App.render();
  };

  function showErr(form, msg) {
    const e = form.querySelector('.form-error');
    e.textContent = msg;
    e.hidden = false;
  }

  App.adminViews = {
    nav: [['agenda', 'Agenda', 'calendar'], ['pagos', 'Pagos', 'wallet'], ['inquilinos', 'Inquilinos', 'users'], ['resumen', 'Resumen', 'chart'], ['ajustes', 'Ajustes', 'sliders']],
    agenda, pagos, inquilinos, resumen, ajustes,
    badges: () => {
      const st = S.stats();
      return { pagos: st.toVerify.length, inquilinos: st.pendingUsers.length };
    },
  };
})(window.App);
