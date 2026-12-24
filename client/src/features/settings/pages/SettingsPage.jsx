import { Link } from 'react-router';
import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErrorState, FormError, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { DAYS_SHORT, minToStr, strToMin } from '../../../shared/utils/format.js';
import { adminBoxesApi, useBoxes } from '../../boxes/index.js';
import { adminSettingsApi } from '../api/settings.api.js';
import { useSettings } from '../hooks/useSettings.js';
import { HolidaysField } from '../components/HolidaysField.jsx';
import { MpAccountPanel } from '../components/MpAccountPanel.jsx';
import { CategoriesPanel, MachinesPanel, BoxPhotosPanel } from '../components/CatalogPanels.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { invoicesApi, downloadInvoicePdf } from '../../invoices/api/invoices.api.js';
import { useSite } from '../../../shared/site/useSite.js';
import { Icon } from '../../../shared/ui/Icon.jsx';
import './settings.css';

const DURATIONS = [1, 2, 3, 4, 6];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** Precio propio de un box, o null si no tiene (se cobra el de la categoría de cada profesional). */
const boxPrice = (b) => (Number.isFinite(b.pricePerHour) ? b.pricePerHour : null);
const amountText = (n) => (n === null ? '' : String(n));

/**
 * Monto escrito como texto: acepta "280000", "280.000" y "$ 280.000" (los puntos de miles no se
 * confunden con decimales, y nada se borra solo). Vacío = null; mal escrito = NaN.
 */
function parseAmount(text) {
  const t = text.trim().replace(/^\$\s*/, '');
  if (t === '') return null;
  return Number(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t);
}
const isAmount = (n) => Number.isInteger(n) && n >= 0;

/** Pasa los ajustes al formato del formulario (horas como "08:00", números como texto). */
function toForm(s, boxes) {
  return {
    slotHours: String(s.slotHours),
    open: minToStr(s.openMin),
    close: minToStr(s.closeMin),
    openDays: s.openDays,
    openHolidays: s.openHolidays ?? [],
    closedDates: s.closedDates ?? [],
    pricePerHour: String(s.pricePerHour),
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
    privacyText: s.privacyText ?? '',
    billingCuit: s.billing?.cuit ?? '',
    billingName: s.billing?.businessName ?? '',
    billingAddress: s.billing?.address ?? '',
    billingPos: s.billing?.pointOfSale ? String(s.billing.pointOfSale) : '',
    boxes: Object.fromEntries(
      boxes.map((b) => [b.id, { name: b.name, desc: b.desc ?? '', price: amountText(boxPrice(b)) }]),
    ),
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
  if (f.privacyText.trim().length < 50) return { error: 'El aviso de datos personales es demasiado corto.' };
  const billingCuit = f.billingCuit.replace(/[\s-]/g, '');
  if (billingCuit && !/^\d{11}$/.test(billingCuit))
    return { error: 'La CUIT del consultorio tiene que tener 11 números.' };
  if (Object.values(f.boxes).some((b) => !b.name.trim()))
    return { error: 'Cada box tiene que tener un nombre.' };
  const badPrice = Object.values(f.boxes).find((b) => {
    const p = parseAmount(b.price);
    return p !== null && !isAmount(p);
  });
  if (badPrice)
    return {
      error: `Revisá el precio por hora de «${badPrice.name.trim()}»: un número sin centavos, o vacío para cobrar según la categoría.`,
    };
  return {
    patch: {
      slotHours,
      openMin,
      closeMin,
      openDays: f.openDays,
      openHolidays: f.openHolidays,
      closedDates: f.closedDates,
      pricePerHour,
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

function SettingsForm({ settings, boxes }) {
  const [f, setF] = useState(() => toForm(settings, boxes));
  const [problem, setProblem] = useState(null);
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
    mutationFn: async ({ patch, boxChanges }) => {
      await adminSettingsApi.update(patch);
      await Promise.all(boxChanges.map(([id, change]) => adminBoxesApi.update(id, change)));
    },
    onSuccess: () => {
      refresh();
      toast('Cambios guardados.');
    },
  });

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const setBox = (id, k) => (e) =>
    setF((x) => ({ ...x, boxes: { ...x.boxes, [id]: { ...x.boxes[id], [k]: e.target.value } } }));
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
    const boxChanges = boxes
      .map((b) => {
        const v = f.boxes[b.id];
        const change = {};
        if (v.name.trim() !== b.name) change.name = v.name.trim();
        if (v.desc.trim() !== (b.desc ?? '')) change.desc = v.desc.trim();
        const price = parseAmount(v.price);
        if (price !== boxPrice(b)) change.pricePerHour = price;
        return [b.id, change];
      })
      .filter(([, change]) => Object.keys(change).length);
    save.mutate({ patch, boxChanges });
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
      <div className="grid-3">
        {field('Precio por hora ($)', 'pricePerHour', {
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

      <h2 className="card-title">Boxes</h2>
      <p className="muted small">
        Si le ponés precio a un box, todas las profesionales pagan ese precio por hora en ese box. Si lo dejás
        vacío, cada una paga el de su categoría.
      </p>
      <div className="grid-3">
        {boxes.map((b) => (
          <div key={b.id} className="box-edit">
            <label className="field">
              <span>Nombre</span>
              <input type="text" value={f.boxes[b.id].name} onChange={setBox(b.id, 'name')} maxLength={60} />
            </label>
            <label className="field">
              <span>Precio por hora</span>
              <input
                type="text"
                inputMode="numeric"
                value={f.boxes[b.id].price}
                onChange={setBox(b.id, 'price')}
                placeholder="Según la categoría"
              />
            </label>
            <label className="field">
              <span>Qué tiene</span>
              <textarea
                rows={3}
                value={f.boxes[b.id].desc}
                onChange={setBox(b.id, 'desc')}
                maxLength={1000}
              />
            </label>
          </div>
        ))}
      </div>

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
      <MpAccountPanel />
      {ready && <CategoriesPanel />}
      {ready && <MachinesPanel />}
      {ready && <BoxPhotosPanel boxes={boxes.data} />}
      {ready && <SettingsForm settings={settings.data} boxes={boxes.data} />}
      {ready && <SiteDataPanel />}
    </>
  );
}
