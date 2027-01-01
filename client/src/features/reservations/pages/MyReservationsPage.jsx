import { useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useNow } from '../../../shared/hooks/useNow.js';
import { weekday } from '../../../shared/utils/format.js';
import { useBoxes, boxStyle } from '../../boxes/index.js';
import { useSession } from '../../auth/index.js';
import { useSettings, quote } from '../../settings/index.js';
import { useConfirmBoxChange, useMyReservations } from '../hooks/useMyReservations.js';
import { splitReservations } from '../utils/reservations.js';
import { ReservationCard } from '../components/ReservationCard.jsx';
import { CancelDialog } from '../components/CancelDialog.jsx';
import { RescheduleDialog } from '../components/RescheduleDialog.jsx';
import { PayDialog } from '../components/PayDialog.jsx';
import { RemoveMachineDialog } from '../components/RemoveMachineDialog.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * Mis reservas: los cambios de box que tiene que responder, lo que quedó sin pagar, las próximas con sus
 * acciones y, abajo, el historial.
 */
export function MyReservationsPage() {
  useTitle('Mis reservas');
  const query = useMyReservations();
  const canBook = useSession().user?.status !== 'suspendido'; // suspendida: ve, paga y cancela, pero no reserva
  const { data: boxes } = useBoxes();
  const { data: settings } = useSettings();
  const now = useNow();
  const [cancelling, setCancelling] = useState(null);
  const [moving, setMoving] = useState(null);
  const [paying, setPaying] = useState(null); // { reservation, kind, amount }
  const [removing, setRemoving] = useState(null); // { reservation, machine }

  const confirmBox = useConfirmBoxChange();
  const toast = useToast();

  const list = query.data ?? [];
  const { upcoming, owing, rest } = splitReservations(list, now);
  const asking = upcoming.filter((r) => r.needsAnswer);
  const others = upcoming.filter((r) => !r.needsAnswer);

  const onConfirmBox = (r) =>
    confirmBox.mutate(
      { id: r.id, at: r.boxChange.at },
      {
        onSuccess: () => toast('Listo: confirmaste el cambio. Ya le avisamos a la administración.'),
        onError: (err) => toast(err.message, { kind: 'error' }),
      },
    );

  /**
   * Las que se reservaron juntas: "Semanal" si caen todas el mismo día de la semana (fijo todas las
   * semanas) y "Varios días" si se sumaron días distintos.
   */
  const groupLabel = (r) => {
    if (!r.groupId) return null;
    const dates = list.filter((x) => x.groupId === r.groupId).map((x) => x.date);
    return dates.every((d) => weekday(d) === weekday(dates[0])) ? 'Semanal' : 'Varios días';
  };

  /** Lo que falta pagar de una reserva retenida (y de los otros días que se reservaron con ella). */
  const dueFor = (r) => {
    if (!settings) return 0;
    const q = quote(settings, r.start, r.end, {
      pricePerHour: r.pricePerHour ?? settings.pricePerHour,
      machines: r.machines ?? [],
    });
    // La reserva guarda su precio y su seña al crearse (por el box y las máquinas).
    const each = r.payType === 'total' ? (r.total ?? q.total) : (r.deposit ?? q.deposit);
    const group = r.groupId
      ? list.filter((x) => x.groupId === r.groupId && x.status === 'pendiente_pago')
      : [r];
    return each * Math.max(1, group.length);
  };

  const card = (r) => (
    <ReservationCard
      key={r.id}
      r={r}
      now={now}
      groupLabel={groupLabel(r)}
      style={boxStyle(boxes, r.box?.id)}
      onCancel={setCancelling}
      onReschedule={setMoving}
      onRemoveMachine={(reservation, machine) => setRemoving({ reservation, machine })}
      onConfirmBox={onConfirmBox}
      confirming={confirmBox.isPending}
      boxName={boxes?.find((b) => b.id === r.boxChange?.from?.box)?.name}
      canBook={canBook}
      canReschedule={canBook && (settings?.rescheduleMax ?? 0) > (r.rescheduleCount ?? 0)}
      onPayBalance={(x) => setPaying({ reservation: x, kind: 'saldo', amount: x.balance })}
      onPay={(x) => setPaying({ reservation: x, kind: 'reserva', amount: dueFor(x) })}
    />
  );

  const newButton = (
    <Link className="btn btn-primary" to="/agenda">
      <Icon name="plus" size={18} />
      Nueva reserva
    </Link>
  );

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Mis reservas</h1>
          {query.data && (
            <p className="muted">
              {upcoming.length
                ? `Tenés ${upcoming.length} ${upcoming.length === 1 ? 'turno próximo' : 'turnos próximos'}.`
                : 'Todavía no tenés turnos próximos.'}
            </p>
          )}
        </div>
        {canBook && newButton}
      </section>

      {!canBook && (
        <p className="form-error" role="status">
          Tu cuenta está suspendida: podés ver, pagar y cancelar tus turnos, pero no reservar otros.
        </p>
      )}

      {query.isPending && <PageLoader />}
      {query.error && <ErrorState error={query.error} onRetry={query.refetch} />}

      {asking.length > 0 && (
        <>
          <h2 className="section-title">Te cambiamos de consultorio: ¿te sirve?</h2>
          <div className="res-list">{asking.map(card)}</div>
        </>
      )}
      {owing.length > 0 && (
        <>
          <h2 className="section-title">Saldos de turnos que ya pasaron</h2>
          <div className="res-list">{owing.map(card)}</div>
        </>
      )}
      {asking.length + owing.length > 0 && (others.length > 0 || !upcoming.length) && (
        <h2 className="section-title">Próximos turnos</h2>
      )}

      {query.data &&
        (upcoming.length ? (
          others.length > 0 && <div className="res-list">{others.map(card)}</div>
        ) : (
          <EmptyState
            icon="calendar"
            action={
              canBook && (
                <Link className="btn btn-primary" to="/agenda">
                  Ver horarios libres
                </Link>
              )
            }
          >
            {canBook
              ? 'Elegí un horario libre en la agenda y reservalo en dos pasos.'
              : 'No tenés turnos por venir.'}
          </EmptyState>
        ))}

      {rest.length > 0 && (
        <>
          <h2 className="section-title">Historial</h2>
          <div className="res-list">{rest.map(card)}</div>
        </>
      )}

      <CancelDialog reservation={cancelling} onClose={() => setCancelling(null)} />
      {moving && <RescheduleDialog reservation={moving} onClose={() => setMoving(null)} />}
      {removing && <RemoveMachineDialog {...removing} onClose={() => setRemoving(null)} />}
      <PayDialog
        reservation={paying?.reservation}
        kind={paying?.kind}
        amount={paying?.amount}
        onClose={() => setPaying(null)}
      />
    </>
  );
}
