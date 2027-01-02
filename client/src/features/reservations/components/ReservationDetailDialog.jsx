import { Fragment, useState } from 'react';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { ErrorState, FormError, Spinner, StatusBadge } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useBoxes } from '../../boxes/index.js';
import { isRented, machineLabel, useSettings } from '../../settings/index.js';
import { fmtDateShort, isPast, money, range } from '../../../shared/utils/format.js';
import { RemoveMachineDialog } from './RemoveMachineDialog.jsx';
import { RescheduleDialog } from './RescheduleDialog.jsx';
import { TermsVersionDialog } from './TermsVersionDialog.jsx';
import {
  useAdminCancel,
  useMarkRefunded,
  useRegisterBalance,
  useRemoveLate,
  useReservation,
} from '../hooks/useAdminReservations.js';
import {
  isActive,
  payLabel,
  refundParts,
  reservationText,
  ruleForAdmin,
  statusKey,
} from '../utils/reservations.js';

/** Lo que respondió la profesional cuando la pasaron de box por un imprevisto. */
const BOX_ANSWER = {
  pendiente: 'Le preguntamos por mail si le sirve. Todavía no respondió.',
  confirmado: 'Confirmó que le sirve.',
  cambiado: 'No le servía y eligió otro turno.',
  cancelado: 'Se canceló antes de que lo confirmara.',
};

/** Qué tiene que hacer la administradora con lo que se devuelve: lo de Mercado Pago vuelve solo; el efectivo, en mano. */
function refundHow(r) {
  const { mp, cash, exact } = refundParts(r);
  const mark = 'en mano y después marcalo en Pagos.';
  if (mp && cash)
    return exact
      ? `Por Mercado Pago vuelven solos ${money(mp)}. Los otros ${money(cash)} los cobraste en efectivo: devolvéselos ${mark}`
      : `Lo que pagó por Mercado Pago vuelve solo. Lo que cobraste en efectivo, devolvéselo ${mark}`;
  if (cash) return `Lo cobraste en efectivo: devolvéselo ${mark}`;
  return mp ? 'Vuelve solo por Mercado Pago: no tenés que hacer nada.' : null;
}

/** De lo que se devuelve de una cancelada, lo que no le toca a ella: lo que ya se devolvió y lo de Mercado Pago. */
function notHers({ cancel, refundLeft }) {
  if (!refundLeft || cancel.refunded) return [];
  const { own, failed, done = 0 } = refundLeft;
  const going = cancel.refund - own - failed - done;
  return [
    done > 0 && `${money(done)} ya se devolvieron.`,
    going > 0 && `${money(going)} vuelven solos por Mercado Pago.`,
    failed > 0 &&
      `Mercado Pago todavía no pudo devolver ${money(failed)}: lo sigue intentando solo. Está en Pagos, en «Devoluciones».`,
  ].filter(Boolean);
}

/**
 * Detalle de una reserva para la administradora, con lo que se puede hacer según su estado:
 * registrar un saldo cobrado en efectivo, cambiar de día, quitar una máquina alquilada por horas,
 * cancelar (devuelve todo) o marcar la devolución. Una que cargó ella y ya empezó no se puede cancelar: si fue un error, se
 * saca. Mientras se hace, no se cierra: se iba sin saber cómo había salido.
 */
