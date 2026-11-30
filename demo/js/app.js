/* Arranque de la app: sesión, navegación, ingreso/registro, notificaciones, mails simulados y gestos. */
(function (App) {
  const U = App.util;
  const S = App.store;
  const UI = App.ui;
  const esc = U.esc;
  const SESSION_KEY = 'turnero-onzari-sesion';
  const PHONE_KEY = 'turnero-onzari-vista-celular';

  const ui = {
    userId: null,
    view: 'agenda',
    weekStart: U.startOfWeek(U.today()),
    day: U.today(),
    authMode: 'demo',
    adminMode: 'dia',
  };
  try { ui.userId = localStorage.getItem(SESSION_KEY); } catch (e) { /* sin almacenamiento */ }

  const root = document.getElementById('app');
  const scrollTop = () => { root.scrollTop = 0; };
  App.currentUser = () => S.getUser(ui.userId);
  App.uiState = () => ui;
  App.goToDay = (date) => { ui.day = date; ui.weekStart = U.startOfWeek(date); App.render(); };

  // Primer día (desde hoy) con algún turno libre, para no abrir en un día lleno.
  function firstUsefulDay() {
    for (let i = 0; i < 14; i++) {
      const date = U.addDays(U.today(), i);
      if (S.state.boxes.some((b) => S.dayItems(b.id, date).some((it) => it.kind === 'libre' && !it.past))) return date;
    }
    return U.today();
  }

  function setSession(id) {
    ui.userId = id;
    ui.view = 'agenda';
    ui.day = firstUsefulDay();
    ui.weekStart = U.startOfWeek(ui.day);
    try { if (id) localStorage.setItem(SESSION_KEY, id); else localStorage.removeItem(SESSION_KEY); } catch (e) { /* nada */ }
  }

  // ---------- Render principal ----------
  let lastView = null;
  function render() {
    const me = App.currentUser();
    document.body.classList.toggle('logged', !!me);
    if (!me) root.innerHTML = authScreen();
    else if (me.role === 'tenant' && me.status !== 'aprobado') root.innerHTML = header(me, []) + '<main class="container">' + waitingScreen(me) + '</main>';
    else {
      const views = me.role === 'admin' ? App.adminViews : App.tenantViews;
      if (!views[ui.view]) ui.view = 'agenda';
      const badges = views.badges ? views.badges() : {};
      const changed = lastView !== ui.view;
      root.innerHTML = header(me, views.nav, badges) +
        '<main class="container' + (changed ? ' enter' : '') + '">' + views[ui.view](ui, me) + '</main>' + tabbar(views.nav, badges);
      lastView = ui.view;
    }
    renderDemoFab();
  }
  App.render = render;

  function brand() {
    return '<div class="brand"><span class="brand-mark" aria-hidden="true"><svg viewBox="0 0 32 32" width="32" height="32"><rect x="3" y="5" width="7.5" height="22" rx="3"/><rect x="12.25" y="11" width="7.5" height="16" rx="3"/><rect x="21.5" y="8" width="7.5" height="19" rx="3"/></svg></span>' +
      '<div><strong>Consultorio Onzari</strong><small>Alquiler de boxes</small></div></div>';
  }

  function header(me, nav, badges) {
    const unread = S.notifsFor(me.id).filter((n) => !n.read).length;
    return '<header class="topbar"><div class="topbar-inner">' + brand() +
      '<nav class="nav" aria-label="Secciones">' + nav.map((n) =>
        '<button class="nav-btn' + (ui.view === n[0] ? ' active' : '') + '" data-action="go" data-view="' + n[0] + '"' + (ui.view === n[0] ? ' aria-current="page"' : '') + '>' + UI.icon(n[2], 18) + n[1] +
        (badges && badges[n[0]] ? '<span class="nav-count">' + badges[n[0]] + '</span>' : '') + '</button>').join('') + '</nav>' +
      '<div class="user-area">' +
      '<button class="icon-btn bell" data-action="notifs" aria-label="Notificaciones' + (unread ? ' (' + unread + ' sin leer)' : '') + '">' + UI.icon('bell') +
      (unread ? '<span class="dot">' + unread + '</span>' : '') + '</button>' +
      '<button class="user-chip" data-action="account" aria-label="Tu cuenta"><span class="avatar">' + esc(me.name.charAt(0)) + '</span>' +
      '<span class="user-name"><strong>' + esc(me.name.split(' ')[0]) + '</strong><small>' + (me.role === 'admin' ? 'Administradora' : 'Inquilino/a') + '</small></span></button>' +
      '</div></div></header>';
  }

  function tabbar(nav, badges) {
    return '<nav class="tabbar" aria-label="Secciones">' + nav.map((n) =>
      '<button class="tab' + (ui.view === n[0] ? ' active' : '') + '" data-action="go" data-view="' + n[0] + '"' + (ui.view === n[0] ? ' aria-current="page"' : '') + '>' +
      '<span class="tab-ico">' + UI.icon(n[2], 22) + (badges && badges[n[0]] ? '<span class="nav-count">' + badges[n[0]] + '</span>' : '') + '</span>' + n[1] + '</button>').join('') + '</nav>';
  }

  // ---------- Ingreso / registro ----------
  const DEMO = [
    ['yanina@demo.com', 'Yanina Onzari', 'Administradora', 'Ve toda la agenda, verifica pagos y aprueba inquilinos'],
    ['laura@demo.com', 'Laura Gómez', 'Kinesióloga', 'Inquilina aprobada: reserva y paga'],
    ['martin@demo.com', 'Martín Ruiz', 'Nutricionista', 'Inquilino aprobado: reserva y paga'],
    ['carolina@demo.com', 'Carolina Díaz', 'Podóloga', 'Pidió acceso y espera la aprobación'],
  ];

  function heroPreview() {
    // Ilustración de la agenda: tres columnas con bloques, como se ve adentro.
    const col = (blocks) => '<div class="hp-col">' + blocks.map((b) => '<span class="hp-b ' + b[0] + '" style="top:' + b[1] + '%;height:' + b[2] + '%">' + (b[3] || '') + '</span>').join('') + '</div>';
    return '<div class="hero-preview" aria-hidden="true"><div class="hp-head"><span>Box 1</span><span>Box 2</span><span>Box 3</span></div><div class="hp-grid">' +
      col([['busy', 1, 31, 'Ocupado'], ['free', 34, 31, '$40.000'], ['free', 67, 31, '$40.000']]) +
      col([['free', 1, 31, '$40.000'], ['mine', 34, 31, 'Tu turno'], ['busy', 67, 31, 'Ocupado']]) +
      col([['free', 1, 31, '$40.000'], ['free', 34, 15, 'Extra'], ['busy', 67, 31, 'Ocupado']]) +
      '</div></div>';
  }

  function authScreen() {
    let panel;
    if (ui.authMode === 'demo') {
      panel = '<h2>Probá la demo</h2><p class="muted">Elegí con quién entrar. No hace falta contraseña.</p>' +
        '<div class="demo-list">' + DEMO.map((d, i) => '<button class="demo-user" data-action="demo-login" data-email="' + d[0] + '" style="--i:' + i + '">' +
          '<span class="avatar' + (i === 0 ? ' admin' : '') + '">' + d[1].charAt(0) + '</span><span class="demo-text"><strong>' + d[1] + ' <em>' + d[2] + '</em></strong><small>' + d[3] + '</small></span>' + UI.icon('right', 18) + '</button>').join('') + '</div>' +
        '<div class="auth-links"><button class="link-btn" data-action="auth-mode" data-mode="login">Ingresar con mail</button>' +
        '<button class="link-btn" data-action="auth-mode" data-mode="register">Pedir acceso como profesional</button></div>';
    } else if (ui.authMode === 'login') {
      panel = '<h2>Ingresar</h2><form id="login-form" class="stack" novalidate>' +
        '<label class="field"><span>Mail</span><input type="email" id="login-email" name="email" autocomplete="username" required></label>' +
        '<label class="field"><span>Contraseña</span><input type="password" id="login-pass" name="password" autocomplete="current-password" required></label>' +
        '<p class="form-error" hidden></p><button class="btn btn-primary btn-block btn-lg" type="submit">Ingresar</button></form>' +
        '<p class="small muted center">Usuarios de prueba: yanina@demo.com, laura@demo.com… · contraseña <code>demo</code></p>' +
        '<div class="auth-links"><button class="link-btn" data-action="auth-mode" data-mode="demo">' + UI.icon('left', 16) + 'Volver</button></div>';
    } else {
      panel = '<h2>Pedir acceso</h2><form id="register-form" class="stack" novalidate>' +
        '<p class="muted small">La Dra. Onzari te va a contactar para una entrevista. Cuando apruebe tu cuenta, vas a poder reservar.</p>' +
        '<label class="field"><span>Nombre y apellido</span><input type="text" id="reg-name" name="name" autocomplete="name" required></label>' +
        '<label class="field"><span>Profesión o especialidad</span><input type="text" id="reg-prof" name="profession" required></label>' +
        '<div class="grid-2"><label class="field"><span>Mail</span><input type="email" id="reg-email" name="email" autocomplete="email" required></label>' +
        '<label class="field"><span>Teléfono</span><input type="tel" id="reg-phone" name="phone" autocomplete="tel" required></label></div>' +
        '<label class="field"><span>Contraseña</span><input type="password" id="reg-pass" name="password" autocomplete="new-password" minlength="4" required></label>' +
        '<p class="form-error" hidden></p><button class="btn btn-primary btn-block btn-lg" type="submit">Enviar solicitud</button></form>' +
        '<div class="auth-links"><button class="link-btn" data-action="auth-mode" data-mode="demo">' + UI.icon('left', 16) + 'Volver</button></div>';
    }
    return '<div class="auth">' +
      '<section class="auth-hero"><div class="auth-hero-inner">' + brand() +
      '<h1>Tu box en el consultorio, reservado en tres toques.</h1>' +
      '<p class="hero-sub">3 boxes equipados. Ves solo los horarios libres, pagás online y te llega la confirmación por mail.</p>' +
      heroPreview() +
      '<button class="hero-calc" data-action="propuesta">' + UI.icon('calc', 20) + '<span><strong>¿Cuánto pueden dejar los boxes por mes?</strong><small>Abrí la calculadora de ganancias</small></span>' + UI.icon('right', 18) + '</button>' +
      '</div></section>' +
      '<section class="auth-panel"><div class="auth-card">' + panel +
      '<button class="link-btn reset" data-action="reset-demo">Reiniciar datos de la demo</button></div></section></div>';
  }

  function waitingScreen(me) {
    const msg = {
      pendiente: ['Tu solicitud está en revisión', 'La Dra. Onzari se va a comunicar con vos para coordinar una entrevista. Cuando apruebe tu cuenta, te avisamos por mail y vas a poder reservar.'],
      rechazado: ['Tu solicitud no fue aprobada', 'Por el momento no podés reservar boxes. Ante cualquier duda, comunicate con la administración.'],
      suspendido: ['Tu cuenta está suspendida', 'No podés hacer nuevas reservas. Comunicate con la administración para más información.'],
    }[me.status];
    return '<div class="waiting">' + UI.successMark('warn') + '<h1>' + msg[0] + '</h1><p>' + msg[1] + '</p>' +
      (me.status === 'pendiente' ? '<div class="try-tip">' + UI.icon('sparkle', 18) + '<span>Para probarlo: salí, entrá como Yanina, aprobá a ' + esc(me.name) + ' en "Inquilinos" y volvé a entrar con esta cuenta.</span></div>' : '') +
      '<button class="btn btn-ghost" data-action="logout">' + UI.icon('logout', 18) + 'Salir</button></div>';
  }

  App.forms['login-form'] = function (form) {
    try {
      const u = S.login(form.email.value, form.password.value);
      setSession(u.id);
      render();
    } catch (e) {
      const er = form.querySelector('.form-error');
      er.textContent = e.message;
      er.hidden = false;
    }
  };
  App.forms['register-form'] = function (form) {
    const er = form.querySelector('.form-error');
    const fields = ['name', 'profession', 'email', 'phone', 'password'];
    const missing = fields.find((f) => !form[f].value.trim());
    const fail = (m) => { er.textContent = m; er.hidden = false; };
    if (missing) return fail('Completá todos los datos.');
    if (!/^\S+@\S+\.\S+$/.test(form.email.value.trim())) return fail('Revisá el mail: parece incompleto.');
    if (form.password.value.length < 4) return fail('La contraseña tiene que tener al menos 4 caracteres.');
    try {
      const u = S.register({ name: form.name.value, profession: form.profession.value, email: form.email.value, phone: form.phone.value, password: form.password.value });
      setSession(u.id);
      ui.authMode = 'demo';
      render();
    } catch (e) { fail(e.message); }
  };

  // ---------- Cuenta y notificaciones ----------
  App.actions.account = function () {
    const me = App.currentUser();
    UI.openModal({
      title: 'Tu cuenta',
      body: '<div class="account"><span class="avatar big">' + esc(me.name.charAt(0)) + '</span><div><strong>' + esc(me.name) + '</strong><p class="muted small">' + esc(me.email) + ' · ' + (me.role === 'admin' ? 'Administradora' : esc(me.profession)) + '</p></div></div>',
      footer: '<button class="btn btn-ghost" data-action="reset-demo">Reiniciar demo</button><button class="btn btn-primary" data-action="logout">' + UI.icon('logout', 18) + 'Salir</button>',
      noFocus: true,
    });
  };

  App.actions.notifs = function () {
    const me = App.currentUser();
    const list = S.notifsFor(me.id);
    UI.openModal({
      title: 'Notificaciones',
      body: list.length ? '<ul class="notif-list">' + list.map((n) => '<li class="' + (n.read ? '' : 'unread') + '"><span>' + esc(n.text) + '</span><small>' + U.fmtStamp(n.at) + '</small></li>').join('') + '</ul>'
        : '<div class="empty-state small">' + UI.icon('bell', 28) + '<p>No tenés notificaciones.</p></div>',
      footer: '<button class="btn btn-ghost" data-action="open-mails" data-filter="' + me.id + '">' + UI.icon('mail', 18) + 'Ver mis mails</button><button class="btn btn-primary" data-action="close-modal">Listo</button>',
      noFocus: true,
    });
    S.markNotifsRead(me.id);
    document.querySelectorAll('.bell .dot').forEach((d) => d.remove());
  };

  // ---------- Panel de presentación (no forma parte de la página real) ----------
  const TOUR = [
    ['reserva_mp', 'Reservá un turno y pagalo con Mercado Pago', 'laura@demo.com', 'agenda'],
    ['reserva_transfer', 'Reservá otro pagando con transferencia', 'laura@demo.com', 'agenda'],
    ['mails', 'Mirá los mails que le llegan a cada uno', null, 'mails'],
    ['aprobar_pago', 'Como Yanina, aprobá esa transferencia', 'yanina@demo.com', 'pagos'],
    ['bloqueo', 'Bloqueá un horario tuyo ("Lo uso yo")', 'yanina@demo.com', 'agenda'],
    ['publicar', 'Publicá el rato libre que te quedó', 'yanina@demo.com', 'agenda'],
    ['aprobar_inquilino', 'Aprobá a Carolina después de la entrevista', 'yanina@demo.com', 'inquilinos'],
    ['propuesta', 'Calculá cuánto pueden dejar los boxes', null, 'propuesta'],
  ];
  const DEMO_USERS = [
    ['yanina@demo.com', 'Yanina', 'Administradora'],
    ['laura@demo.com', 'Laura', 'Inquilina'],
    ['martin@demo.com', 'Martín', 'Inquilino'],
    ['carolina@demo.com', 'Carolina', 'Sin aprobar'],
  ];

  let lastMailCount = null;
  function renderDemoFab() {
    let fab = document.getElementById('demo-fab');
    if (!fab) {
      fab = document.createElement('button');
      fab.id = 'demo-fab';
      fab.dataset.action = 'demo-panel';
      document.body.appendChild(fab);
    }
    const done = TOUR.filter((t) => S.state.tour[t[0]]).length;
    const n = S.state.emails.length;
    fab.innerHTML = UI.icon('play', 16) + '<span class="fab-text">Presentación</span><span class="fab-count">' + done + '/' + TOUR.length + '</span>';
    fab.setAttribute('aria-label', 'Abrir el panel de presentación (' + done + ' de ' + TOUR.length + ' pasos hechos)');
    if (lastMailCount !== null && n > lastMailCount) {
      let bubble = document.getElementById('mail-bubble');
      if (!bubble) {
        bubble = document.createElement('button');
        bubble.id = 'mail-bubble';
        bubble.dataset.action = 'open-mails';
        document.body.appendChild(bubble);
      }
      bubble.innerHTML = UI.icon('mail', 16) + '<span>' + (n - lastMailCount === 1 ? 'Se envió 1 mail' : 'Se enviaron ' + (n - lastMailCount) + ' mails') + '</span>';
      bubble.classList.remove('show');
      void bubble.offsetWidth; // reinicia la animación
      bubble.classList.add('show');
      clearTimeout(renderDemoFab.t);
      renderDemoFab.t = setTimeout(() => bubble.classList.remove('show'), 4000);
    }
    lastMailCount = n;
    let exit = document.getElementById('phone-exit');
    const phone = document.body.classList.contains('phone');
    if (phone && !exit) {
      exit = document.createElement('button');
      exit.id = 'phone-exit';
      exit.dataset.action = 'toggle-phone';
      exit.innerHTML = UI.icon('left', 16) + 'Volver a la vista de computadora';
      document.body.appendChild(exit);
    } else if (!phone && exit) exit.remove();
  }

  function demoPanelHtml() {
    const me = App.currentUser();
    const done = TOUR.filter((t) => S.state.tour[t[0]]).length;
    const phone = document.body.classList.contains('phone');
    return '<div class="drawer-head"><div><p class="eyebrow">Modo presentación</p><h2>Panel de la demo</h2><p class="muted small">Esto lo ves solo vos para mostrar la página: no forma parte del sistema real.</p></div>' +
      '<button class="icon-btn" data-action="close-modal" aria-label="Cerrar"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<section><h3 class="drawer-title">Entrar como</h3><div class="who">' + DEMO_USERS.map((d, i) => {
        const u = S.state.users.find((x) => x.email === d[0]);
        const on = me && u && me.id === u.id;
        return '<button class="who-btn' + (on ? ' on' : '') + '" data-action="demo-login" data-email="' + d[0] + '" aria-pressed="' + on + '"><span class="avatar' + (i === 0 ? ' admin' : '') + '">' + d[1].charAt(0) + '</span><strong>' + d[1] + '</strong><small>' + (u && u.role === 'tenant' && u.status === 'aprobado' && d[2] === 'Sin aprobar' ? 'Aprobada' : d[2]) + '</small></button>';
      }).join('') + '</div></section>' +
      '<section><h3 class="drawer-title">Recorrido sugerido <span class="count">' + done + '/' + TOUR.length + '</span></h3>' +
      '<div class="progress"><i style="width:' + Math.round((done / TOUR.length) * 100) + '%"></i></div>' +
      '<ol class="tour">' + TOUR.map((t, i) => {
        const ok = !!S.state.tour[t[0]];
        return '<li class="' + (ok ? 'ok' : '') + '"><span class="tour-check">' + (ok ? UI.icon('check', 14) : i + 1) + '</span><span class="tour-text">' + t[1] + '</span>' +
          (ok ? '' : '<button class="btn btn-ghost btn-sm" data-action="tour-go" data-i="' + i + '">Ir</button>') + '</li>';
      }).join('') + '</ol></section>' +
      '<section><h3 class="drawer-title">Herramientas</h3><div class="tools">' +
      '<button class="tool" data-action="open-mails">' + UI.icon('mail', 20) + '<span>Mails enviados</span><b>' + S.state.emails.length + '</b></button>' +
      '<button class="tool" data-action="toggle-phone">' + UI.icon('phone', 20) + '<span>' + (phone ? 'Ver como computadora' : 'Ver como celular') + '</span></button>' +
      '<button class="tool" data-action="propuesta">' + UI.icon('calc', 20) + '<span>Calculadora de ganancias</span></button>' +
      '<button class="tool" data-action="reset-demo">' + UI.icon('refresh', 20) + '<span>Reiniciar datos</span></button>' +
      '</div><p class="small muted tip">Tip: con las flechas ← → del teclado cambiás de día en la agenda.</p></section>';
  }

  App.actions['demo-panel'] = function () {
    UI.closeModal();
    const wrap = document.createElement('div');
    wrap.className = 'drawer-backdrop';
    wrap.innerHTML = '<aside class="drawer" role="dialog" aria-modal="true" aria-label="Panel de la demo">' + demoPanelHtml() + '</aside>';
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) UI.closeModal(); });
    document.body.appendChild(wrap);
    const first = wrap.querySelector('.who-btn');
    if (first) first.focus();
  };

  App.actions['tour-go'] = function (el) {
    const t = TOUR[Number(el.dataset.i)];
    UI.closeModal();
    if (t[3] === 'mails') return App.actions['open-mails']();
    if (t[3] === 'propuesta') return App.actions.propuesta();
    const u = S.state.users.find((x) => x.email === t[2]);
    if (!App.currentUser() || App.currentUser().id !== u.id) setSession(u.id);
    ui.view = t[3];
    ui.adminMode = 'dia';
    render();
    scrollTop();
    const hints = {
      reserva_mp: 'Tocá un horario libre (verde) para reservarlo.',
      reserva_transfer: 'Tocá otro horario libre y elegí "Transferencia".',
      aprobar_pago: 'Tocá "Aprobar" en una transferencia.',
      bloqueo: 'Tocá "Lo uso yo" arriba a la derecha.',
      publicar: 'Tocá un bloque punteado "Publicar" o el botón "Publicar horario".',
      aprobar_inquilino: 'Tocá "Aprobar" en la solicitud de Carolina.',
    };
    if (hints[t[0]]) UI.toast(hints[t[0]], 'info');
  };

  App.actions['toggle-phone'] = function () {
    const on = !document.body.classList.contains('phone');
    document.body.classList.toggle('phone', on);
    try { localStorage.setItem(PHONE_KEY, on ? '1' : '0'); } catch (e) { /* nada */ }
    UI.closeModal();
    render();
    UI.toast(on ? 'Así se ve en un celular. Todo funciona igual.' : 'Volviste a la vista de computadora.', 'info');
  };

  // ---------- Calculadora de ganancias ----------
  App.actions.propuesta = function () {
    const s = S.state.settings;
    const v = { price: s.pricePerHour, hours: (s.closeMin - s.openMin) / 60, days: s.openDays.length || 6, occ: 50, boxes: S.state.boxes.length };
    const slider = (id, label, min, max, step, val, fmt) => '<label class="calc-row" for="' + id + '"><span class="calc-label">' + label + '</span>' +
      '<output id="' + id + '-out">' + fmt(val) + '</output><input type="range" id="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '"></label>';
    const fmts = {
      price: (x) => U.money(x) + ' la hora',
      hours: (x) => x + ' h por día',
      days: (x) => x + (Number(x) === 1 ? ' día' : ' días') + ' por semana',
      occ: (x) => x + '% ocupado',
      boxes: (x) => x + (Number(x) === 1 ? ' box' : ' boxes'),
    };
    const m = UI.openModal({
      title: 'Calculadora de ganancias',
      wide: true,
      cls: 'calc-modal',
      noFocus: true,
      body: '<div class="calc"><div class="calc-inputs">' +
        slider('c-price', 'Precio', 5000, 30000, 1000, v.price, fmts.price) +
        slider('c-hours', 'Horas que se alquila cada box', 2, 14, 1, v.hours, fmts.hours) +
        slider('c-days', 'Días', 1, 7, 1, v.days, fmts.days) +
        slider('c-occ', 'Ocupación esperada', 10, 100, 5, v.occ, fmts.occ) +
        slider('c-boxes', 'Boxes', 1, 3, 1, v.boxes, fmts.boxes) +
        '</div><div class="calc-result" aria-live="polite">' +
        '<small>Ingreso estimado por mes</small><strong id="c-month"></strong>' +
        '<div class="calc-split"><div><small>Por semana</small><b id="c-week"></b></div><div><small>Por año</small><b id="c-year"></b></div><div><small>Por box al mes</small><b id="c-box"></b></div></div>' +
        '<div class="calc-grid" id="c-grid" aria-hidden="true"></div>' +
        '<p class="small" id="c-note"></p>' +
        '</div></div><p class="small muted">Estimación orientativa: no descuenta la comisión de Mercado Pago ni los gastos del consultorio.</p>',
      footer: '<button class="btn btn-ghost" data-action="close-modal">Cerrar</button><button class="btn btn-primary" id="c-apply">Usar este precio en la demo</button>',
    });
    const get = (id) => Number(m.querySelector('#' + id).value);
    function update() {
      const p = get('c-price');
      const h = get('c-hours');
      const d = get('c-days');
      const o = get('c-occ') / 100;
      const b = get('c-boxes');
      ['price', 'hours', 'days', 'occ', 'boxes'].forEach((k) => { m.querySelector('#c-' + k + '-out').textContent = fmts[k](get('c-' + k)); });
      const week = p * h * d * o * b;
      const month = week * 52 / 12;
      m.querySelector('#c-month').textContent = U.money(month);
      m.querySelector('#c-week').textContent = U.money(week);
      m.querySelector('#c-year').textContent = U.money(month * 12);
      m.querySelector('#c-box').textContent = U.money(month / b);
      // Grilla: cada cuadradito es una hora de la semana; los pintados son las horas alquiladas.
      const cells = h * d * b;
      const filled = Math.round(cells * o);
      let g = '';
      for (let i = 0; i < cells; i++) g += '<i class="' + (i < filled ? 'on' : '') + '"></i>';
      const grid = m.querySelector('#c-grid');
      grid.style.setProperty('--cols', String(Math.min(cells, 36)));
      grid.innerHTML = g;
      const turno = p * s.slotHours;
      m.querySelector('#c-note').innerHTML = 'Cada turno de ' + s.slotHours + ' h son <b>' + U.money(turno) + '</b>. Son unos <b>' + Math.round((h * d * o * b) / s.slotHours) + ' turnos por semana</b> entre todos los boxes.';
    }
    m.addEventListener('input', update);
    m.querySelector('#c-apply').addEventListener('click', () => {
      S.updateSettings({ pricePerHour: get('c-price') });
      UI.closeModal();
      UI.toast('Listo: la demo ahora usa ' + U.money(get('c-price')) + ' la hora.');
      render();
    });
    update();
    S.mark('propuesta');
    renderDemoFab();
  };

  // ---------- Bandeja de mails simulada ----------
  function emailHtml(m) {
    const paras = m.body.split('\n\n').map((p) => '<p>' + p.split('\n').map(esc).join('<br>') + '</p>').join('');
    return '<div class="email"><div class="email-head"><span class="brand-mark small" aria-hidden="true"><svg viewBox="0 0 32 32" width="20" height="20"><rect x="3" y="5" width="7.5" height="22" rx="3"/><rect x="12.25" y="11" width="7.5" height="16" rx="3"/><rect x="21.5" y="8" width="7.5" height="19" rx="3"/></svg></span><strong>Consultorio Onzari</strong></div>' +
      '<div class="email-body"><h4>' + esc(m.subject) + '</h4>' + paras + '<span class="email-btn">Abrir el turnero</span></div>' +
      '<p class="email-foot">Mail automático del sistema de reservas · No hace falta responder.</p></div>';
  }

  App.actions['open-mails'] = function (el) {
    const filter = (el && el.dataset.filter) || 'all';
    const draw = (f) => {
      const list = S.state.emails.filter((m) => f === 'all' || m.toId === f);
      return list.length ? list.map((m, i) => '<details class="mail"' + (i === 0 ? ' open' : '') + '><summary><span class="mail-to">Para ' + esc(m.toName) + ' · ' + esc(m.to) + '</span>' +
        '<strong>' + esc(m.subject) + '</strong><small>' + U.fmtStamp(m.at) + '</small></summary>' + emailHtml(m) + '</details>').join('')
        : '<p class="muted">No hay mails para mostrar.</p>';
    };
    UI.openModal({
      title: 'Mails enviados',
      wide: true,
      body: '<p class="muted small">Simulación: en la demo los mails no salen de verdad. Acá ves lo que le llegaría a cada persona.</p>' +
        '<label class="field inline"><span>Mostrar</span><select id="mail-filter"><option value="all">Todos</option>' +
        S.users().map((u) => '<option value="' + u.id + '"' + (u.id === filter ? ' selected' : '') + '>' + esc(u.name) + '</option>').join('') + '</select></label>' +
        '<div class="mail-list">' + draw(filter) + '</div>',
      noFocus: true,
      onMount: (m) => m.querySelector('#mail-filter').addEventListener('change', (e) => { m.querySelector('.mail-list').innerHTML = draw(e.target.value); }),
    });
    S.mark('mails');
    renderDemoFab();
  };

  // ---------- Acciones generales ----------
  function shiftDay(n) {
    ui.day = U.addDays(ui.day, n);
    ui.weekStart = U.startOfWeek(ui.day);
    render();
    const tl = document.querySelector('.tl, .tl-empty');
    if (tl) tl.classList.add(n > 0 ? 'from-right' : 'from-left');
  }

  Object.assign(App.actions, {
    'close-modal': () => UI.closeModal(),
    go: (el) => { UI.closeModal(); ui.view = el.dataset.view; render(); scrollTop(); },
    'pick-day': (el) => {
      const dir = el.dataset.date > ui.day ? 1 : -1;
      ui.day = el.dataset.date;
      render();
      const tl = document.querySelector('.tl, .tl-empty');
      if (tl) tl.classList.add(dir > 0 ? 'from-right' : 'from-left');
    },
    'shift-day': (el) => shiftDay(Number(el.dataset.dir)),
    week: (el) => {
      const dir = Number(el.dataset.dir);
      if (dir === 0) { ui.day = U.today(); ui.weekStart = U.startOfWeek(ui.day); }
      else { ui.weekStart = U.addDays(ui.weekStart, dir * 7); ui.day = ui.weekStart < U.today() && U.addDays(ui.weekStart, 6) >= U.today() ? U.today() : ui.weekStart; }
      render();
    },
    logout: () => { UI.closeModal(); setSession(null); ui.authMode = 'demo'; lastView = null; render(); },
    'auth-mode': (el) => { ui.authMode = el.dataset.mode; render(); },
    'demo-login': (el) => { UI.closeModal(); setSession(S.login(el.dataset.email, 'demo').id); lastView = null; render(); scrollTop(); },
    'reset-demo': () => UI.confirm({
      title: 'Reiniciar la demo',
      body: '<p>Se borran las reservas, usuarios y mails que creaste y se vuelve a los datos de ejemplo.</p>',
      okLabel: 'Reiniciar', danger: true,
      onOk: () => { S.reset(); setSession(null); ui.authMode = 'demo'; render(); UI.toast('Demo reiniciada'); },
    }),
  });

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = App.actions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    fn(el);
  });
  document.addEventListener('submit', (e) => {
    const fn = App.forms[e.target.id];
    if (!fn) return;
    e.preventDefault();
    fn(e.target);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const top = document.querySelector('.modal-backdrop.stacked');
      if (top) top.remove(); else UI.closeModal();
      return;
    }
    // Flechas: cambiar de día en la agenda (si no hay una ventana abierta ni se está escribiendo).
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && document.querySelector('.tl, .tl-empty') && !document.querySelector('.modal-backdrop, .drawer-backdrop') &&
      !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
      shiftDay(e.key === 'ArrowRight' ? 1 : -1);
    }
  });

  // Deslizar el dedo sobre la agenda para cambiar de día.
  let touch = null;
  document.addEventListener('touchstart', (e) => {
    if (!e.target.closest('.tl, .tl-empty')) return;
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) shiftDay(dx < 0 ? 1 : -1);
  }, { passive: true });

  // La línea de "ahora" se actualiza sola cada minuto.
  setInterval(() => {
    if (document.querySelector('.tl-now') && !document.querySelector('.modal-backdrop, .drawer-backdrop')) {
      const y = root.scrollTop;
      render();
      root.scrollTop = y;
    }
  }, 60000);

  try { if (localStorage.getItem(PHONE_KEY) === '1') document.body.classList.add('phone'); } catch (e) { /* nada */ }

  ui.day = firstUsefulDay();
  ui.weekStart = U.startOfWeek(ui.day);
  render();
})(window.App);
