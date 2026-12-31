import { useRef } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { EmptyState, ErrorState, PageLoader } from '../../../shared/ui/feedback.jsx';
import { useFill } from '../../../shared/hooks/useFill.js';
import { useNow } from '../../../shared/hooks/useNow.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';
import { hoursLabel, money, shortRange } from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { equipment } from '../../boxes/index.js';
import { priceForBox, priceRangeText, useSettings } from '../../settings/index.js';
import { useUpcoming } from '../hooks/useAgenda.js';
import { ALL, useActiveBoxes } from '../hooks/useBoxHere.js';
import { AdminAlerts } from '../components/admin/AdminAlerts.jsx';
import { BoxDoors } from '../components/BoxDoors.jsx';
import { NextChip } from '../components/NextChip.jsx';
import { outlook, whenText } from '../utils/one-box.js';

const firstName = (user) => user.name.split(' ')[0];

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
 * agenda) dice qué va en la placa de cada uno (view: utils/one-box.js); foot, lo que va abajo de las puertas.
 */
function BoxesPage({ base, title, asideOf, factsOf, foot }) {
  const { search } = useLocation();
  useNow(60_000); // si la pestaña queda abierta, a la mañana siguiente «hoy» es otro día
  const upcoming = useUpcoming();
  const agenda = upcoming.data;
  // Las fotos y los nombres salen de lo que llegue primero; los horarios se suman apenas están.
  const { boxes, failed } = useActiveBoxes(upcoming);
  useTitle('Agenda');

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
  const hrefOf = (box) => `${base}/${box.id}${search}`; // el día o la vista que pedía el link siguen valiendo
  if (boxes.length === 1) return <Navigate to={hrefOf(boxes[0])} replace />;

  return (
    <Screen>
      <BoxDoors
        boxes={boxes}
        title={title}
        aside={asideOf(boxes, agenda)}
        hrefOf={hrefOf}
        factsOf={(box) => factsOf(box, outlook(agenda, box.id), agenda)}
      />
      <div className="doors-foot">
        {upcoming.error && !agenda ? (
          <p>
            No pudimos cargar los horarios.{' '}
            <button type="button" className="inline-link" onClick={() => upcoming.refetch()}>
              Reintentar
            </button>
          </p>
        ) : (
          foot
        )}
      </div>
      {/* En el celular no entra en la puerta: va abajo. */}
      <div className="doors-gear" style={{ '--count': boxes.length }}>
        {boxes.map((box) => {
          const { items, notes } = equipment(box.desc);
          return (
            <section key={box.id}>
              <h2>{box.name}</h2>
              <ul>
                {items.map((it, i) => (
                  <li key={i}>{it.text}</li>
                ))}
              </ul>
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
  const { data: s } = useSettings();
  const priceOf = (box, agenda) =>
    s && agenda && priceForBox(box, agenda.pricePerHour ?? s.pricePerHour, agenda.agreedPrice) * s.slotHours;
  const samePrice = (agenda) => new Set(agenda.boxes.map((b) => priceOf(b, agenda))).size === 1;
  return (
    <BoxesPage
      base="/agenda"
      title={`¿Dónde vas a atender, ${firstName(user)}?`}
      asideOf={(boxes, agenda) =>
        s && agenda ? (
          <>
            {samePrice(agenda) && (boxes.length === 2 ? 'Los dos, ' : 'Todos, ')}
            <b>
              {priceRangeText(boxes, agenda.pricePerHour ?? s.pricePerHour, {
                hours: s.slotHours,
                agreed: agenda.agreedPrice,
              })}
            </b>{' '}
            el turno de {hoursLabel(s.slotHours * 60)}
          </>
        ) : null
      }
      factsOf={(box, view, agenda) => ({
        label: 'Próximo turno libre',
        when: view && (view.next ? whenText(view.next) : 'Sin lugar en 14 días'),
        note: agenda && !samePrice(agenda) && money(priceOf(box, agenda)),
        free: view?.free,
        days: view?.days,
        cta: 'Ver turnos',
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
      title={`¿Cuál querés ver, ${firstName(user)}?`}
      asideOf={(boxes) => (
        <Link to={`/admin/agenda/${ALL}`}>
          {boxes.length === 2 ? 'Ver los dos juntos' : 'Ver todos juntos'}
        </Link>
      )}
      factsOf={(_box, view) => ({
        label: 'Próxima reserva',
        when: view && (view.booked ? whenText(view.booked) : 'Ninguna en 14 días'),
        note: view ? view.booked?.reservation?.tenant?.name : '\u00a0', // casi siempre hay una: deja el renglón
        free: view?.free,
        days: view?.days,
        cta: 'Ver agenda',
      })}
      foot={
        <AdminAlerts>
          <p>No hay solicitudes ni cambios de consultorio sin responder.</p>
        </AdminAlerts>
      }
    />
  );
}
