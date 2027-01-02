import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { fmtDateShort, money, shortRange } from '../../../shared/utils/format.js';
import { ReservationDetailDialog } from '../../reservations/index.js';
import { MpNotice } from '../../settings/index.js';
import { useSendReminders, useStats } from '../hooks/useStats.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Cómo salieron los recordatorios: [mensaje, tipo de aviso]. */
function remindersText({ sent, failed = 0 }) {
  const done = `${sent === 1 ? 'Se envió' : 'Se enviaron'} ${plural(sent, 'recordatorio', 'recordatorios')}`;
  if (failed && sent)
    return [
      `${done}, pero ${failed} no ${failed === 1 ? 'salió' : 'salieron'}. Probá de nuevo en un rato.`,
      'error',
    ];
  if (failed)
    return [
      `No se pudo mandar ${failed === 1 ? 'el recordatorio' : `ninguno de los ${failed} recordatorios`}: falló el envío de mails. Probá de nuevo en un rato.`,
      'error',
    ];
  if (sent) return [`${done}.`, 'ok'];
  return ['No hay recordatorios para mandar: mañana no hay turnos confirmados o ya se avisaron.', 'info'];
}

function Kpi({ label, value, sub, to }) {
  const navigate = useNavigate();
  const inner = (
    <>
      <span>{label}</span>
      <strong style={{ '--chars': String(value).length }}>{value}</strong>
      {sub && <small>{sub}</small>}
    </>
  );
  return to ? (
    <button type="button" className="kpi" onClick={() => navigate(to)}>
      {inner}
    </button>
  ) : (
    <div className="kpi">{inner}</div>
  );
}

function ReservationList({ list, onOpen }) {
  return (
    <ul className="next-list">
      {list.map((r) => (
        <li key={r.id}>
          <button type="button" className="link-btn plain" onClick={() => onOpen(r.id)}>
            {fmtDateShort(r.date)} · {shortRange(r.start, r.end)}
          </button>
          <span>
            {r.box?.name} · {r.tenant?.name}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Resumen del mes: ingresos, reservas, ocupación, pendientes, ingresos por box y próximos 7 días. */
export function SummaryPage() {
  useTitle('Resumen');
  const stats = useStats();
  const reminders = useSendReminders();
  const toast = useToast();
  const [detail, setDetail] = useState(null);
  const navigate = useNavigate();
  const st = stats.data;

  const send = () =>
    reminders.mutate(undefined, {
      onSuccess: (result) => {
        const [text, kind] = remindersText(result);
        toast(text, { kind });
      },
      onError: (err) => toast(err.message, { kind: 'error' }),
    });

  const max = Math.max(1, ...(st?.byBox ?? []).map((x) => x.income));

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Resumen</h1>
          {st && <p className="muted">Cómo viene {st.monthLabel}.</p>}
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/admin/facturacion')}>
            <Icon name="list" size={18} />
            Facturación
          </button>
          <button type="button" className="btn btn-ghost" onClick={send} disabled={reminders.isPending}>
            {reminders.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Icon name="bell" size={18} />
            )}
            Enviar recordatorios de mañana
          </button>
        </div>
      </section>

      <MpNotice />
      {stats.isPending && <PageLoader />}
      {stats.error && <ErrorState error={stats.error} onRetry={stats.refetch} />}
      {st && (
        <>
          <div className="kpis">
            <Kpi
              label={`Ingresos de ${st.monthLabel}`}
              value={money(st.income)}
              sub={`De los turnos de ${st.monthLabel}. Lo que entró en el mes, en Pagos.`}
            />
            <Kpi label="Reservas del mes" value={st.count} />
            <Kpi
              label="Saldos por cobrar"
              value={money(st.debtTotal ?? 0)}
              sub={
                st.overdueDebt ? `${money(st.overdueDebt)} de turnos que ya pasaron` : 'De turnos confirmados'
              }
              to="/admin/pagos"
            />
            <Kpi
              label="Ocupación de esta semana"
              value={`${st.occupancy}%`}
              sub="Horas reservadas sobre horas ofrecidas"
              to="/admin/agenda?vista=semana"
            />
            <Kpi
              label="Solicitudes nuevas"
              value={st.pendingUsers.length}
              sub={plural(st.pendingUsers.length, 'profesional esperando', 'profesionales esperando')}
              to={st.pendingUsers.length ? '/admin/profesionales' : undefined}
            />
          </div>
          {st.boxChanges?.length > 0 && (
            <article className="panel">
              <h2 className="card-title">Cambios de consultorio sin confirmar</h2>
              <p className="muted small">
                Les preguntamos por mail si les sirve. Si se acerca el turno y no responden, conviene
                llamarlos.
              </p>
              <ReservationList list={st.boxChanges} onOpen={setDetail} />
            </article>
          )}
          <div className="two-col">
            <article className="panel">
              <h2 className="card-title">Ingresos por consultorio</h2>
              {st.byBox.map((x, i) => (
                <div key={x.box.id} className="bar-row" style={{ '--box': `var(--box${(i % 3) + 1})` }}>
                  <span>
                    <i className="box-dot" />
                    <span>
                      {x.box.name}
                      {x.box.active === false && <small className="muted"> Desactivado</small>}
                    </span>
                  </span>
                  <div className="bar" role="img" aria-label={`${x.box.name}: ${money(x.income)}`}>
                    <i style={{ width: `${Math.round((x.income / max) * 100)}%` }} />
                  </div>
                  <strong>{money(x.income)}</strong>
                </div>
              ))}
            </article>
            <article className="panel">
              <h2 className="card-title">Próximos 7 días</h2>
              {st.next.length ? (
                <ReservationList list={st.next} onOpen={setDetail} />
              ) : (
                <p className="muted">No hay reservas en los próximos días.</p>
              )}
            </article>
          </div>
        </>
      )}
      {detail && <ReservationDetailDialog id={detail} onClose={() => setDetail(null)} />}
    </>
  );
}