export function ReservationDetailDialog({ id, onClose }) {
  const query = useReservation(id);
  const boxes = useBoxes();
  const canCharge = useSettings().data?.canCharge !== false; // sin el Mercado Pago conectado no lo pueden pagar por ahí
  const balance = useRegisterBalance();
  const cancel = useAdminCancel();
  const refunded = useMarkRefunded();
  const removeLate = useRemoveLate();
  const toast = useToast();
  const [asked, setAsked] = useState('view'); // view | balance | cancel | refunded | remove
  const [moving, setMoving] = useState(false);
  const [removing, setRemoving] = useState(null); // la máquina alquilada que se quita
  const [termsOpen, setTermsOpen] = useState(false);

  const r = query.data;
  const toReturn = (!r?.cancel?.refunded && r?.refundLeft?.own) || 0; // lo que le toca devolver a ella
  const mutations = [balance, cancel, refunded, removeLate];
  const busy = mutations.some((m) => m.isPending);
  const error = mutations.find((m) => m.error)?.error;
  const tenantName = r?.tenant?.name ?? 'el profesional';
  const boxName = (id) => boxes.data?.find((b) => b.id === id)?.name;
  const done = (msg, options) => {
    toast(msg, options);
    onClose();
  };
  // Cada paso empieza sin el error del anterior.
  const setMode = (next) => {
    mutations.forEach((m) => m.reset());
    setAsked(next);
  };
  // Si cambió mientras miraba (la canceló la profesional, pagó el saldo), vuelve al detalle, con lo de ahora.
  const possible = {
    balance: r?.status === 'confirmada' && r.paid < r.total,
    cancel: r && isActive(r) && !isPast(r.date, r.start),
    refunded: toReturn > 0,
    // Si pagó por Mercado Pago, el turno es suyo: no fue un error.
    remove:
      r?.byAdmin &&
      r.status === 'confirmada' &&
      isPast(r.date, r.start) &&
      !r.payments?.some((p) => p.method === 'mp'),
  };
  const mode = busy || possible[asked] ? asked : 'view';

  let body;
  let footer;
  if (query.isPending) {
    body = <Spinner label="Cargando la reserva…" />;
  } else if (query.error) {
    body = <ErrorState error={query.error} onRetry={query.refetch} />;
  } else {
    const paid = r.paid;
    const owed = Math.max(0, r.total - r.paid);
    const future = !isPast(r.date, r.start);
    const back = (
      <button type="button" className="btn btn-ghost" onClick={() => setMode('view')} disabled={busy}>
        Volver
      </button>
    );

    if (mode === 'balance') {
      body = (
        <>
          <p>
            ¿Confirmás que {tenantName} te pagó en efectivo el saldo de <strong>{money(owed)}</strong>?
          </p>
          {canCharge && (
            <p className="muted small">Si no, puede pagarlo por Mercado Pago desde Mis reservas.</p>
          )}
        </>
      );
      footer = (
        <>
          {back}
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              balance.mutate(
                { id: r.id, method: 'efectivo' },
                { onSuccess: () => done('Saldo registrado. Se le avisó por mail.') },
              )
            }
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            Registrar
          </button>
        </>
      );
    } else if (mode === 'cancel') {
      body = (
        <>
          <p>
            <strong>{reservationText(r)}</strong> de {tenantName}.
          </p>
          {paid > 0 ? (
            <>
              <p>
                Como la cancela la administración, se devuelve todo lo abonado ({money(paid)}) y se le avisa
                por mail.
              </p>
              {refundHow(r) && <p>{refundHow(r)}</p>}
            </>
          ) : (
            <p>Todavía no pagó nada. Se le avisa por mail que la cancelaste.</p>
          )}
        </>
      );
      footer = (
        <>
          {back}
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              cancel.mutate(
                { id: r.id, refund: paid },
                { onSuccess: () => done('Reserva cancelada. Se le avisó por mail.') },
              )
            }
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            Cancelar reserva
          </button>
        </>
      );
    } else if (mode === 'refunded') {
      body = (
        <>
          <p>
            ¿Ya le devolviste <strong>{money(toReturn)}</strong> a {tenantName}?
          </p>
          {notHers(r).map((text) => (
            <p key={text}>Aparte, {text}</p>
          ))}
          <p className="muted small">Le llega un mail para avisarle. No se puede deshacer.</p>
        </>
      );
      footer = (
        <>
          {back}
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              refunded.mutate(r.id, {
                onSuccess: () =>
                  done(`Devolución de ${money(toReturn)} registrada. Se le avisó a ${tenantName}.`),
              })
            }
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            Sí, ya la devolví
          </button>
        </>
      );
    } else if (mode === 'remove') {
      // De los pagos y no de «paid»: si lo pasó a uno más barato, ahí ya está descontado lo que le iba a devolver.
      const noted = (r.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
      body = (
        <>
          <p>
            <strong>{reservationText(r)}</strong> de {tenantName}.
          </p>
          <p>
            Sale de la agenda, del Resumen y de lo que falta facturar.
            {noted > 0 && ` Los ${money(noted)} en efectivo que le anotaste dejan de contar.`} A {tenantName}{' '}
            le llega un mail.
          </p>
        </>
      );
      footer = (
        <>
          {back}
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              removeLate.mutate(r.id, {
                onSuccess: ({ mailed }) =>
                  mailed === false
                    ? done('Turno sacado, pero el mail no salió: avisale vos.', { kind: 'error' })
                    : done('Turno sacado. Se le avisó por mail.'),
              })
            }
          >
            {busy && <span className="spinner" aria-hidden="true" />}
            Sacar este turno
          </button>
        </>
      );
    } else {
      body = (
        <>
          <dl className="details">
            <dt>Turno</dt>
            <dd>{reservationText(r)}</dd>
            <dt>Profesional</dt>
            <dd>
              {tenantName}
              {r.tenant?.profession && ` · ${r.tenant.profession}`}
            </dd>
            {r.tenant?.email && (
              <>
                <dt>Contacto</dt>
                <dd>
                  <a href={`mailto:${r.tenant.email}`}>{r.tenant.email}</a>
                  {r.tenant.phone && (
                    <>
                      {' · '}
                      <a href={`tel:${r.tenant.phone.replace(/[^\d+]/g, '')}`}>{r.tenant.phone}</a>
                    </>
                  )}
                </dd>
              </>
            )}
            {/* El precio por hora que se cobró. */}
            {r.pricePerHour > 0 && (
              <>
                <dt>Valor hora</dt>
                <dd>{money(r.pricePerHour)}</dd>
              </>
            )}
            {r.service && (
              <>
                <dt>Servicio</dt>
                <dd>{r.service}</dd>
              </>
            )}
            {r.machines?.length > 0 && (
              <>
                <dt>Equipos</dt>
                <dd>
                  {r.machines.map((m) => (
                    <span key={`${m.machine}-${m.start ?? ''}`} className="detail-machine">
                      {machineLabel(m)} ({isRented(m) ? money(m.amount) : `${money(m.pricePerHour)}/h`})
                      {isRented(m) && future && r.status === 'confirmada' && (
                        <button
                          type="button"
                          className="inline-link"
                          aria-label={`Quitar ${machineLabel(m)}`}
                          onClick={() => setRemoving(m)}
                        >
                          Quitar
                        </button>
                      )}
                    </span>
                  ))}
                </dd>
              </>
            )}
            <dt>Pago</dt>
            <dd>{payLabel(r)}</dd>
            <dt>Abonado</dt>
            <dd>
              {money(r.paid)} de {money(r.total)}
              {owed > 0 && r.status === 'confirmada' && ` · saldo ${money(owed)}`}
            </dd>
            <dt>Estado</dt>
            <dd>
              <StatusBadge status={statusKey(r)} />
            </dd>
            {r.boxChange?.status && (r.needsAnswer || r.boxChange.status !== 'pendiente') && (
              <>
                <dt>Cambio de consultorio</dt>
                <dd>{BOX_ANSWER[r.boxChange.status]}</dd>
              </>
            )}
            {r.cancel && (
              <>
                <dt>Cancelación</dt>
                <dd>
                  {ruleForAdmin(r.cancel.rule)} Devolución: {money(r.cancel.refund)}
                  {r.cancel.refund > 0 && (r.cancel.refunded ? ' (ya devuelta)' : ' (pendiente)')}.
                  {notHers(r).length > 0 &&
                    ` ${[toReturn > 0 && `${money(toReturn)} se los devolvés vos.`, ...notHers(r)].filter(Boolean).join(' ')}`}
                </dd>
              </>
            )}
          </dl>
          {(r.reschedules?.length > 0 || r.termsVersionAccepted) && (
            <div className="detail-extra">
              {r.termsVersionAccepted && (
                <p className="small">
                  Aceptó el reglamento versión {r.termsVersionAccepted}.{' '}
                  <button type="button" className="inline-link" onClick={() => setTermsOpen(true)}>
                    Ver ese texto
                  </button>
                </p>
              )}
              {r.reschedules?.map((m) => (
                <p key={m.at} className="small muted">
                  {m.by === 'admin' ? 'La administración lo cambió' : 'Lo cambió de día'}: antes{' '}
                  {boxName(m.from.box) ? `en ${boxName(m.from.box)}, ` : ''}el {fmtDateShort(m.from.date)} de{' '}
                  {range(m.from.start, m.from.end)}.
                  {m.price &&
                    ` El precio pasó de ${money(m.price.from)} a ${money(m.price.to)}${
                      m.price.refund ? ` (${money(m.price.refund)} de diferencia a su favor)` : ''
                    }.`}
                </p>
              ))}
            </div>
          )}
        </>
      );
      const actions = [];
      if (r.status === 'confirmada' && owed > 0)
        actions.push(
          <button key="balance" type="button" className="btn btn-ghost" onClick={() => setMode('balance')}>
            Registrar saldo cobrado en efectivo
          </button>,
        );
      if (possible.refunded)
        actions.push(
          <button
            key="refunded"
            type="button"
            className="btn btn-primary"
            onClick={() => setMode('refunded')}
          >
            Ya la devolví
          </button>,
        );
      if (future && r.status === 'confirmada')
        actions.push(
          <button key="move" type="button" className="btn btn-ghost" onClick={() => setMoving(true)}>
            Cambiar de día
          </button>,
        );
      if (future && isActive(r))
        actions.push(
          <button
            key="cancel"
            type="button"
            className="btn btn-danger-ghost"
            onClick={() => setMode('cancel')}
          >
            Cancelar reserva
          </button>,
        );
      if (!actions.length)
        actions.push(
          <button key="close" type="button" className="btn btn-ghost" onClick={onClose}>
            Cerrar
          </button>,
        );
      if (possible.remove)
        actions.push(
          <button
            key="remove"
            type="button"
            className="btn btn-danger-ghost"
            onClick={() => setMode('remove')}
          >
            Sacar este turno
          </button>,
        );
      footer = actions;
    }
  }

  const titles = {
    balance: 'Registrar pago del saldo',
    cancel: 'Cancelar reserva',
    refunded: 'Registrar la devolución',
    remove: 'Sacar este turno',
  };
  return (
    <Modal
      open={Boolean(id)}
      title={titles[mode] ?? (r ? `Reserva de ${tenantName}` : 'Reserva')}
      onClose={onClose}
      busy={busy}
      autoFocus={false}
      footer={footer && <Fragment key={mode}>{footer}</Fragment>}
    >
      {body}
      <FormError>{error?.message}</FormError>
      {moving && r && <RescheduleDialog reservation={r} isAdmin onClose={() => setMoving(false)} />}
      {removing && r && (
        <RemoveMachineDialog reservation={r} machine={removing} isAdmin onClose={() => setRemoving(null)} />
      )}
      {termsOpen && r && (
        <TermsVersionDialog version={r.termsVersionAccepted} onClose={() => setTermsOpen(false)} />
      )}
    </Modal>
  );
}
