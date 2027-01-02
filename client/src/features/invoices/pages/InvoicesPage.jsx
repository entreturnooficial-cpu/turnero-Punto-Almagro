import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { TenantProfileDialog } from '../../tenants/components/TenantProfileDialog.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { addDays, fmtDateShort, hoursLabel, money, today } from '../../../shared/utils/format.js';
import { downloadInvoicePdf, invoicesApi } from '../api/invoices.api.js';
import { BillAll } from '../components/BillAll.jsx';
import {
  NO_MAIL,
  alsoSettled,
  canBill,
  creditNoteFileName,
  datesForRest,
  invoiceDates,
  invoiceFileName,
  issuedTo,
  lockReason,
  numberLabel,
  ofRange,
  rangeLabel,
  runProblem,
  sentence,
  toBill,
  turnsText,
} from '../utils/invoices.js';
import { usageLines } from '../utils/usage.js';

function lastMonth() {
  const [y, m] = today().split('-').map(Number);
  const month = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return {
    from: `${month}-01`,
    to: `${month}-${String(new Date(Date.UTC(y, m - 1, 0)).getUTCDate()).padStart(2, '0')}`,
  };
}
/** El último día que se puede facturar: ayer (un turno de hoy todavía se puede cancelar). */
const lastBillable = () => addDays(today(), -1);

/** Lo mismo que controla el servidor, para avisarlo al lado de las fechas sin consultarle. */
function rangeProblem(from, to) {
  if (!from || !to) return 'Elegí las dos fechas.';
  if (from > to) return '"Desde" tiene que ser anterior o igual a "hasta".';
  if (to > lastBillable())
    return 'La fecha "hasta" tiene que ser anterior a hoy: cada día se factura cuando ya terminó.';
  if ((Date.parse(to) - Date.parse(from)) / 86400000 + 1 > 366) return 'Elegí como mucho un año.';
  return null;
}

/** Al lado de un turno que ya está en una factura, según cómo está esa factura. */
const INVOICED = {
  emitida: 'ya facturado',
  incierta: 'en una factura en duda',
  revisar: 'en una factura para revisar',
};

const timeLabel = (minutes) =>
  `${Math.floor(minutes / 60)}${minutes % 60 ? `:${String(minutes % 60).padStart(2, '0')}` : ''}`;

const MODE = {
  apagado: ['Apagada', 'off'],
  prueba: ['Modo prueba (no vale fiscalmente)', 'test'],
  real: ['Facturación real', ''],
};

const STATUS = {
  emitida: ['Emitida', 'ok'],
  pendiente: ['Sin emitir', 'muted'],
  incierta: ['Se está confirmando con ARCA', 'warn'],
  rechazada: ['Rechazada por ARCA', 'danger'],
  revisar: ['Revisar', 'warn'],
};

/** Lo que contestó ARCA, en una línea: «10015: motivo | …» (el código 0 es un aviso nuestro). */
const notesText = (notes) =>
  (notes ?? []).map((n) => (n.codigo ? `${n.codigo}: ${n.mensaje}` : n.mensaje)).join(' | ');

function InvoiceState({ row }) {
  // Sin factura de estas fechas: «Sin emitir» solo si queda algo por facturar (si no, ya dice «Todo facturado»).
  if (!row.invoice) return row.reservations?.length ? <span className="badge muted">Sin emitir</span> : null;
  // Liberada después de revisarla con ARCA: el número no era suyo, así que está sin emitir.
  const freed =
    row.invoice.status === 'rechazada' &&
    row.invoice.notes?.length > 0 &&
    row.invoice.notes.every((n) => !n.codigo);
  const [text, tone] = freed
    ? STATUS.pendiente
    : (STATUS[row.invoice.status] ?? [row.invoice.status, 'muted']);
  return (
    <span className="invoice-result">
      <span className={`badge ${tone}`}>{text}</span>
      {/* Si ARCA la rechazó, ese número no se usó: le toca a la próxima factura. */}
      {row.invoice.number && row.invoice.status !== 'rechazada' && (
        <small className="muted">
          N.º {numberLabel(row.invoice.pointOfSale, row.invoice.number)}
          {row.invoice.cae ? ` · CAE ${row.invoice.cae}` : ''}
        </small>
      )}
      {row.invoice.notes?.length > 0 && row.invoice.status !== 'emitida' && (
        <small className="muted">{notesText(row.invoice.notes)}</small>
      )}
      {row.changed && (
        <small className="warn-text">El monto cambió después de facturar: revisalo con tu contador.</small>
      )}
    </span>
  );
}

