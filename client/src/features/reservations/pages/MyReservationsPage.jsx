import { useState } from 'react';
import { Link } from 'react-router';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useNow } from '../../../shared/hooks/useNow.js';
import { isPast, weekday } from '../../../shared/utils/format.js';
import { useBoxes, boxStyle } from '../../boxes/index.js';
import { useSession } from '../../auth/index.js';
import { MyInvoices } from '../../invoices/index.js';
import { useSettings } from '../../settings/index.js';
import { useAskedTurn } from '../hooks/useAskedTurn.js';
import { useConfirmBoxChange, useMyReservations } from '../hooks/useMyReservations.js';
import { moveRules, splitReservations } from '../utils/reservations.js';
import { ReservationCard } from '../components/ReservationCard.jsx';
import { ReservationHistory } from '../components/ReservationHistory.jsx';
import { CancelDialog } from '../components/CancelDialog.jsx';
import { RescheduleDialog } from '../components/RescheduleDialog.jsx';
import { PayDialog } from '../components/PayDialog.jsx';
import { RemoveMachineDialog } from '../components/RemoveMachineDialog.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * Mis reservas: los cambios de box que tiene que responder, lo que quedó sin pagar, las próximas con sus
 * acciones y, abajo, el historial. Con ?turno=ID baja hasta esa reserva (useAskedTurn).
 */
export function MyReservationsPage() {
  useTitle('Mis reservas');
  const query = useMyReservations();
  const asked = useAskedTurn(query);
  const canBook = useSession().user?.status !== 'suspendido'; // suspendida: ve, paga y cancela, pero no reserva
  const { data: boxes } = useBoxes();
  const { data: settings } = useSettings();
  const now = useNow();
  const [cancelling, setCancelling] = useState(null);
  const [moving, setMoving] = useState(null);
  const [paying, setPaying] = useState(null); // { turns, each, kind }
  const [removing, setRemoving] = useState(null); // { reservation, machine }

  const confirmBox = useConfirmBoxChange();
  const toast = useToast();

  const list = query.data ?? [];
  const { upcoming, owing, rest } = splitReservations(list, now);
  const asking = upcoming.filter((r) => r.needsAnswer && !isPast(r.date, r.start));
  const others = upcoming.filter((r) => !asking.includes(r));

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

  /** Lo que se paga de una reserva retenida: va junta con los otros días que se reservaron con ella. */
  const dueFor = (r) => ({
    turns: r.groupId ? list.filter((x) => x.groupId === r.groupId && x.status === 'pendiente_pago') : [r],
    each: r.payType === 'total' ? r.total : r.deposit, // los guarda la reserva al crearse
    kind: 'reserva',
  });

  const rules = (r) => moveRules(r, settings);
  const fresh = (r) => list.find((x) => x.id === r.id) ?? r; // como está ahora, si cambió mientras elegía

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
      moves={canBook ? rules(r) : undefined}
      onPayBalance={
        settings?.canCharge === false
          ? undefined
          : (x) => setPaying({ turns: [x], each: x.balance, kind: 'saldo' })
      }
      onPay={(x) => setPaying(dueFor(x))}
      lit={r.id === asked?.id}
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
          Tu cuenta está suspendida: podés ver, pagar y cancelar tus turnos, pero no reservar otros.{' '}
          <WhatsAppLink
            className="inline-link"
            about="Te escribo porque mi cuenta de Punto Almagro está suspendida."
          />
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

      <MyInvoices ready={Boolean(query.data)} />

      {rest.length > 0 && (
        <>
          <h2 className="section-title">
            Historial <span className="count">{rest.length}</span>
          </h2>
          <ReservationHistory list={rest} now={now} card={card} asked={asked} />
        </>
      )}

      {/* Se arman al abrirse: si no, cada una empezaba con el error de la anterior. */}
      {cancelling && <CancelDialog reservation={cancelling} onClose={() => setCancelling(null)} />}
      {moving && (
        <RescheduleDialog
          reservation={fresh(moving)}
          movesLeft={rules(fresh(moving)).left}
          onClose={() => setMoving(null)}
        />
      )}
      {removing && <RemoveMachineDialog {...removing} onClose={() => setRemoving(null)} />}
      {paying && <PayDialog {...paying} onClose={() => setPaying(null)} />}
    </>
  );
}
