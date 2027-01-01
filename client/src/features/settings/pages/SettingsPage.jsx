import { Link, useBeforeUnload, useBlocker } from 'react-router';
import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader } from '../../../shared/ui/feedback.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { DAYS_SHORT, minToStr, strToMin } from '../../../shared/utils/format.js';
import { useBoxes } from '../../boxes/index.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { useSettings } from '../hooks/useSettings.js';
import { BrandingPanel } from '../components/BrandingPanel.jsx';
import { LinkPanel } from '../components/LinkPanel.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { PREVIEW_URL } from '../../../shared/preview.js';
import { HolidaysField } from '../components/HolidaysField.jsx';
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

/** Pasa los ajustes al formato del formulario (horas como "08:00", números como texto). */
function toForm(s) {
  return {
    slotHours: String(s.slotHours),
    open: minToStr(s.openMin),
    close: minToStr(s.closeMin % DAY), // a las 24 el campo lo muestra como 00:00
    openDays: s.openDays,
    openHolidays: s.openHolidays ?? [],
    closedDates: s.closedDates ?? [],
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

/** Revisa el formulario y arma el cambio para la API. Devuelve { error } o { patch }. */
function toPatch(f) {
  if (!f.open || !f.close) return { error: 'Completá a qué hora abre y a qué hora cierra.' };
  const openMin = strToMin(f.open);
  const closeMin = strToMin(f.close) || DAY; // cerrar a las 00:00 es cerrar a la medianoche
  const slotHours = Number(f.slotHours);
  const num = (v) => (v === '' ? NaN : Number(v));
  if (closeMin <= openMin) return { error: 'La hora de cierre tiene que ser posterior a la de apertura.' };
  if (closeMin - openMin < slotHours * 60)
    return { error: 'El horario de atención es más corto que un turno.' };
  if (!f.openDays.length) return { error: 'Elegí al menos un día de atención.' };
  const depositPct = f.depositFrom === '' ? undefined : num(f.depositPct); // sin seña, el porcentaje no se ve ni se toca
  const cancelDays = num(f.cancelDays);
  const lateRefundPct = num(f.lateRefundPct);
  if (depositPct !== undefined && !(depositPct >= 0 && depositPct <= 100))
    return { error: 'La seña tiene que ser un porcentaje entre 0 y 100.' };
  if (!Number.isInteger(cancelDays) || cancelDays < 0) return { error: 'Revisá los días de anticipación.' };
  if (!(lateRefundPct >= 0 && lateRefundPct <= 100))
    return { error: 'La devolución tardía tiene que ser un porcentaje entre 0 y 100.' };
  if (!f.terms.trim()) return { error: 'Los términos no pueden quedar vacíos.' };
  const weeks = num(f.bookingWeeksAhead);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52)
    return { error: 'Revisá hasta cuántas semanas se puede reservar (1 a 52).' };
  const days = num(f.rescheduleDaysBefore);
  if (!Number.isInteger(days) || days < 0)
    return { error: 'Revisá los días de anticipación para cambiar un turno.' };
  if (f.privacyText.trim().length < 50) return { error: 'El aviso de datos personales es demasiado corto.' };
  const billingCuit = f.billingCuit.replace(/[\s-]/g, '');
  if (billingCuit && !/^\d{11}$/.test(billingCuit))
    return { error: 'La CUIT del consultorio tiene que tener 11 números.' };
  return {
    patch: {
      slotHours,
      openMin,
      closeMin,
      openDays: f.openDays,
      openHolidays: f.openHolidays,
      closedDates: f.closedDates,
      depositPct,
      cancelDays,
      lateRefundPct,
      terms: f.terms.trim(),
      bookingWeeksAhead: weeks,
      payWindowMin: Number(f.payWindowMin),
      maxBalances: f.maxBalances === '' ? null : Number(f.maxBalances),
      depositFrom: f.depositFrom === '' ? null : Number(f.depositFrom),
      depositNonRefundable: f.depositNonRefundable,
      machineMinHours: Number(f.machineMinHours),
      machinesMove: f.machinesMove,
      rescheduleMax: Number(f.rescheduleMax),
      rescheduleDaysBefore: days,
      privacyText: f.privacyText.trim(),
      billing: {
        cuit: billingCuit,
        businessName: f.billingName.trim(),
        address: f.billingAddress.trim(),
        pointOfSale: f.billingPos ? Number(f.billingPos) : null,
      },
    },
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Lo que cambió respecto de lo guardado: así no se pisa lo que se haya tocado en otra pestaña o desde el celular. */
function changesIn(patch, saved) {
  const before = toPatch(saved).patch ?? {};
  return Object.fromEntries(Object.entries(patch).filter(([k, v]) => !same(v, before[k])));
}

function SettingsForm({ settings }) {
  const latest = useMemo(() => toForm(settings), [settings]);
  const [saved, setSaved] = useState(latest);
  const [f, setF] = useState(latest);
  const [problem, setProblem] = useState(null);
  const unsaved = Object.keys(f).some((k) => !same(f[k], saved[k]));
  if (saved !== latest) {
    // Se guardó acá o en otro lado: se pone al día lo que en este formulario no se tocó.
    setSaved(latest);
    setF((x) =>
      Object.fromEntries(Object.entries(x).map(([k, v]) => [k, same(v, saved[k]) ? latest[k] : v])),
    );
  }
  const leaving = useBlocker(
    ({ currentLocation, nextLocation }) => unsaved && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload((e) => unsaved && e.preventDefault());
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
  const save = useMutation({
    mutationFn: adminSettingsApi.update,
    onSuccess: () => {
      refresh();
      toast('Cambios guardados.');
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
    const { error, patch } = toPatch(f);
    setProblem(error ?? null);
    if (error) return;
    save.mutate(changesIn(patch, saved));
  };

  const field = (label, k, props = {}) => (
    <label className="field">
      <span>{label}</span>
      <input value={f[k]} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <form className="panel stack settings" noValidate onSubmit={submit}>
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
      </fieldset>
      <HolidaysField
        openHolidays={f.openHolidays}
        closedDates={f.closedDates}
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
        {field('Anticipación para devolución total (días)', 'cancelDays', {
          type: 'number',
          min: 0,
          max: 60,
        })}
        {field('Devolución si pagó el total y cancela tarde (%)', 'lateRefundPct', {
          type: 'number',
          min: 0,
          max: 100,
          step: 5,
        })}
      </div>

      <h2 className="card-title">Reglas de reserva y pago</h2>
      <div className="grid-3">
        {field('Se puede reservar hasta (semanas)', 'bookingWeeksAhead', { type: 'number', min: 1, max: 52 })}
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
        {field('Cambiar de día hasta (días antes)', 'rescheduleDaysBefore', {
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
        <textarea rows={7} value={f.terms} onChange={set('terms')} maxLength={10000} />
      </label>

      <h2 className="card-title">Aviso de datos personales</h2>
      <label className="field">
        <span>
          Completá tus datos como responsable (nombre, domicilio y mail). Si lo cambiás, las profesionales lo
          vuelven a aceptar antes de reservar. Conviene que lo revise una abogada.
        </span>
        <textarea rows={9} value={f.privacyText} onChange={set('privacyText')} maxLength={20000} />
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
        {field('Punto de venta (web services)', 'billingPos', { type: 'number', min: 1 })}
        {field('Domicilio comercial', 'billingAddress', { type: 'text', maxLength: 200 })}
      </div>

      <FormError>{problem ?? save.error?.message}</FormError>
      <div className={`form-actions${unsaved ? ' unsaved' : ''}`}>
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
        <p>Hiciste cambios en los horarios, la seña o las reglas y todavía no los guardaste.</p>
      </ConfirmDialog>
    </form>
  );
}

/** Ajustes: el link, cómo se ve la página, los boxes, los horarios, los precios, las reglas y Mercado Pago. */
export function SettingsPage() {
  useTitle('Ajustes');
  const settings = useSettings();
  const boxes = useBoxes();
  const ready = settings.data && boxes.data;
  const error = settings.error ?? boxes.error;
  return (
    <>
      <section className="page-head">
        <div>
          <h1>Ajustes</h1>
          <p className="muted">Los cambios se aplican enseguida en la agenda.</p>
        </div>
        <div className="head-actions">
          <a className="btn btn-ghost" href={PREVIEW_URL} target="_blank" rel="noopener">
            <Icon name="external" size={18} />
            Verla como profesional
          </a>
        </div>
      </section>
      {!ready && !error && <PageLoader />}
      {error && (
        <ErrorState
          error={error}
          onRetry={() => {
            settings.refetch();
            boxes.refetch();
          }}
        />
      )}
      <div className="settings-panels">
        <LinkPanel />
        <MpAccountPanel />
        <BrandingPanel />
        {ready && <BoxesPanel boxes={boxes.data} price={settings.data.pricePerHour} />}
        {ready && <MachinesPanel />}
        {ready && <SettingsForm settings={settings.data} />}
      </div>
    </>
  );
}