/**
 * El cartel de seguridad antes de facturar: cuánto, a quién y por qué (las horas de cada espacio y de cada
 * máquina). Se arma con los nombres guardados en los turnos, así que un box o una máquina nuevos aparecen solos.
 * Con una factura «en duda» muestra la que quedó guardada: al confirmar, primero se le pregunta a ARCA si salió.
 */
function InvoiceConfirm({ row, from, to, mode, locked, busy, onOk, onClose }) {
  const pending = row?.invoice?.status === 'incierta';
  const source = pending ? row.invoice : row;
  const items = source?.items ?? [];
  const amount = source?.amount ?? 0;
  const lines = usageLines(items);
  const dates = pending ? invoiceDates(row.invoice) : { from, to };
  const period = row ? rangeLabel(dates.from, dates.to) : '';
  return (
    <ConfirmDialog
      open={Boolean(row)}
      title="Confirmar la factura"
      okLabel={`Sí, facturar ${money(amount)}`}
      busy={busy}
      okDisabled={Boolean(locked)}
      onOk={onOk}
      onClose={onClose}
    >
      {row && (
        <div className="invoice-confirm">
          <p>
            Le vas a facturar <strong>{money(amount)}</strong> a <strong>{row.tenant.name}</strong>
            {lines.length ? ' por:' : '.'}
          </p>
          {lines.length > 0 && (
            <ul>
              {lines.map((line, index) => (
                <li key={index}>
                  <strong>{hoursLabel(line.minutes)}</strong> de {line.label}
                </li>
              ))}
            </ul>
          )}
          {items.length > 0 && (
            <p className="small muted">
              {turnsText(items.length)} {period.startsWith('del ') ? period : `de ${period}`}.
            </p>
          )}
          {/* Se factura el turno entero, aunque deba una parte: que lo sepa antes de emitirla. */}
          {!pending && row.unpaid > 0 && (
            <p className="small warn-text">De esto, {money(row.unpaid)} todavía no se cobró.</p>
          )}
          {pending && (
            <p className="small warn-text">
              Esta factura quedó en duda: primero se le pregunta a ARCA si ya salió, para no hacerla dos
              veces.
            </p>
          )}
          {mode === 'real' && (
            <p className="small">
              Es una factura real: una vez emitida no se puede borrar (para anularla hace falta una nota de
              crédito).
            </p>
          )}
          {mode === 'prueba' && <p className="small muted">Modo prueba: no vale fiscalmente.</p>}
          {locked && <p className="small warn-text">{locked}</p>}
        </div>
      )}
    </ConfirmDialog>
  );
}

/** Cómo quedó una nota de crédito que se pidió y todavía no salió. */
const NOTE_STATUS = {
  incierta: 'La nota de crédito quedó en duda: volvé a tocar el botón en unos minutos para confirmarla.',
  rechazada: 'ARCA rechazó la nota de crédito.',
  revisar: 'La nota de crédito quedó para revisar: resolvela en «Para revisar con ARCA».',
};

/**
 * Facturas para anular, de cualquier fecha: las que tienen turnos que después se cancelaron y las que se
 * están anulando con la nota de crédito sin confirmar. Siguen vigentes hasta anularlas.
 */
