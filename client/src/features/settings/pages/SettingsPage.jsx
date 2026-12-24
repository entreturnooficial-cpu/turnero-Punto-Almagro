import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { DAYS_SHORT, minToStr, strToMin } from '../../../shared/utils/format.js';
import { useBoxes } from '../../boxes/index.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { useSettings } from '../hooks/useSettings.js';
import { HolidaysField } from '../components/HolidaysField.jsx';
import { isAmount, parseAmount } from '../utils/amount.js';
import { SitePanel } from '../components/SitePanel.jsx';
import { BoxesPanel } from '../components/BoxesPanel.jsx';
import { PREVIEW_URL } from '../../../shared/preview.js';
import { PlanPanel } from '../../plan/index.js';
import { Seg } from '../../../shared/ui/Seg.jsx';
import { BillingPanel } from '../components/BillingPanel.jsx';
import { MpAccountPanel } from '../components/MpAccountPanel.jsx';
import { MachinesPanel } from '../components/CatalogPanels.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { downloadInvoicePdf } from '../../invoices/api/invoices.api.js';
import { useSite } from '../../../shared/site/useSite.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import './settings.css';

const DURATIONS = [1, 2, 3, 4, 5, 6, 8];
const PAY_CHOICES = [
  ['elige', 'Lo que elija'],
  ['sena', 'Una seña'],
  ['total', 'Todo'],
];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** Pasa los ajustes al formato del formulario (horas como "08:00", números como texto). */
function toForm(s) {
  return {
    slotHours: String(s.slotHours),
    open: minToStr(s.openMin),
    close: minToStr(s.closeMin),
    openDays: s.openDays,
    openHolidays: s.openHolidays ?? [],
    closedDates: s.closedDates ?? [],
    pricePerHour: String(s.pricePerHour),
    payChoice: s.payChoice ?? 'elige',
    depositPct: String(s.depositPct),
    cancelDays: String(s.cancelDays),
    lateRefundPct: String(s.lateRefundPct),
    terms: s.terms ?? '',
    bookingWeeksAhead: String(s.bookingWeeksAhead ?? 8),
    payWindowMin: String(s.payWindowMin ?? 15),
    maxBalances: s.maxBalances === null || s.maxBalances === undefined ? '' : String(s.maxBalances),
    depositCap: s.depositCap === null || s.depositCap === undefined ? '' : String(s.depositCap),
    depositNonRefundable: Boolean(s.depositNonRefundable),
    rescheduleMax: String(s.rescheduleMax ?? 1),
    rescheduleDaysBefore: String(s.rescheduleDaysBefore ?? 3),
  };
}

/** Revisa el formulario y arma el cambio para la API. Devuelve { error } o { patch }. */
function toPatch(f) {
  const openMin = strToMin(f.open);
  const closeMin = strToMin(f.close);
  const slotHours = Number(f.slotHours);
  const num = (v) => (v === '' ? NaN : Number(v));
  if (closeMin <= openMin) return { error: 'La hora de cierre tiene que ser posterior a la de apertura.' };
  if (closeMin - openMin < slotHours * 60)
    return { error: 'El horario de atención es más corto que un turno.' };
  if (!f.openDays.length) return { error: 'Elegí al menos un día de atención.' };
  const pricePerHour = num(f.pricePerHour);
  const depositPct = num(f.depositPct);
  const cancelDays = num(f.cancelDays);
  const lateRefundPct = num(f.lateRefundPct);
  if (!Number.isInteger(pricePerHour) || pricePerHour < 0) return { error: 'Revisá el precio por hora.' };
  if (!(depositPct >= 0 && depositPct <= 100))
    return { error: 'La seña tiene que ser un porcentaje entre 0 y 100.' };
  const depositCap = parseAmount(f.depositCap); // vacío = sin límite
  if (depositCap !== null && !isAmount(depositCap))
    return {
      error: 'Revisá hasta qué monto se paga con seña: un número sin centavos, o vacío para no poner límite.',
    };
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
  return {
    patch: {
      slotHours,
      openMin,
      closeMin,
      openDays: f.openDays,
      openHolidays: f.openHolidays,
      closedDates: f.closedDates,
      pricePerHour,
      payChoice: f.payChoice,
      depositPct,
      cancelDays,
      lateRefundPct,
      terms: f.terms.trim(),
      bookingWeeksAhead: weeks,
      payWindowMin: Number(f.payWindowMin),
      maxBalances: f.maxBalances === '' ? null : Number(f.maxBalances),
      depositCap,
      depositNonRefundable: f.depositNonRefundable,
      rescheduleMax: Number(f.rescheduleMax),
      rescheduleDaysBefore: days,
    },
  };
}

