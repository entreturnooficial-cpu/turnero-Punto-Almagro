import { Link, useBeforeUnload, useBlocker } from 'react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader } from '../../../shared/ui/feedback.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { DAYS, DAYS_SHORT, minToStr, strToMin, weekday } from '../../../shared/utils/format.js';
import { useBoxes } from '../../boxes/index.js';
import { adminSettingsApi, settingsApi } from '../api/settings.api.js';
import { FRESH, SETTINGS_KEY, useHolidays, useSettings } from '../hooks/useSettings.js';
import { BrandingPanel } from '../components/BrandingPanel.jsx';
import { LinkPanel } from '../components/LinkPanel.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { PREVIEW_URL } from '../../../shared/preview.js';
import { ClosuresPanel } from '../components/ClosuresPanel.jsx';
import { HolidaysField } from '../components/HolidaysField.jsx';
import { SetupList } from '../components/SetupList.jsx';
import { MpAccountPanel } from '../components/MpAccountPanel.jsx';
import { BoxesPanel } from '../components/BoxesPanel.jsx';
import { MachinesPanel } from '../components/CatalogPanels.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { invoicesApi } from '../../invoices/api/invoices.api.js';
import './settings.css';

const DURATIONS = [1, 2, 3, 4, 6];
const MACHINE_HOURS = [1, 2, 3, 4];
/** Desde cuántos turnos juntos se puede dejar seña. */
const DEPOSIT_FROM = [
  ['1', 'Siempre'],
  ['2', 'Desde 2 turnos juntos'],
  ['3', 'Desde 3 turnos juntos'],
  ['4', 'Desde 4 turnos juntos (4 semanas)'],
  ['', 'Nunca: se paga el total'],
];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DAY = 24 * 60;
/** Lo que los términos suelen nombrar: si cambia esto y ellos no, pueden quedar diciendo otra cosa. */
const IN_TERMS = [
  'depositFrom',
  'depositPct',
  'depositNonRefundable',
  'maxBalances',
  'cancelDays',
  'lateRefundPct',
  'rescheduleMax',
  'rescheduleDaysBefore',
];
/** El nombre de los campos con tope, como se ve en el formulario y en el error. */
const LABEL = {
  cancelDays: 'Anticipación para devolución total (días)',
  lateRefundPct: 'Devolución si pagó el total y cancela tarde (%)',
  bookingWeeksAhead: 'Se puede reservar hasta (semanas)',
  rescheduleDaysBefore: 'Cambiar de día hasta (días antes)',
  billingPos: 'Punto de venta (web services)',
};

const trim = (v) => v.trim();
/** Cómo se guarda lo que se escribe: sin espacios de más, el mail en minúsculas, la CUIT sin guiones. */
const TIDY = {
  whatsapp: trim,
  contactEmail: (v) => v.trim().toLowerCase(),
  terms: trim,
  privacyText: trim,
  billingCuit: (v) => v.replace(/[\s-]/g, ''),
  billingName: trim,
  billingAddress: trim,
};
const tidy = (k, v) => TIDY[k]?.(v) ?? v;

/** Pasa los ajustes al formato del formulario (horas como "08:00", números como texto). */
function toForm(s) {
  return {
    whatsapp: s.whatsapp ?? '',
    contactEmail: s.contactEmail ?? '',
    slotHours: String(s.slotHours),
    open: minToStr(s.openMin),
    close: minToStr(s.closeMin % DAY), // a las 24 el campo lo muestra como 00:00
    openDays: s.openDays,
    openHolidays: s.openHolidays ?? [],
    depositPct: String(s.depositPct),
    cancelDays: String(s.cancelDays),
    lateRefundPct: String(s.lateRefundPct),
    terms: s.terms ?? '',
    bookingWeeksAhead: String(s.bookingWeeksAhead ?? 8),
    payWindowMin: String(s.payWindowMin ?? 15),
    maxBalances: s.maxBalances === null || s.maxBalances === undefined ? '' : String(s.maxBalances),
    depositFrom: s.depositFrom === null ? '' : String(s.depositFrom ?? 1),
    depositNonRefundable: Boolean(s.depositNonRefundable),
    machineMinHours: String(s.machineMinHours ?? 1),
    machinesMove: s.machinesMove ?? true,
    rescheduleMax: String(s.rescheduleMax ?? 1),
    rescheduleDaysBefore: String(s.rescheduleDaysBefore ?? 3),
    privacyText: s.privacyText ?? '',
    billingCuit: s.billing?.cuit ?? '',
    billingName: s.billing?.businessName ?? '',
    billingAddress: s.billing?.address ?? '',
    billingPos: s.billing?.pointOfSale ? String(s.billing.pointOfSale) : '',
  };
}

