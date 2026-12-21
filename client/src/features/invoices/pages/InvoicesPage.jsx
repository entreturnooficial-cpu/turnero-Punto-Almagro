import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { TenantProfileDialog } from '../../tenants/components/TenantProfileDialog.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { MONTHS, hoursLabel, money, today } from '../../../shared/utils/format.js';
import { downloadInvoicePdf, invoicesApi } from '../api/invoices.api.js';

/** El mes anterior (lo que normalmente se factura). */
function lastMonth() {
  const [y, m] = today().split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
const monthLabel = (period) => {
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[m - 1].toLowerCase()} de ${y}`;
};
/** "Factura - Laura Gómez - noviembre de 2026.pdf": la profesional y el mes, igual que lo nombra el servidor. */
const invoiceFileName = (name, period) => `Factura - ${name} - ${monthLabel(period)}.pdf`;

const timeLabel = (minutes) =>
  `${Math.floor(minutes / 60)}${minutes % 60 ? `:${String(minutes % 60).padStart(2, '0')}` : ''}`;
const itemDate = (date) =>
  new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`))
    .replace('.', '');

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

function InvoiceState({ row }) {
  if (!row.invoice) return <span className="badge muted">Sin emitir</span>;
  const [text, tone] = STATUS[row.invoice.status] ?? [row.invoice.status, 'muted'];
  return (
    <span className="invoice-result">
      <span className={`badge ${tone}`}>{text}</span>
      {row.invoice.number && (
        <small className="muted">
          N.º {String(row.invoice.pointOfSale).padStart(5, '0')}-{String(row.invoice.number).padStart(8, '0')}
          {row.invoice.cae ? ` · CAE ${row.invoice.cae}` : ''}
        </small>
      )}
      {row.invoice.notes && row.invoice.status !== 'emitida' && (
        <small className="muted">{row.invoice.notes}</small>
      )}
      {row.changed && (
        <small className="warn-text">El monto cambió después de facturar: revisalo con tu contador.</small>
      )}
    </span>
  );
}

function runMessage(r) {
  if (r.error) return r.error.mensaje;
  const parts = [];
  if (r.emitidas.length) parts.push(`${r.emitidas.length} emitida${r.emitidas.length === 1 ? '' : 's'}`);
  if (r.faltan.length) parts.push(`${r.faltan.length} con datos incompletos`);
  if (r.rechazadas.length)
    parts.push(`${r.rechazadas.length} rechazada${r.rechazadas.length === 1 ? '' : 's'}`);
  if (r.inciertas.length) parts.push(`${r.inciertas.length} por confirmar`);
  if (r.revisar.length) parts.push(`${r.revisar.length} para revisar`);
  if (r.sinIntentar.length) parts.push(`${r.sinIntentar.length} quedaron para la próxima`);
  return parts.length ? `Listo: ${parts.join(', ')}.` : 'No había nada nuevo para facturar.';
}

/** Por qué no se le puede facturar a esta fila todavía, o null si se puede. */
function lockReason(row, mode, emitterMissing) {
  if (mode === 'apagado') return 'La facturación está apagada en el servidor.';
  if (emitterMissing) return 'Faltan datos del consultorio para la factura.';
  // Una factura «incierta» ya se mandó a ARCA: se concilia aunque falten datos de la profesional.
  if (row.missing && row.invoice?.status !== 'incierta')
    return 'Faltan datos de la profesional para la factura.';
  return null;
}

/**
 * Facturación: una Factura C por profesional y por mes, con lo que pagó por sus turnos cumplidos.
 * El modo (apagado / prueba / real) lo define el servidor con ARCA_MODE.
 */