function CreditNotesDue({ list, mode, busyId, onIssue }) {
  if (!list?.length) return null;
  return (
    <section className="panel stack credit-notes" aria-labelledby="credit-notes-title">
      <h2 id="credit-notes-title">Facturas para anular</h2>
      <p className="small muted">
        Ante ARCA estas facturas siguen vigentes hasta que salga la nota de crédito.
      </p>
      <ul>
        {list.map((due) => (
          <li key={due.id}>
            <div>
              <strong>{due.tenant.name}</strong> · factura N.º{' '}
              <span className="nowrap">{numberLabel(due.pointOfSale, due.number)}</span>{' '}
              {ofRange(due.from, due.to)}, por {money(due.amount)}
              {due.cancelled > 0 && (
                <div className="small warn-text">
                  {due.cancelled === 1 ? 'Se canceló 1' : `Se cancelaron ${due.cancelled}`} de{' '}
                  {turnsText(due.count)} ({money(due.cancelledAmount)}).
                </div>
              )}
              {NOTE_STATUS[due.status] && (
                <div className="small">
                  {NOTE_STATUS[due.status]}
                  {due.notes ? ` ${due.notes}` : ''}
                </div>
              )}
            </div>
            {due.status !== 'revisar' && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={mode === 'apagado' || Boolean(busyId)}
                onClick={() => onIssue(due.id)}
              >
                {busyId === due.id && <span className="spinner" aria-hidden="true" />}
                {due.status === 'incierta' ? 'Confirmar con ARCA' : 'Hacer nota de crédito'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Cómo quedó una factura que ARCA no confirmó: no se sabe si salió, así que sus turnos no están facturados. */
const UNCONFIRMED = { incierta: 'en duda', revisar: 'para revisar' };

/** Una factura emitida de la tabla, como la necesita el cartel de anular. */
const toVoidFrom = (tenant, invoice) => ({
  id: invoice.id,
  tenant,
  pointOfSale: invoice.pointOfSale,
  number: invoice.number,
  amount: invoice.amount,
  count: invoice.reservations?.length ?? 0,
  cancelled: 0,
});

/** El cartel antes de anular: qué factura, por cuánto y qué pasa con los turnos que no se cancelaron. */
function CreditNoteConfirm({ due, mode, busy, onOk, onClose }) {
  const kept = due ? due.count - due.cancelled : 0;
  return (
    <ConfirmDialog
      open={Boolean(due)}
      title="Anular la factura"
      okLabel="Sí, hacer la nota de crédito"
      danger
      busy={busy}
      onOk={onOk}
      onClose={onClose}
    >
      {due && (
        <div className="invoice-confirm">
          <p>
            Vas a anular la factura N.º {numberLabel(due.pointOfSale, due.number)} de{' '}
            <strong>{due.tenant.name}</strong> con una nota de crédito por{' '}
            <strong>{money(due.amount)}</strong>, el total de la factura.
          </p>
          {kept > 0 && due.cancelled === 0 && (
            <p>
              {kept === 1 ? 'Su turno queda' : `Sus ${kept} turnos quedan`} sin facturar: corregí lo que esté
              mal y volvé a facturar.
            </p>
          )}
          {kept > 0 && due.cancelled > 0 && (
            <p>
              {kept === 1
                ? 'El turno que no se canceló queda sin facturar: después volvé a facturarlo.'
                : `Los ${kept} turnos que no se cancelaron quedan sin facturar: después volvé a facturarlos.`}
            </p>
          )}
          {mode === 'real' && (
            <p className="small">Es una nota de crédito real: una vez emitida no se puede borrar.</p>
          )}
          {mode === 'prueba' && <p className="small muted">Modo prueba: no vale fiscalmente.</p>}
        </div>
      )}
    </ConfirmDialog>
  );
}

/** Un cuadro de arriba: las que quedaron sin confirmar con ARCA, sean de las fechas que sean, y el botón para resolverlas. */
function Unconfirmed({ id, title, text, list, button, disabled = false, onPick }) {
  if (!list?.length) return null;
  return (
    <section className="panel stack credit-notes" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="small muted">{text}</p>
      <ul>
        {list.map((item) => (
          <li key={item.id}>
            <div>
              <strong>{item.tenant.name}</strong> · {item.kind === 'nota' ? 'nota de crédito' : 'factura'} N.º{' '}
              <span className="nowrap">{numberLabel(item.pointOfSale, item.number)}</span>{' '}
              {ofRange(item.from, item.to)}, por {money(item.amount)}
            </div>
            <button
              type="button"
              className="btn btn-primary"
              disabled={disabled}
              onClick={() => onPick(item)}
            >
              {button}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * El cartel de «Revisar con ARCA»: lo que se mandó al lado de lo que tiene ARCA, y lo único que corresponde hacer.
 * Lo decide el servidor, para no facturar dos veces ni perder una factura.
 */
function ReviewDialog({ item, busy, onResolve, onClose }) {
  const q = useQuery({
    queryKey: ['invoice-review', item?.id],
    queryFn: () => invoicesApi.review(item.id),
    enabled: Boolean(item),
    gcTime: 0,
    staleTime: 0,
  });
  const r = q.data;
  const ready = r?.status === 'ok' && !q.isFetching;
  const link = r?.action === 'vincular';
  const date = (iso) => (iso ? iso.split('-').reverse().join('/') : 'sin fecha');
  const what = item?.kind === 'nota' ? 'nota de crédito' : 'factura';
  return (
    <ConfirmDialog
      open={Boolean(item)}
      title="Revisar con ARCA"
      okLabel={!ready ? 'Consultando…' : link ? 'Sí, vincularla' : 'Sí, liberarla'}
      busy={busy}
      okDisabled={!ready}
      onOk={() => onResolve(r.action)}
      onClose={onClose}
    >
      {item && q.isFetching && <PageLoader />}
      {item && !q.isFetching && (q.error || r?.status === 'error') && (
        <p className="warn-text">No se pudo consultar a ARCA: {sentence(q.error?.message ?? r.motivo)}</p>
      )}
      {item && ready && (
        <div className="invoice-confirm">
          <p>Con el número {numberLabel(r.pointOfSale, r.number)}:</p>
          <ul>
            <li>
              <strong>Lo que mandaste:</strong> CUIT {r.ours.docNro}, {money(r.ours.total)}, del{' '}
              {date(r.ours.fecha)}
            </li>
            <li>
              <strong>Lo que tiene ARCA:</strong>{' '}
              {r.arca
                ? `CUIT ${r.arca.docNro}, ${money(r.arca.total)}, del ${date(r.arca.fecha)}`
                : 'ningún comprobante con ese número'}
            </li>
          </ul>
          <p>
            {link
              ? `Es la misma ${what}: sí salió. Al vincularla queda como emitida, con los datos de ARCA.`
              : `No es esta ${what}: la tuya no salió con ese número. Al liberarla vas a poder hacerla de nuevo.`}
          </p>
        </div>
      )}
    </ConfirmDialog>
  );
}

/** Lo que quedó de reservas canceladas: no entra en las facturas, así que se muestra aparte. */
function KeptMoney({ list }) {
  if (!list?.length) return null;
  const total = list.reduce((sum, r) => sum + r.amount, 0);
  const date = (iso) => iso.split('-').reverse().join('/');
  return (
    <div className="credit-notes">
      <h2>Plata que quedó por cancelaciones</h2>
      <p className="small muted">
        {money(total)} de reservas canceladas entre estas fechas. No está en ninguna factura: preguntale a tu
        contador si se factura y con qué concepto.
      </p>
      <details>
        <summary>{list.length === 1 ? '1 reserva' : `${list.length} reservas`}</summary>
        <ul>
          {list.map((r) => (
            <li key={r.id}>
              <div>
                <strong>{r.tenant.name}</strong> · {r.space}, turno del {date(r.date)}
                <div className="small muted">Se canceló el {date(r.cancelledOn)}</div>
              </div>
              <span>{money(r.amount)}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function creditNoteMessage(r) {
  if (r.status === 'emitida') return 'Listo: la factura quedó anulada con la nota de crédito.';
  if (r.status === 'incierta')
    return 'ARCA no contestó y la nota de crédito quedó en duda: volvé a probar en unos minutos.';
  if (r.status === 'rechazada') return `ARCA rechazó la nota de crédito: ${sentence(r.motivo)}`;
  return `No se pudo hacer la nota de crédito: ${sentence(r.motivo)}`;
}

/**
 * Facturación: una Factura C por profesional y por mes, con sus turnos cumplidos (enteros, aunque deba una parte).
 * El modo (apagado / prueba / real) lo define el servidor con ARCA_MODE.
 */
export function InvoicesPage() {
  useTitle('Facturación');
  const toast = useToast();
  // picked: las eligió un botón para una sola profesional, no ella a mano. Son las que había antes, para volver.
  const [dates, setDates] = useState(lastMonth);
  const { from, to, picked } = dates;
  const problem = rangeProblem(from, to);
  const valid = !problem;
  const [editingTenant, setEditingTenant] = useState(null);
  // A quién se le está por facturar (el cartel de confirmación muestra su fila con los datos al día).
  const [confirmingId, setConfirmingId] = useState(null);
  const [voidingId, setVoidingId] = useState(null);
  const [reviewingId, setReviewingId] = useState(null);
  const refresh = useRefreshAll();
  const q = useQuery({
    queryKey: ['invoices', from, to],
    queryFn: () => invoicesApi.overview(from, to),
    enabled: valid,
  });
  const downloadMonth = () =>
    downloadInvoicePdf('/invoices/pdf', `Facturas ${rangeLabel(from, to, true)}.pdf`, { from, to });
  const download = (action) =>
    action.catch((err) => toast(`No se pudo descargar el PDF: ${err.message}`, { kind: 'error' }));
  const run = useMutation({
    mutationFn: ({ from, to, tenant, expected }) => invoicesApi.run({ from, to, tenant, expected }),
    onSuccess: (r, value) => {
      const problem = runProblem(r, value);
      const issued = issuedTo(r, value.tenant);
      const noMail = issued?.mailed === false;
      const others = alsoSettled(r, value.tenant);
      const text = [
        problem ?? (issued ? 'Listo: 1 emitida.' : 'No había nada nuevo para facturar.'),
        ...(noMail ? [NO_MAIL] : []),
        ...others.map((x) => x.text),
      ].join(' ');
      const bad = Boolean(problem) || noMail || others.some((x) => x.bad);
      toast(text, { kind: bad ? 'error' : issued ? 'ok' : 'info', long: bad || others.length > 0 });
      if (issued)
        download(
          downloadInvoicePdf(`/invoices/${issued.id}/pdf`, invoiceFileName(value.name, value.from, value.to)),
        );
    },
    onError: (err) => toast(err.message, { kind: 'error' }),
    // El cartel se cierra ya: con poca señal quedaba trabado. «Facturar» sí espera la lista nueva, para no tocarlo con la vieja.
    onSettled: () => {
      setConfirmingId(null);
      return refresh();
    },
  });
  const creditNote = useMutation({
    mutationFn: (id) => invoicesApi.creditNote(id),
    onSuccess: (r) => toast(creditNoteMessage(r), { kind: r.status === 'emitida' ? 'ok' : 'error' }),
    onError: (err) => toast(err.message, { kind: 'error' }),
    onSettled: () => {
      setVoidingId(null);
      refresh();
    },
  });
  const resolve = useMutation({
    mutationFn: ({ id, action }) => invoicesApi.resolveReview(id, action),
    onSuccess: (r) =>
      toast(
        r.status !== 'ok'
          ? `No se pudo resolver: ${sentence(r.motivo)}`
          : r.action === 'vincular'
            ? 'Listo: quedó emitida, con los datos de ARCA.'
            : 'Listo: quedó liberada. Ya la podés hacer de nuevo.',
        { kind: r.status === 'ok' ? 'ok' : 'error' },
      ),
    onError: (err) => toast(err.message, { kind: 'error' }),
    onSettled: () => {
      setReviewingId(null);
      refresh();
    },
  });
  const test = useMutation({
    mutationFn: invoicesApi.test,
    onSuccess: (r) =>
      toast(
        r.mode === 'apagado'
          ? 'La facturación está apagada en el servidor.'
          : r.ok
            ? `Conexión con ARCA correcta. Último comprobante del punto de venta ${r.pointOfSale}: ${r.lastNumber}.`
            : `La conexión con ARCA no anda: ${sentence(r.error?.mensaje)}`,
        { kind: r.ok ? 'ok' : 'error' },
      ),
    onError: (err) => toast(err.message, { kind: 'error' }),
  });

  const data = q.data;
  const mode = data?.mode;
  const [modeText, modeTone] = mode ? (MODE[mode] ?? MODE.apagado) : [];
  const rows = data?.rows ?? [];
  const reviewing = data?.reviews?.find((item) => item.id === reviewingId) ?? null;
  const voidable = [
    ...(data?.creditNotesDue ?? []),
    ...rows.flatMap((r) =>
      [r.invoice, ...(r.billed ?? [])]
        .filter((invoice) => invoice?.status === 'emitida')
        .map((invoice) => toVoidFrom(r.tenant, invoice)),
    ),
  ];
  const voiding = voidable.find((due) => due.id === voidingId) ?? null;
  /** «Anular» al lado de una factura emitida, salvo que ya esté arriba, en «Facturas para anular». */
  const voidButton = (id) =>
    !data?.creditNotesDue?.some((due) => due.id === id) && (
      <button
        type="button"
        className="btn btn-ghost"
        disabled={mode === 'apagado' || creditNote.isPending}
        onClick={() => setVoidingId(id)}
      >
        Anular
      </button>
    );
  /** Pone las fechas de una factura de esa profesional, y al cargarlas va hasta su fila. */
  const showNext = useRef(null);
  const table = useRef(null);
  const showDates = (tenant, { from, to }) => {
    showNext.current = tenant.id;
    setDates((d) => ({ from, to, picked: d.picked ?? { from: d.from, to: d.to } }));
  };
  /** Las de los turnos que le faltan facturar. */
  const pickDates = (row) => {
    showDates(row.tenant, datesForRest(row));
    toast(`Elegimos las fechas de esos turnos: ahora facturale a ${row.tenant.name}.`, { kind: 'info' });
  };
  /** Las de una que quedó en duda. */
  const showDoubt = (tenant, bill) => {
    showDates(tenant, bill);
    toast('Elegimos esas fechas: tocá «Facturar», que primero le pregunta a ARCA si ya salió.', {
      kind: 'info',
      long: true,
    });
  };
  useEffect(() => {
    if (!data || !showNext.current) return;
    const row = table.current?.querySelector(`[data-tenant="${showNext.current}"]`);
    showNext.current = null;
    row?.scrollIntoView?.({ block: 'start' }); // arriba: en un celular chico el aviso tapaba justo «Facturar»
    row?.querySelector('.btn-primary')?.focus({ preventScroll: true });
  }, [data]);
  const total = rows.reduce((s, r) => s + (r.allAmount ?? r.amount), 0);
  // Si al volver a cargar la fila ya no tiene nada para facturar, el cartel se cierra solo.
  const confirming = confirmingId
    ? (rows.find((r) => r.tenant.id === confirmingId && canBill(r)) ?? null)
    : null;
  const confirmRun = () => {
    if (!confirming) return;
    const { tenant, name, amount, reservations } = toBill(confirming);
    // expected: lo que dice el cartel. Si cambió en el medio, el servidor no factura nada y avisa.
    run.mutate({ from, to, tenant, name, expected: { amount, reservations } });
  };

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Facturación</h1>
          <p className="muted">
            Una Factura C por profesional con lo que usó entre las fechas que elijas.{' '}
            {mode && <span className={`invoice-mode ${modeTone}`}>{modeText}</span>}
          </p>
        </div>
        <div className="head-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => test.mutate()}
            disabled={test.isPending}
          >
            {test.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Icon name="refresh" size={18} />
            )}
            Probar la conexión con ARCA
          </button>
        </div>
      </section>

      {/* ARCA tiene ese número con otros datos: sus turnos quedan trabados hasta resolverla. */}
      <Unconfirmed
        id="reviews-title"
        title="Para revisar con ARCA"
        text="No se pudo confirmar si estos comprobantes salieron. Mientras tanto, sus turnos no se pueden facturar."
        list={data?.reviews}
        button="Revisar con ARCA"
        disabled={mode === 'apagado'}
        onPick={(item) => setReviewingId(item.id)}
      />
      {/* Se reintentan solas antes de la próxima, y pueden terminar rechazadas: que se sepa que están. */}
      <Unconfirmed
        id="doubts-title"
        title="Facturas en duda"
        text="ARCA no contestó cuando se hicieron y no se sabe si salieron. Antes de hacer cualquier otra, el sistema se lo pregunta."
        list={data?.doubts}
        button="Ver esas fechas"
        onPick={(item) => showDoubt(item.tenant, item)}
      />
      <CreditNotesDue
        list={data?.creditNotesDue}
        mode={mode}
        busyId={creditNote.isPending ? creditNote.variables : null}
        onIssue={setVoidingId}
      />

      <section className="panel stack">
        <div className="invoice-month">
          {['from', 'to'].map((field) => (
            <label className="field" key={field}>
              <span>{field === 'from' ? 'Desde' : 'Hasta'}</span>
              <input
                type="date"
                value={dates[field]}
                max={lastBillable()}
                onChange={(e) => setDates({ from, to, [field]: e.target.value })}
              />
            </label>
          ))}
          {problem && <span className="warn-text">{problem}</span>}
          {picked && (
            <button type="button" className="link-btn" onClick={() => setDates(picked)}>
              Volver a las fechas de antes
            </button>
          )}
        </div>
        {mode === 'apagado' && (
          <p className="small muted">
            Para prenderla hace falta el certificado de ARCA en el servidor. Mientras tanto podés ver qué se
            facturaría. Los datos del consultorio se cargan en{' '}
            <Link to="/admin/ajustes">Ajustes → Facturación</Link>.
          </p>
        )}
        {data?.emitterMissing && (
          <p className="small warn-text">
            Todavía no se puede facturar: faltan datos del consultorio ({data.emitterMissing}). Cargalos en{' '}
            <Link to="/admin/ajustes">Ajustes → Facturación</Link>.
          </p>
        )}
        {valid && q.isPending && <PageLoader />}
        {valid && q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
        {(data?.hasIssued ||
          rows.some(
            (r) => r.invoice?.status === 'emitida' || r.billed?.some((bill) => !UNCONFIRMED[bill.status]),
          )) && (
          <button type="button" className="btn btn-ghost" onClick={() => download(downloadMonth())}>
            Descargar todas (PDF)
          </button>
        )}
        {/* Con las fechas de una sola no va: a las demás les haría una factura de esos días sueltos. */}
        {valid && data && !picked && (
          <BillAll
            rows={rows}
            mode={mode}
            emitterMissing={data.emitterMissing}
            from={from}
            to={to}
            disabled={run.isPending}
            onDownload={() => download(downloadMonth())}
          />
        )}
        {valid &&
          data &&
          (rows.length ? (
            <div className="table-wrap" ref={table}>
              <table className="invoice-table">
                <thead>
                  <tr>
                    <th>Profesional</th>
                    <th>Horas</th>
                    <th>Monto</th>
                    <th>Factura</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const lock = lockReason(r, mode, data.emitterMissing);
                    const doubts = (r.billed ?? []).filter((bill) => UNCONFIRMED[bill.status]);
                    const billed = (r.billed ?? []).filter((bill) => !UNCONFIRMED[bill.status]);
                    return (
                      <tr key={r.tenant.id} data-tenant={r.tenant.id}>
                        <td>
                          <strong>{r.tenant.name}</strong>
                          <details>
                            <summary>
                              {turnsText((r.allItems ?? r.items ?? []).length)} ·{' '}
                              {hoursLabel(Math.round((r.allHours ?? r.hours) * 60))}
                            </summary>
                            <ul>
                              {(r.allItems ?? r.items ?? []).map((item, index) => (
                                <li key={index}>
                                  {fmtDateShort(item.date)} · {item.space} · {timeLabel(item.start)} a{' '}
                                  {timeLabel(item.end)} · {money(item.amount)}
                                  {item.machines?.length ? ` · con ${item.machines.join(', ')}` : ''}
                                  {(item.rentals ?? []).map(
                                    (m) => ` · con ${m.name} de ${timeLabel(m.start)} a ${timeLabel(m.end)}`,
                                  )}
                                  {item.invoiced ? ` · ${INVOICED[item.invoiced]}` : ''}
                                </li>
                              ))}
                            </ul>
                          </details>
                          <div className="small muted">
                            {r.tenant.cuit ? `CUIT ${r.tenant.cuit}` : 'Sin CUIT'}
                          </div>
                        </td>
                        <td className="invoice-hours">
                          {hoursLabel(Math.round((r.allHours ?? r.hours) * 60))}
                        </td>
                        <td className="invoice-amount">
                          {money(r.allAmount ?? r.amount)}
                          {r.amount > 0 && r.amount !== (r.allAmount ?? r.amount) && (
                            <div className="small muted">Falta facturar {money(r.amount)}</div>
                          )}
                          {r.unpaid > 0 && (
                            <div className="small warn-text">{money(r.unpaid)} sin cobrar</div>
                          )}
                        </td>
                        <td className="invoice-cell">
                          <div className="invoice-head">
                            <InvoiceState row={r} />
                            <div className="row-actions">
                              {r.invoice?.status === 'emitida' && (
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  onClick={() =>
                                    download(
                                      downloadInvoicePdf(
                                        `/invoices/${r.invoice.id}/pdf`,
                                        invoiceFileName(
                                          r.tenant.name,
                                          invoiceDates(r.invoice).from,
                                          invoiceDates(r.invoice).to,
                                        ),
                                      ),
                                    )
                                  }
                                >
                                  PDF
                                </button>
                              )}
                              {r.invoice?.status === 'emitida' && voidButton(r.invoice.id)}
                              {canBill(r) && (
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={Boolean(lock) || run.isPending}
                                  title={lock ?? undefined}
                                  onClick={() => setConfirmingId(r.tenant.id)}
                                >
                                  {run.isPending && run.variables?.tenant === r.tenant.id && (
                                    <span className="spinner" aria-hidden="true" />
                                  )}
                                  {lock && <Icon name="lock" size={16} />}
                                  Facturar
                                </button>
                              )}
                            </div>
                          </div>
                          {!r.reservations?.length &&
                            (!r.invoice || r.invoice.status === 'emitida') &&
                            !doubts.length && <div>Todo facturado</div>}
                          {doubts.map((bill) => (
                            <div key={bill.id} className="small invoice-head invoice-billed">
                              <span className="warn-text">
                                {turnsText(bill.count)} {bill.count === 1 ? 'está' : 'están'} en la factura{' '}
                                <span className="nowrap">
                                  N.º {numberLabel(bill.pointOfSale, bill.number)}
                                </span>{' '}
                                {ofRange(bill.from, bill.to)}, que quedó {UNCONFIRMED[bill.status]} con ARCA.
                              </span>
                              <div className="row-actions">
                                {bill.status === 'revisar' ? (
                                  <button
                                    type="button"
                                    className="btn btn-ghost"
                                    disabled={mode === 'apagado'}
                                    onClick={() => setReviewingId(bill.id)}
                                  >
                                    Revisar con ARCA
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-ghost"
                                    onClick={() => showDoubt(r.tenant, bill)}
                                  >
                                    Ver esas fechas
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                          {billed.map((bill) => (
                            <div key={bill.id} className="small invoice-head invoice-billed">
                              <span>
                                {r.invoice || doubts.length
                                  ? 'También en otra factura'
                                  : 'Ya facturado en otra factura'}
                                :{' '}
                                <span className="nowrap">
                                  N.º {numberLabel(bill.pointOfSale, bill.number)}
                                </span>
                              </span>
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="btn btn-ghost"
                                  onClick={() =>
                                    download(
                                      downloadInvoicePdf(
                                        `/invoices/${bill.id}/pdf`,
                                        invoiceFileName(r.tenant.name, bill.from, bill.to),
                                      ),
                                    )
                                  }
                                >
                                  PDF
                                </button>
                                {voidButton(bill.id)}
                              </div>
                            </div>
                          ))}
                          {r.invoice?.status === 'emitida' && r.reservations?.length > 0 && (
                            <div className="small invoice-head invoice-billed">
                              <span>
                                {r.reservations.length === 1
                                  ? 'Hay 1 turno de estas fechas que no estaba cuando facturaste: va'
                                  : `Hay ${r.reservations.length} turnos de estas fechas que no estaban cuando facturaste: van`}{' '}
                                en otra factura.
                              </span>
                              <div className="row-actions">
                                <button type="button" className="btn btn-ghost" onClick={() => pickDates(r)}>
                                  Elegir esas fechas
                                </button>
                              </div>
                            </div>
                          )}
                          {r.invoice?.status !== 'emitida' && r.missing && (
                            <div className="small">
                              <span className="warn-text">Para facturarle falta: {r.missing}.</span>{' '}
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => setEditingTenant(r.tenant)}
                              >
                                Completar datos
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={2}>
                      Total {rangeLabel(from, to).startsWith('del ') ? '' : 'de '}
                      {rangeLabel(from, to)}
                    </th>
                    <th>{money(total)}</th>
                    <th />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p className="empty">
              No hay turnos{' '}
              {rangeLabel(from, to).startsWith('del ')
                ? `entre el ${from.split('-').reverse().join('/')} y el ${to.split('-').reverse().join('/')}`
                : `en ${rangeLabel(from, to)}`}
              .
            </p>
          ))}
        <KeptMoney list={data?.kept} />
        {data?.voided?.length > 0 && (
          <div className="credit-notes">
            <h2>Facturas anuladas</h2>
            <ul>
              {data.voided.map((v) => (
                <li key={v.id}>
                  <div>
                    <strong>{v.tenant.name}</strong> · factura N.º{' '}
                    <span className="nowrap">{numberLabel(v.pointOfSale, v.number)}</span>{' '}
                    {ofRange(v.from, v.to)}, por {money(v.amount)}
                    <div className="small muted">
                      Anulada con la nota de crédito N.º {numberLabel(v.pointOfSale, v.creditNoteNumber)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() =>
                      download(
                        downloadInvoicePdf(
                          `/invoices/${v.id}/credit-note/pdf`,
                          creditNoteFileName(v.tenant.name, v.from, v.to),
                        ),
                      )
                    }
                  >
                    PDF de la nota
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {editingTenant && (
        <TenantProfileDialog user={editingTenant} billingOnly onClose={() => setEditingTenant(null)} />
      )}
      <InvoiceConfirm
        row={confirming}
        from={from}
        to={to}
        mode={mode}
        locked={confirming ? lockReason(confirming, mode, data?.emitterMissing) : null}
        busy={run.isPending}
        onOk={confirmRun}
        onClose={() => setConfirmingId(null)}
      />
      <ReviewDialog
        item={reviewing}
        busy={resolve.isPending}
        onResolve={(action) => resolve.mutate({ id: reviewing.id, action })}
        onClose={() => setReviewingId(null)}
      />
      <CreditNoteConfirm
        due={voiding}
        mode={mode}
        busy={creditNote.isPending}
        onOk={() => creditNote.mutate(voiding.id)}
        onClose={() => setVoidingId(null)}
      />
    </>
  );
}