/** Revisa el formulario y arma el cambio para la API. Devuelve { error } o { patch }. saved: cómo estaba guardado. */
function toPatch(f, saved) {
  if (!f.open || !f.close) return { error: 'Completá a qué hora abre y a qué hora cierra.' };
  const openMin = strToMin(f.open);
  const closeMin = strToMin(f.close) || DAY; // cerrar a las 00:00 es cerrar a la medianoche
  const slotHours = Number(f.slotHours);
  const num = (v) => (v === '' ? NaN : Number(v));
  const text = (k) => tidy(k, f[k]);
  /** Los mismos topes que controla el servidor: si no es un entero entre esos dos, dice en qué campo. */
  const wrong = (k, min, max) =>
    !(Number.isInteger(num(f[k])) && num(f[k]) >= min && num(f[k]) <= max) && {
      error: `${LABEL[k]}: ingresá un número entero de ${min} a ${max}.`,
    };
  if (closeMin <= openMin) return { error: 'La hora de cierre tiene que ser posterior a la de apertura.' };
  if (closeMin - openMin < slotHours * 60)
    return { error: 'El horario de atención es más corto que un turno.' };
  if (!f.openDays.length) return { error: 'Elegí al menos un día de atención.' };
  const depositPct = f.depositFrom === '' ? undefined : num(f.depositPct); // sin seña, el porcentaje no se ve ni se toca
  const lateRefundPct = num(f.lateRefundPct);
  // Si ya estaba guardada en 0 o en 100, deja cambiar lo demás.
  const newDeposit = f.depositFrom !== saved.depositFrom || f.depositPct !== saved.depositPct;
  if (depositPct !== undefined && newDeposit && !(depositPct >= 1 && depositPct <= 99))
    return {
      error: 'La seña va de 1 a 99 %. Si no querés que dejen seña, elegí «Nunca: se paga el total».',
    };
  if (!(lateRefundPct >= 0 && lateRefundPct <= 100))
    return { error: `${LABEL.lateRefundPct}: ingresá un número de 0 a 100.` };
  const number =
    wrong('cancelDays', 0, 60) ||
    wrong('bookingWeeksAhead', 1, 52) ||
    wrong('rescheduleDaysBefore', 0, 60) ||
    (f.billingPos !== '' && wrong('billingPos', 1, 99998));
  if (number) return number;
  if (!text('terms')) return { error: 'Los términos no pueden quedar vacíos.' };
  if (text('privacyText').length < 50) return { error: 'El aviso de datos personales es demasiado corto.' };
  const billingCuit = text('billingCuit');
  if (billingCuit && !/^\d{11}$/.test(billingCuit))
    return { error: 'La CUIT del consultorio tiene que tener 11 números.' };
  return {
    patch: {
      whatsapp: text('whatsapp'),
      contactEmail: text('contactEmail'),
      slotHours,
      openMin,
      closeMin,
      openDays: f.openDays,
      openHolidays: f.openHolidays,
      depositPct,
      cancelDays: num(f.cancelDays),
      lateRefundPct,
      terms: text('terms'),
      bookingWeeksAhead: num(f.bookingWeeksAhead),
      payWindowMin: Number(f.payWindowMin),
      maxBalances: f.maxBalances === '' ? null : Number(f.maxBalances),
      depositFrom: f.depositFrom === '' ? null : Number(f.depositFrom),
      depositNonRefundable: f.depositNonRefundable,
      machineMinHours: Number(f.machineMinHours),
      machinesMove: f.machinesMove,
      rescheduleMax: Number(f.rescheduleMax),
      rescheduleDaysBefore: num(f.rescheduleDaysBefore),
      privacyText: text('privacyText'),
      billing: {
        cuit: billingCuit,
        businessName: text('billingName'),
        address: text('billingAddress'),
        pointOfSale: f.billingPos ? Number(f.billingPos) : null,
      },
    },
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lo que cambió respecto de lo guardado: así no se pisa lo que se haya tocado en otra pestaña o desde el celular. De los
 * datos de facturación también va cada uno por su lado (el servidor los junta).
 */
function changesIn({ billing, ...patch }, saved) {
  const { billing: billingBefore = {}, ...before } = toPatch(saved, saved).patch ?? {};
  const diff = (a, b) => Object.fromEntries(Object.entries(a).filter(([k, v]) => !same(v, b[k])));
  const changed = diff(billing, billingBefore);
  return { ...diff(patch, before), ...(Object.keys(changed).length > 0 && { billing: changed }) };
}

const DAY_LISTS = ['openDays', 'openHolidays'];

/**
 * Guarda lo que cambió. Las listas de días se juntan con lo que haya en ese momento, agregando y sacando lo que se tocó acá:
 * si se abrió otro feriado desde el celular, no se vuelve a cerrar.
 */
async function saveChanges({ patch, saved }) {
  const lists = DAY_LISTS.filter((k) => k in patch);
  if (!lists.length) return adminSettingsApi.update(patch);
  const now = await settingsApi.get();
  const joined = lists.map((k) => {
    const added = patch[k].filter((d) => !saved[k].includes(d));
    const removed = saved[k].filter((d) => !patch[k].includes(d));
    const days = [...new Set([...(now[k] ?? []), ...added])].filter((d) => !removed.includes(d));
    return [k, days.sort((a, b) => (a < b ? -1 : 1))];
  });
  return adminSettingsApi.update({ ...patch, ...Object.fromEntries(joined) });
}

/** Cómo le hablan: el botón de WhatsApp y adónde va lo que contestan a un mail. link: el número guardado, para probarlo. */
function ContactFields({ f, set, link }) {
  return (
    <div className="grid-2">
      <div className="field">
        <label htmlFor="set-whatsapp">Tu WhatsApp</label>
        <input
          id="set-whatsapp"
          type="tel"
          placeholder="11 2345-6789"
          maxLength={40}
          value={f.whatsapp}
          onChange={set('whatsapp')}
          aria-describedby="set-whatsapp-hint"
        />
        <p className="muted small" id="set-whatsapp-hint">
          Con tu número aparece un botón para escribirte: en la entrada, en «Tu cuenta», en el Reglamento, en
          los mails y cada vez que la página les dice que hablen con vos. Lo ve cualquiera que abra tu página.
        </p>
        {link && (
          <a
            className="link-btn small"
            href={`https://wa.me/${link}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Probarlo: se tiene que abrir tu chat
          </a>
        )}
      </div>
      <div className="field">
        <label htmlFor="set-mail">Mail donde te llegan las respuestas</label>
        <input
          id="set-mail"
          type="email"
          inputMode="email"
          maxLength={200}
          value={f.contactEmail}
          onChange={set('contactEmail')}
          aria-describedby="set-mail-hint"
        />
        <p className="muted small" id="set-mail-hint">
          Cuando alguien contesta un mail de la página, te llega acá, y va a ver esta dirección. Si la dejás
          vacía, no le llega a nadie. Los de confirmar la cuenta y cambiar la contraseña no se contestan:
          traen un link personal.
        </p>
      </div>
    </div>
  );
}

/** Destildar un día no cancela lo que ya está reservado: se avisa, como al cerrar unos días. */
function StillBooked({ days }) {
  const booked = Object.entries(useHolidays().data?.booked ?? {});
  return days.map((d) => {
    const n = booked.reduce((sum, [date, count]) => (weekday(date) === d ? sum + count : sum), 0);
    const day = DAYS[d].toLowerCase();
    return n > 0 ? (
      <p key={d} className="small warn-text">
        {n === 1
          ? `Hay 1 reserva un ${day}: sigue en pie.`
          : `Hay ${n} reservas los ${day.replace(/o$/, 'os')}: siguen en pie.`}
      </p>
    ) : null;
  });
}

/** closing: eligió días para cerrar (ClosuresPanel) y todavía no tocó el botón. Se pregunta acá: la página usa un solo freno. */
function SettingsForm({ settings, closing }) {
  const latest = useMemo(() => toForm(settings), [settings]);
  const [saved, setSaved] = useState(latest);
  const [f, setF] = useState(latest);
  const [tried, setTried] = useState(false); // quiso guardar con algo mal: se le dice hasta que lo corrija
  // Hay cambios si habría algo para mandar: una CUIT con guiones o un espacio al final no lo son. Con algo mal escrito no
  // se puede saber, y se compara lo que se ve.
  const { patch: draft } = toPatch(f, saved);
  const unsaved = draft
    ? Object.keys(changesIn(draft, saved)).length > 0
    : Object.keys(f).some((k) => !same(f[k], saved[k]));
  if (saved !== latest) {
    // Se guardó acá o en otro lado: se pone al día lo que en este formulario no se tocó.
    setSaved(latest);
    setF((x) =>
      Object.fromEntries(
        Object.entries(x).map(([k, v]) => [k, same(tidy(k, v), tidy(k, saved[k])) ? latest[k] : v]),
      ),
    );
  }
  const loses = unsaved || closing;
  const leaving = useBlocker(
    ({ currentLocation, nextLocation }) => loses && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload((e) => loses && e.preventDefault());
  const toast = useToast();
  const refresh = useRefreshAll();
  const arca = useQuery({ queryKey: ['invoices', 'arca'], queryFn: invoicesApi.arca });
  const cuit = arca.data?.representativeCuit;
  const formattedCuit = cuit ? `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}` : null;
  const copyCuit = async () => {
    try {
      await navigator.clipboard.writeText(cuit);
      toast('CUIT copiado.');
    } catch {
      toast('No se pudo copiar el CUIT.', { kind: 'error' });
    }
  };
  const [checkTerms, setCheckTerms] = useState(false);
  // Si se terminó de guardar mientras se lo preguntaba, ya no pierde nada: sigue adonde iba, salvo que haya que revisar los
  // términos.
  useEffect(() => {
    if (leaving.state !== 'blocked' || loses) return;
    if (checkTerms) leaving.reset();
    else leaving.proceed();
  }, [leaving, loses, checkTerms]);
  const termsRef = useRef(null);
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: saveChanges,
    onSuccess: (now, { patch }) => {
      // Lo que quedó guardado se sabe ya, sin esperar a pedirlo de nuevo: si no, seguía diciendo que faltaba guardar.
      qc.setQueryData(SETTINGS_KEY, (old) => ({ ...old, ...now }));
      refresh();
      // El cartel de los términos ya dice que se guardó: con el aviso encima no se podía leer.
      if (!('terms' in patch) && IN_TERMS.some((k) => k in patch)) setCheckTerms(true);
      else toast('Cambios guardados.');
    },
  });

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const toggleDay = (d) =>
    setF((x) => ({
      ...x,
      openDays: x.openDays.includes(d) ? x.openDays.filter((y) => y !== d) : [...x.openDays, d].sort(),
    }));

  const submit = (e) => {
    e.preventDefault();
    const { error, patch } = toPatch(f, saved);
    setTried(Boolean(error));
    if (!error) save.mutate({ patch: changesIn(patch, saved), saved, sent: f });
  };
  // Lo que dijo el servidor vale para lo que se le mandó: apenas se cambia algo, ya no.
  const problem = (tried && toPatch(f, saved).error) || (save.variables?.sent === f && save.error?.message);

  const field = (label, k, props = {}) => (
    <label className="field">
      <span>{label}</span>
      <input name={k} value={f[k]} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <form className="panel stack settings" noValidate onSubmit={submit}>
      <h2 className="card-title">Contacto</h2>
      <ContactFields
        f={f}
        set={set}
        link={tidy('whatsapp', f.whatsapp) === settings.whatsapp && settings.whatsappLink}
      />

      <h2 className="card-title">Turnos y horarios</h2>
      <div className="grid-3">
        <label className="field">
          <span>Duración de cada turno</span>
          <select value={f.slotHours} onChange={set('slotHours')}>
            {DURATIONS.map((h) => (
              <option key={h} value={h}>
                {h === 1 ? '1 hora' : `${h} horas`}
              </option>
            ))}
          </select>
        </label>
        {field('Abre', 'open', { type: 'time', step: 1800 })}
        {field('Cierra', 'close', { type: 'time', step: 1800 })}
      </div>
      <fieldset className="field plain-fieldset">
        <legend>Días de atención</legend>
        <div className="pills">
          {WEEK.map((d) => (
            <label key={d} className="pill-check">
              <input type="checkbox" checked={f.openDays.includes(d)} onChange={() => toggleDay(d)} />
              <span>{DAYS_SHORT[d]}</span>
            </label>
          ))}
        </div>
        <StillBooked days={saved.openDays.filter((d) => !f.openDays.includes(d))} />
      </fieldset>
      <HolidaysField
        openHolidays={f.openHolidays}
        closures={settings.closures}
        onChange={(change) => setF((x) => ({ ...x, ...change }))}
      />

      <h2 className="card-title">Seña</h2>
      <div className="grid-3">
        <label className="field">
          <span>¿Cuándo se puede dejar seña?</span>
          <select value={f.depositFrom} onChange={set('depositFrom')}>
            {DEPOSIT_FROM.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
            {!DEPOSIT_FROM.some(([value]) => value === f.depositFrom) && (
              <option value={f.depositFrom}>Desde {f.depositFrom} turnos juntos</option>
            )}
          </select>
        </label>
        {f.depositFrom !== '' &&
          field('Seña (%)', 'depositPct', { type: 'number', min: 0, max: 100, step: 5 })}
      </div>
      {f.depositFrom === '' && (
        <p className="muted small">
          Todas las reservas se pagan completas. Las señas que ya te dejaron siguen valiendo.
        </p>
      )}
      {Number(f.depositFrom) > 1 && (
        <p className="muted small">
          Quien reserva {f.depositFrom} turnos o más juntos (por ejemplo, fijándolo 4 semanas) puede pagar
          solo la seña; con menos, se paga el total. Los que se reservan juntos cuentan como uno en «Turnos
          con saldo pendiente».
          {f.maxBalances === '0' &&
            ' Ahora está en «Ninguno»: quien los deje señados no va a poder reservar nada más hasta terminar de pagarlos. Con «Hasta 1» puede, pagando el total.'}
        </p>
      )}

      <h2 className="card-title">Cancelaciones</h2>
      <div className="grid-3">
        {field(LABEL.cancelDays, 'cancelDays', {
          type: 'number',
          min: 0,
          max: 60,
        })}
        {field(LABEL.lateRefundPct, 'lateRefundPct', {
          type: 'number',
          min: 0,
          max: 100,
          step: 5,
        })}
      </div>

      <h2 className="card-title">Reglas de reserva y pago</h2>
      <div className="grid-3">
        {field(LABEL.bookingWeeksAhead, 'bookingWeeksAhead', { type: 'number', min: 1, max: 52 })}
        <label className="field">
          <span>Plazo para pagar</span>
          <select value={f.payWindowMin} onChange={set('payWindowMin')}>
            {[10, 15, 30, 60].map((m) => (
              <option key={m} value={m}>
                {m} minutos
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Turnos con saldo pendiente</span>
          <select value={f.maxBalances} onChange={set('maxBalances')}>
            <option value="">Sin tope</option>
            <option value="0">Ninguno: hasta pagar no reserva otro</option>
            {[1, 2, 3, 5].map((n) => (
              <option key={n} value={n}>
                Hasta {n} (después, pagando el total)
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Cambios de día por turno</span>
          <select value={f.rescheduleMax} onChange={set('rescheduleMax')}>
            <option value="0">No se pueden cambiar</option>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'Una vez' : `${n} veces`}
              </option>
            ))}
          </select>
        </label>
        {field(LABEL.rescheduleDaysBefore, 'rescheduleDaysBefore', {
          type: 'number',
          min: 0,
          max: 60,
        })}
      </div>
      {f.depositFrom !== '' && (
        <label className="check-card">
          <input
            type="checkbox"
            checked={f.depositNonRefundable}
            onChange={(e) => setF((x) => ({ ...x, depositNonRefundable: e.target.checked }))}
          />
          <span>
            La seña no se devuelve nunca si cancela la profesional (vos podés devolverla cancelando desde la
            agenda).
          </span>
        </label>
      )}

      <h2 className="card-title">Alquiler de equipos por hora</h2>
      <p className="muted small">
        Las profesionales los alquilan desde «Equipos», dentro de un turno que ya reservaron, y pagan solo
        esas horas.
      </p>
      <div className="grid-3">
        <label className="field">
          <span>Mínimo para alquilar un equipo</span>
          <select value={f.machineMinHours} onChange={set('machineMinHours')}>
            {MACHINE_HOURS.map((h) => (
              <option key={h} value={h}>
                {h === 1 ? '1 hora' : `${h} horas`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check-card">
        <input
          type="checkbox"
          checked={f.machinesMove}
          onChange={(e) => setF((x) => ({ ...x, machinesMove: e.target.checked }))}
        />
        <span>
          Un equipo se puede pasar de un consultorio a otro en el medio de un turno. Si destildás esta opción,
          el equipo queda tomado todo el turno de quien lo alquila, aunque lo pague menos horas.
        </span>
      </label>

      <h2 className="card-title">Términos y condiciones</h2>
      <label className="field">
        <span>
          Un punto por línea. Si los cambiás, los profesionales los vuelven a aceptar en su próxima reserva.
        </span>
        <textarea ref={termsRef} rows={7} value={f.terms} onChange={set('terms')} maxLength={10000} />
      </label>

      <h2 className="card-title">Aviso de datos personales</h2>
      <label className="field">
        <span>
          Completá tus datos como responsable (nombre, domicilio y mail). Si lo cambiás, las profesionales lo
          vuelven a aceptar antes de reservar. Conviene que lo revise una abogada.
        </span>
        <textarea
          name="privacyText"
          rows={9}
          value={f.privacyText}
          onChange={set('privacyText')}
          maxLength={20000}
        />
      </label>

      <h2 className="card-title">Facturación (ARCA)</h2>
      <p className="muted small">
        Con estos datos se emite una Factura C a cada profesional por las fechas que elijas desde{' '}
        <Link to="/admin/facturacion">Facturación</Link>. El punto de venta tiene que ser uno habilitado para
        web services.
      </p>
      <details className="arca-guide">
        <summary>Cómo autorizar a Entreturno en ARCA (se hace una sola vez)</summary>
        <p>
          ARCA no tiene un botón para conectar otro sistema: se autoriza desde su página, con tu CUIT y tu
          clave fiscal (nivel 3). No le pases tu clave a nadie; podés quitar el permiso cuando quieras.
        </p>
        <ol>
          <li>
            Entrá a{' '}
            <a href="https://www.arca.gob.ar" target="_blank" rel="noopener noreferrer">
              arca.gob.ar
            </a>{' '}
            con tu CUIT y clave fiscal y abrí «Administrador de relaciones», en el menú de arriba.
          </li>
          <li>
            Tocá «Nueva relación» (no «Adherir servicio»). En «Servicio», tocá «Buscar» y elegí ARCA →
            WebServices → «Facturación Electrónica» (no la que dice «con Detalle»).
          </li>
          <li>
            En «Representante», tocá «Buscar» y escribí el CUIT de Entreturno{' '}
            {formattedCuit ? (
              <>
                <strong>{formattedCuit}</strong>{' '}
                <button type="button" className="btn btn-sm" onClick={copyCuit}>
                  Copiar
                </button>
              </>
            ) : (
              '(pedíselo a Entreturno)'
            )}
            . Tocá «Buscar» otra vez y después «Confirmar» dos veces. ARCA te da el formulario 3283: guardalo.
          </li>
          <li>
            En «Administración de puntos de venta y domicilios», fijate que tengas uno del tipo «Factura
            Electrónica - Monotributo - Web Services». Si no, crealo. Su número va acá abajo, en «Punto de
            venta (web services)». El de «Factura en línea» no sirve.
          </li>
          <li>
            Avisale a Entreturno para que acepte el permiso. Cuando esté, en{' '}
            <Link to="/admin/facturacion">Facturación</Link>, tocá «Probar la conexión con ARCA».
          </li>
        </ol>
      </details>
      <div className="grid-3">
        {field('CUIT del consultorio', 'billingCuit', { type: 'text', inputMode: 'numeric' })}
        {field('Razón social', 'billingName', { type: 'text', maxLength: 120 })}
        {field(LABEL.billingPos, 'billingPos', { type: 'number', min: 1 })}
        {field('Domicilio comercial', 'billingAddress', { type: 'text', maxLength: 200 })}
      </div>

      <div className={`form-actions${unsaved ? ' unsaved' : ''}`}>
        {/* Acá, que queda a la vista: más arriba, al tocar «Guardar» desde la mitad no se veía. */}
        <FormError>{problem}</FormError>
        {unsaved && <p role="status">Tenés cambios sin guardar.</p>}
        <button type="submit" className="btn btn-primary" disabled={!unsaved || save.isPending}>
          {save.isPending && <span className="spinner" aria-hidden="true" />}
          Guardar cambios
        </button>
      </div>
      <ConfirmDialog
        open={leaving.state === 'blocked'}
        danger
        title="¿Salir sin guardar?"
        okLabel="Salir sin guardar"
        cancelLabel="Seguir acá"
        onOk={() => leaving.proceed()}
        onClose={() => leaving.reset()}
        onBack={false}
      >
        <p>
          {unsaved
            ? 'Hiciste cambios y todavía no los guardaste.'
            : 'Lo que elegiste en «Días cerrados» todavía no quedó guardado.'}
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={checkTerms}
        title="Revisá los términos y condiciones"
        okLabel="Ver los términos"
        cancelLabel="Ya dicen lo mismo"
        onOk={() => {
          setCheckTerms(false);
          setTimeout(() => termsRef.current?.focus()); // la ventana, al cerrarse, devuelve el foco adonde estaba
        }}
        onClose={() => setCheckTerms(false)}
      >
        <p>
          <strong>Cambios guardados.</strong> Como tocaste la seña, los saldos, las cancelaciones o los
          cambios de día, fijate que los términos no digan otra cosa: es lo que cada profesional acepta al
          reservar.
        </p>
      </ConfirmDialog>
    </form>
  );
}

/** Ajustes: lo que falta completar, el link, cómo se ve la página, los boxes, los días cerrados, las reglas y Mercado Pago. */
export function SettingsPage() {
  useTitle('Ajustes');
  const settings = useSettings(FRESH);
  const boxes = useBoxes(FRESH);
  const [closing, setClosing] = useState(false);
  const ready = settings.data && boxes.data;
  const error = settings.error ?? boxes.error;
  return (
    <>
      <section className="page-head">
        <div>
          <h1>Ajustes</h1>
          <p className="muted">
            Los consultorios y las fotos se guardan solos. Lo demás, cuando tocás su botón.
          </p>
        </div>
        <div className="head-actions">
          <a className="btn btn-ghost" href={PREVIEW_URL} target="_blank" rel="noopener">
            <Icon name="external" size={18} />
            Verla como profesional
          </a>
        </div>
      </section>
      {!ready && !error && <PageLoader />}
      {!ready && error && (
        <ErrorState
          error={error}
          onRetry={() => {
            settings.refetch();
            boxes.refetch();
          }}
        />
      )}
      <div className="settings-panels">
        {ready && <SetupList settings={settings.data} boxes={boxes.data} />}
        <LinkPanel />
        <MpAccountPanel />
        <BrandingPanel />
        {ready && <BoxesPanel boxes={boxes.data} price={settings.data.pricePerHour} />}
        {ready && <MachinesPanel />}
        {ready && <ClosuresPanel settings={settings.data} onPending={setClosing} />}
        {ready && <SettingsForm settings={settings.data} closing={closing} />}
      </div>
    </>
  );
}