export function InvoicesPage() {
  useTitle('Facturación');
  const toast = useToast();
  const [period, setPeriod] = useState(lastMonth);
  const [editingTenant, setEditingTenant] = useState(null);
  const q = useQuery({ queryKey: ['invoices', period], queryFn: () => invoicesApi.overview(period) });
  const downloadMonth = (value) =>
    downloadInvoicePdf('/invoices/pdf', `Facturas ${monthLabel(value)}.pdf`, { period: value });
  const download = (action) =>
    action.catch((err) => toast(`No se pudo descargar el PDF: ${err.message}`, { kind: 'error' }));
  const run = useMutation({
    mutationFn: ({ period: selectedPeriod, tenant }) => invoicesApi.run({ period: selectedPeriod, tenant }),
    onSuccess: (r, value) => {
      q.refetch();
      toast(runMessage(r), { kind: r.error ? 'error' : 'ok' });
      const issued = r.emitidas.find((item) => item.tenantId === value.tenant);
      if (issued)
        download(downloadInvoicePdf(`/invoices/${issued.id}/pdf`, invoiceFileName(value.name, value.period)));
    },
    onError: (err) => toast(err.message, { kind: 'error' }),
  });
  const test = useMutation({
    mutationFn: invoicesApi.test,
    onSuccess: (r) =>
      toast(
        r.mode === 'apagado'
          ? 'La facturación está apagada en el servidor.'
          : r.ok
            ? `Conexión con ARCA correcta. Último comprobante del punto de venta ${r.pointOfSale}: ${r.lastNumber}.`
            : `ARCA respondió con un problema: ${r.error?.mensaje}`,
        { kind: r.ok ? 'ok' : 'error' },
      ),
    onError: (err) => toast(err.message, { kind: 'error' }),
  });

  const data = q.data;
  const mode = data?.mode ?? 'apagado';
  const [modeText, modeTone] = MODE[mode] ?? MODE.apagado;
  const rows = data?.rows ?? [];
  const total = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Facturación</h1>
          <p className="muted">
            Una Factura C por profesional y por mes.{' '}
            <span className={`invoice-mode ${modeTone}`}>{modeText}</span>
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

      <section className="panel stack">
        <div className="invoice-month">
          <label className="field">
            <span>Mes</span>
            <input
              type="month"
              value={period}
              max={today().slice(0, 7)}
              onChange={(e) => e.target.value && setPeriod(e.target.value)}
            />
          </label>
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
        {q.isPending && <PageLoader />}
        {q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
        {rows.some((r) => r.invoice?.status === 'emitida') && (
          <button type="button" className="btn btn-ghost" onClick={() => download(downloadMonth(period))}>
            Descargar todas (PDF)
          </button>
        )}
        {data &&
          (rows.length ? (
            <div className="table-wrap">
              <table>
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
                    return (
                      <tr key={r.tenant.id}>
                        <td>
                          <strong>{r.tenant.name}</strong>
                          <details>
                            <summary>
                              {(r.items ?? []).length} turnos · {hoursLabel(Math.round(r.hours * 60))}
                            </summary>
                            <ul>
                              {(r.items ?? []).map((item, index) => (
                                <li key={index}>
                                  {itemDate(item.date)} · {item.space} · {timeLabel(item.start)} a{' '}
                                  {timeLabel(item.end)} · {money(item.amount)}
                                  {item.machines?.length ? ` · con ${item.machines.join(', ')}` : ''}
                                </li>
                              ))}
                            </ul>
                          </details>
                          <div className="small muted">
                            {r.tenant.cuit ? `CUIT ${r.tenant.cuit}` : 'Sin CUIT'}
                          </div>
                        </td>
                        <td>{hoursLabel(Math.round(r.hours * 60))}</td>
                        <td>{money(r.amount)}</td>
                        <td>
                          <InvoiceState row={r} />
                          {r.invoice?.status !== 'emitida' && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={Boolean(lock) || run.isPending}
                              title={lock ?? undefined}
                              onClick={() => run.mutate({ period, tenant: r.tenant.id, name: r.tenant.name })}
                            >
                              {run.isPending && run.variables?.tenant === r.tenant.id && (
                                <span className="spinner" aria-hidden="true" />
                              )}
                              {lock && <Icon name="lock" size={16} />}
                              Facturar
                            </button>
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
                          {r.invoice?.status === 'emitida' && (
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() =>
                                download(
                                  downloadInvoicePdf(
                                    `/invoices/${r.invoice.id}/pdf`,
                                    invoiceFileName(r.tenant.name, r.invoice.period ?? period),
                                  ),
                                )
                              }
                            >
                              PDF
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <th colSpan={2}>Total de {monthLabel(period)}</th>
                    <th>{money(total)}</th>
                    <th />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <p className="empty">No hay turnos cobrados en {monthLabel(period)}.</p>
          ))}
      </section>
      {editingTenant && (
        <TenantProfileDialog user={editingTenant} billingOnly onClose={() => setEditingTenant(null)} />
      )}
    </>
  );
}