function SettingsForm({ settings }) {
  const [f, setF] = useState(() => toForm(settings));
  const [problem, setProblem] = useState(null);
  const toast = useToast();
  const refresh = useRefreshAll();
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
    save.mutate(patch);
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

      <h2 className="card-title">Precios y pagos</h2>
      <Seg
        label="Al reservar, el profesional paga"
        name="payChoice"
        options={PAY_CHOICES}
        value={f.payChoice}
        onChange={(payChoice) => setF((x) => ({ ...x, payChoice }))}
      />
      <div className="grid-3">
        {field('Precio general por hora ($)', 'pricePerHour', {
          type: 'number',
          min: 0,
          step: 500,
          inputMode: 'numeric',
        })}
        {field('Seña (%)', 'depositPct', { type: 'number', min: 0, max: 100, step: 5 })}
        {field('Seña solo hasta ($)', 'depositCap', { inputMode: 'numeric', placeholder: 'Sin límite' })}
      </div>
      <p className="muted small">
        Si una reserva, sumada a lo que la profesional todavía debe de otras, pasa ese monto, se paga
        completa. Vacío: sin límite.
      </p>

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

      <h2 className="card-title">Términos y condiciones</h2>
      <label className="field">
        <span>
          Un punto por línea. Si los cambiás, los profesionales los vuelven a aceptar en su próxima reserva.
        </span>
        <textarea rows={7} value={f.terms} onChange={set('terms')} maxLength={10000} />
      </label>

      <FormError>{problem ?? save.error?.message}</FormError>
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={save.isPending}>
          {save.isPending && <span className="spinner" aria-hidden="true" />}
          Guardar cambios
        </button>
      </div>
    </form>
  );
}

/** Bajar todos los datos del consultorio en un archivo, para tener una copia propia. */
function SiteDataPanel() {
  const toast = useToast();
  const { site } = useSite();
  const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
      await downloadInvoicePdf('/settings/export', `datos-${site.slug || 'consultorio'}-${day}.json`);
    } catch (err) {
      toast(`No se pudieron bajar los datos: ${err.message}`, { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel" aria-labelledby="site-data-title">
      <h2 className="card-title" id="site-data-title">
        Tus datos
      </h2>
      <p className="muted small">
        Bajá todos los datos del consultorio en un archivo: cuentas, reservas, pagos, facturas y ajustes (sin
        contraseñas). Sirve para tener una copia propia.
      </p>
      <button type="button" className="btn btn-ghost" onClick={download} disabled={busy}>
        <Icon name="download" size={18} />
        {busy ? 'Preparando el archivo…' : 'Bajar los datos'}
      </button>
    </section>
  );
}

/** Ajustes: horarios, precios, cancelaciones, reglas, términos, boxes y la cuenta de Mercado Pago. */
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
        <PlanPanel />
        <SitePanel />
        <MpAccountPanel />
        {ready && <BillingPanel billing={settings.data.billing} />}
        {ready && <BoxesPanel boxes={boxes.data} settings={settings.data} />}
        {ready && <MachinesPanel />}
        {ready && <SettingsForm settings={settings.data} />}
        {ready && <SiteDataPanel />}
      </div>
    </>
  );
}
