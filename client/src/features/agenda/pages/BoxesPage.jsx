import { useEffect, useRef } from 'react';
import { Link, Navigate, useLocation, useNavigationType } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useFill } from '../../../shared/hooks/useFill.js';
import { useNow } from '../../../shared/hooks/useNow.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { useToast } from '../../../shared/ui/useToast.js';
import {
  firstName,
  fmtDateShort,
  hoursLabel,
  money,
  shortRange,
  today,
} from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { equipment } from '../../boxes/index.js';
import { priceForBox, useSettings } from '../../settings/index.js';
import { useNextFree, useUpcoming } from '../hooks/useAgenda.js';
import { ALL, useActiveBoxes } from '../hooks/useBoxHere.js';
import { AdminAlerts } from '../components/admin/AdminAlerts.jsx';
import { BoxDoors } from '../components/BoxDoors.jsx';
import { GearList, OfferPlate, WatchPlate } from '../components/DoorPlates.jsx';
import { NextChip } from '../components/NextChip.jsx';
import { nextText, outlook, whenText } from '../utils/one-box.js';

/** Ocupa la pantalla entera desde donde empieza (--free). */
function Screen({ children }) {
  const ref = useRef(null);
  useFill(ref);
  return (
    <div ref={ref} className="doors-page">
      {children}
    </div>
  );
}

/**
 * La portada de la agenda: qué boxes hay y cómo vienen, para elegir uno y entrar a sus horarios. factsOf(box, view,
 * agenda) dice qué va en la placa de cada uno (view: utils/one-box.js); foot, lo que va abajo de las puertas; retryPrices,
 * cómo volver a pedir los precios, si no cargaron. seeks: interesa el próximo turno libre (view.next), aunque falte mucho.
 */
function BoxesPage({ base, title, aside, Plate, says, factsOf, retryPrices, foot, seeks = false }) {
  const { search, state, key } = useLocation();
  useNow(60_000); // si la pestaña queda abierta, a la mañana siguiente «hoy» es otro día
  const upcoming = useUpcoming();
  const agenda = upcoming.data;
  // Las fotos y los nombres salen de lo que llegue primero; los horarios se suman apenas están.
  const { boxes, failed } = useActiveBoxes(upcoming);
  const next = useNextFree(upcoming, seeks ? (boxes ?? []).map((b) => b.id) : []);
  const viewOf = (box) => agenda && { ...outlook(agenda, box.id), ...(seeks && { next: next[box.id] }) };
  useTitle('Agenda');

  // Un aviso de horarios que se liberaron en varios trae acá: si ya estaba en esta pantalla, no se veía ningún cambio. Solo al
  // tocarlo (no al recargar ni al volver), y si el día no pasó.
  const toast = useToast();
  const tapped = useNavigationType() !== 'POP';
  const freed =
    seeks && tapped && state?.notice && boxes?.length > 1 && new URLSearchParams(search).get('dia');
  useEffect(() => {
    if (!freed || freed < today()) return;
    const from = fmtDateShort(freed).toLowerCase();
    toast(`Esos horarios son de más de un consultorio: elegí uno y se abre desde el ${from}.`, {
      kind: 'info',
      long: true,
    });
  }, [freed, key, toast]);

  if (!boxes) {
    if (!failed) return <PageLoader />;
    return (
      <>
        <h1 className="page-head">{title}</h1>
        <ErrorState {...failed} />
      </>
    );
  }
  if (!boxes.length)
    return (
      <>
        <h1 className="page-head">{title}</h1>
        <EmptyState icon="calendar">Todavía no hay consultorios disponibles para reservar.</EmptyState>
      </>
    );
  const noTurns = upcoming.error && !agenda;
  const retry = noTurns ? upcoming.refetch : retryPrices;
  const hrefOf = (box) => `${base}/${box.id}${search}`; // el día o la vista que pedía el link siguen valiendo
  if (boxes.length === 1) return <Navigate to={hrefOf(boxes[0])} replace />;

  return (
    <Screen>
      <BoxDoors
        boxes={boxes}
        title={title}
        aside={aside?.(boxes)}
        Plate={Plate}
        says={says}
        hrefOf={hrefOf}
        factsOf={(box) => factsOf(box, viewOf(box), agenda)}
      />
      <div className="doors-foot">
        {retry ? (
          <p>
            No pudimos cargar {noTurns ? 'los horarios' : 'los precios'}.{' '}
            <button type="button" className="inline-link" onClick={() => retry()}>
              Reintentar
            </button>
          </p>
        ) : (
          foot
        )}
      </div>
      {/* En el celular no entra todo en la puerta: la lista completa va abajo. */}
      <div className="doors-gear" style={{ '--count': boxes.length }}>
        {boxes.map((box) => {
          const { items, notes } = equipment(box.desc);
          return (
            <section key={box.id}>
              <h2>{box.name}</h2>
              <GearList items={items} />
              {notes && <p>{notes}</p>}
            </section>
          );
        })}
      </div>
    </Screen>
  );
}

/** Reservar: elegir en qué box. */
export function TenantBoxesPage() {
  const { user } = useSession();
  const { data: s, error, refetch } = useSettings();
  const priceOf = (box, agenda) => priceForBox(box, s.pricePerHour, agenda.agreedPrice) * s.slotHours;
  const unit = s ? `el turno de ${hoursLabel(s.slotHours * 60)}` : 'el turno';
  return (
    <BoxesPage
      base="/agenda"
      title={`¿Dónde vas a atender, ${firstName(user.name)}?`}
      Plate={OfferPlate}
      says="ver turnos"
      seeks
      retryPrices={error && !s ? refetch : undefined}
      factsOf={(box, view, agenda) => ({
        price: s && agenda && money(priceOf(box, agenda)),
        unit,
        when: nextText(view?.next),
        free: view?.free,
        days: view?.days,
      })}
      foot={
        <NextChip>
          {s && (
            <p>
              Se atiende de {shortRange(s.openMin, s.closeMin)}, en turnos de {hoursLabel(s.slotHours * 60)}.
            </p>
          )}
        </NextChip>
      }
    />
  );
}

/** Agenda de la administradora: elegir qué box mirar, o los dos juntos. */
export function AdminBoxesPage() {
  const { user } = useSession();
  const { search } = useLocation();
  // Un link a un día o a una vista (los de los mails, el del Resumen) abre la agenda con todos los boxes.
  if (/[?&](dia|vista)=/.test(search)) return <Navigate to={`/admin/agenda/${ALL}${search}`} replace />;
  return (
    <BoxesPage
      base="/admin/agenda"
      title={`¿Cuál querés ver, ${firstName(user.name)}?`}
      aside={(boxes) => (
        <Link to={`/admin/agenda/${ALL}`}>
          {boxes.length === 2 ? 'Ver los dos juntos' : 'Ver todos juntos'}
        </Link>
      )}
      Plate={WatchPlate}
      says="ver agenda"
      factsOf={(_box, view) => ({
        when: view && (view.booked ? whenText(view.booked) : 'Ninguna en 14 días'),
        note: view ? view.booked?.reservation?.tenant?.name : '\u00a0', // casi siempre hay una: deja el renglón
        free: view?.free,
        days: view?.days,
      })}
      foot={
        <AdminAlerts>
          <p>No hay solicitudes ni cambios de consultorio sin responder.</p>
        </AdminAlerts>
      }
    />
  );
}
