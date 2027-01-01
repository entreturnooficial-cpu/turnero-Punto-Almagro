import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, Spinner } from '../../../shared/ui/feedback.jsx';
import { ConfirmDialog } from '../../../shared/ui/Modal.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { fmtDate, money, range } from '../../../shared/utils/format.js';
import { adminReservationsApi } from '../../reservations/index.js';

/** De qué es la devolución. */
function what(r) {
  const res = r.reservation;
  if (r.reason === 'sobrante') return 'Pago de Mercado Pago que no correspondía';
  const slot =
    res?.date && `${res.box?.name ?? 'Consultorio'} · ${fmtDate(res.date)} · ${range(res.start, res.end)}`;
  if (r.reason === 'cambio_box')
    return ['Diferencia por el cambio de consultorio', slot].filter(Boolean).join(' · ');
  if (r.reason === 'maquina') return ['Equipo que se quitó del turno', slot].filter(Boolean).join(' · ');
  return slot || 'Reserva cancelada';
}

function statusText(r) {
  if (r.method === 'manual') return 'Lo cobraste en efectivo: devolvelo vos y marcalo.';
  if (r.status === 'fallida') {
    const why = (r.lastError ?? 'sin respuesta').replace(/[.\s]+$/, '');
    // Sin la cuenta conectada, el motivo ya dice que sale sola al conectarla.
    return `Mercado Pago no la pudo hacer: ${why}.${why.endsWith('sale sola') ? '' : ' Se reintenta sola.'}`;
  }
  return 'El sistema la está devolviendo por Mercado Pago.';
}

/**
 * Pagos → Devoluciones: las de Mercado Pago las hace el sistema (y reintenta si no hay saldo); acá se
 * ven las que faltan, se pueden reintentar o marcar como hechas si la administradora las hizo.
 */
export function RefundsSection() {
  const toast = useToast();
  const refresh = useRefreshAll();
  const q = useQuery({
    queryKey: ['refunds'],
    queryFn: adminReservationsApi.refunds,
    refetchInterval: 60_000,
  });
  const onDone = (msg) => () => {
    refresh();
    toast(msg);
  };
  const fail = (err) => toast(err.message, { kind: 'error' });
  const retry = useMutation({ mutationFn: adminReservationsApi.retryRefund, onError: fail });
  const done = useMutation({ mutationFn: adminReservationsApi.refundDone, onError: fail });
  const [asking, setAsking] = useState(null); // la que dice que ya devolvió: le sale un mail y no se puede deshacer
  const list = q.data ?? [];

  return (
    <>
      <h2 className="section-title">
        Devoluciones <span className="count">{list.length}</span>
      </h2>
      {q.isPending && <Spinner label="Cargando devoluciones…" />}
      {q.error && <ErrorState error={q.error} onRetry={q.refetch} />}
      {q.data &&
        (list.length ? (
          list.map((r) => (
            <article key={r.id} className="list-row">
              <div>
                <strong>{r.tenant?.name}</strong>
                <p className="muted small">{what(r)}</p>
                <p className={`small${r.status === 'fallida' ? ' warn-text' : ''}`}>{statusText(r)}</p>
              </div>
              <div className="row-actions">
                <span className="amount">{money(r.amount)}</span>
                {r.method === 'mp' && r.status === 'fallida' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={retry.isPending}
                    onClick={() =>
                      retry.mutate(r.id, {
                        onSuccess: (res) =>
                          onDone(
                            res.refund.status === 'hecha'
                              ? `Listo: se devolvieron ${money(r.amount)}.`
                              : 'Mercado Pago todavía no la pudo hacer.',
                          )(),
                      })
                    }
                  >
                    Intentar ahora
                  </button>
                )}
                {(r.method === 'manual' || r.status === 'fallida') && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={done.isPending}
                    onClick={() => setAsking(r)}
                  >
                    <Icon name="check" size={16} />
                    {r.method === 'manual' ? 'Ya la devolví' : 'Ya la devolví yo'}
                  </button>
                )}
              </div>
            </article>
          ))
        ) : (
          <p className="empty">
            <Icon name="check" size={18} />
            No hay devoluciones pendientes.
          </p>
        ))}
      {asking && (
        <ConfirmDialog
          open
          title={`¿Ya le devolviste ${money(asking.amount)} a ${asking.tenant?.name}?`}
          okLabel="Sí, ya la devolví"
          busy={done.isPending}
          onClose={() => setAsking(null)}
          onOk={() =>
            done.mutate(asking.id, {
              onSuccess: onDone(
                `Devolución de ${money(asking.amount)} registrada. Se le avisó a ${asking.tenant?.name}.`,
              ),
              onSettled: () => setAsking(null),
            })
          }
        >
          <p>
            {asking.method === 'manual'
              ? 'Le llega un mail que dice que se la devolviste en efectivo, y sale de esta lista.'
              : 'Le llega un mail para avisarle, y el sistema no la intenta más.'}{' '}
            No se puede deshacer.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}
