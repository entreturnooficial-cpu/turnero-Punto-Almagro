import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ErrorState } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import {
  addDays,
  fmtDate,
  hoursLabel,
  isPast,
  money,
  monthRange,
  shortRange,
  startOfWeek,
  today,
} from '../../../shared/utils/format.js';
import { priceForBox, useSettings } from '../../settings/index.js';
import { boxStyle } from '../../boxes/index.js';
import { BookingDialog } from '../../booking/index.js';
import { useAgendaNav } from '../hooks/useAgendaNav.js';
import { slotState, useNextFree, useUpcoming, useViewAgenda } from '../hooks/useAgenda.js';
import { useTurnFromLink } from '../hooks/useTurnFromLink.js';
import { useBoxHere } from '../hooks/useBoxHere.js';
import { BoxGone, BoxShow } from '../components/BoxShow.jsx';
import { DayCalendar, Legend } from '../components/DayCalendar.jsx';
import { MonthLegend, MonthView } from '../components/MonthView.jsx';
import { TenantChip, TenantSlot } from '../components/TenantSlot.jsx';
import { ViewSwitch } from '../components/ViewSwitch.jsx';
import { WeekView } from '../components/WeekView.jsx';
import { WaitlistDialog } from '../components/WaitlistDialog.jsx';
import { BookingHint } from '../components/BookingHint.jsx';
import { FullNote } from '../components/FullNote.jsx';
import { nextText } from '../utils/one-box.js';
import { tenantEvent } from '../utils/month-events.js';
import { waitScopes } from '../utils/wait-scopes.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/**
 * El último día que se puede reservar (la misma cuenta que hace el servidor), si lo que se está mirando se pasa de ahí.
 */
function lastBookableIfBeyond({ view, day, weekStart }, settings) {
  if (!settings) return null;
  const last = addDays(startOfWeek(today()), (settings.bookingWeeksAhead ?? 8) * 7 + 6);
  const shownTo = { dia: day, semana: addDays(weekStart, 6), mes: monthRange(day).to }[view];
  return shownTo > last ? last : null;
}

/** Por qué no se abre el turno que pide el link de un aviso, según cómo está ahora (slotState). */
const WHY_NOT = {
  pasado: 'Ese horario ya pasó.',
  ocupado: 'Ese turno ya lo reservó otra persona.',
  tuyo: 'Ese turno ya es tuyo: está en Mis reservas.',
  no: 'Ese horario ya no está disponible.',
};

/** Reservar en un box: sus fotos, qué tiene y sus horarios por día, semana o mes. */
export function TenantAgendaPage() {
  const navigate = useNavigate();
  const nav = useAgendaNav('semana');
  const settings = useSettings();
  const query = useViewAgenda(nav);
  const upcoming = useUpcoming();
  const { boxId, boxes, box, agenda, missing, failed } = useBoxHere(query);
  const next = useNextFree(upcoming, [boxId])[boxId];
  const [booking, setBooking] = useState(null);
  const [waiting, setWaiting] = useState(null);
  const toast = useToast();
  const s = settings.data;
  const lastBookable = lastBookableIfBeyond(nav, s);
  useTitle(box?.name ?? 'Reservar');

  // Al entrar, si hoy ya no quedan horarios libres, abrir en el primer día que tenga. En el mes no hace falta, y si ya
  // eligió un día o vuelve a «Hoy» se queda donde pidió. Si el día lo había elegido la página y ya pasó (la dejó abierta
  // y volvió otro día), se elige de nuevo.
  const picked = useRef(false);
  const stale = nav.auto && nav.day < today();
  useEffect(() => {
    if (nav.explicit) picked.current = !stale;
    if (picked.current || nav.view === 'mes' || next === undefined) return;
    if (next?.date < today()) return; // la agenda que se ve es la de aquel día: se espera la de hoy
    picked.current = true;
    if (stale || (next && next.date !== today())) nav.goTo(next?.date ?? today(), true);
  }, [next, nav, stale]);

  // Lo que hace cada bloque al tocarlo, igual en el día y en la semana.
  const actions = {
    onBook: (it, on, date) =>
      setBooking({
        box: on,
        boxStyle: boxStyle(boxes, on.id),
        date,
        start: it.start,
        end: it.end,
        price: it.price,
        extra: it.extra,
      }),
    onMine: () => navigate('/mis-reservas'),
    onWait: (it, on, date) => {
      const slot = { box: on, date, start: it.start, end: it.end, waiting: it.waiting };
      setWaiting({ ...slot, scopes: waitScopes(agenda, slot) });
    },
  };

  // El aviso de un horario que se liberó abre ese turno (?turno=480-720), si sigue libre. Se fija en la agenda recién
  // traída: en la que estaba guardada puede seguir ocupado. Si no cargó ninguna, espera a que reintente. Y si mientras tanto
  // ya está reservando otro, no se lo cambia: terminaba pagando un horario que no había elegido.
  const arrived = query.data && !query.isFetching && !query.isPlaceholderData;
  useTurnFromLink(
    (turn) => {
      if (booking) return undefined;
      if (query.error) return toast(query.error.message, { kind: 'error' });
      const [start, end] = turn.split('-').map(Number);
      const day = agenda.days.find((d) => d.date === nav.day);
      const state = isPast(nav.day, start) ? 'pasado' : slotState(day, boxId, start, end);
      if (state !== 'libre') return toast(WHY_NOT[state], { kind: state === 'tuyo' ? 'info' : 'error' });
      const item = day.boxes[boxId].find((it) => it.start === start && it.end === end);
      setWaiting(null);
      return actions.onBook(item, box, nav.day);
    },
    Boolean(box && arrived),
  );

  if (missing) return <BoxGone to="/agenda" />;
  const prices = upcoming.data ?? query.data;
  const hour = s && prices && priceForBox(box, s.pricePerHour, prices.agreedPrice);
  const known = Number.isFinite(hour);
  return (
    <BoxShow
      box={box}
      boxes={boxes}
      base="/agenda"
      facts={[
        {
          label: 'Próximo turno libre',
          value: nextText(next),
        },
        {
          label: s ? `Turno de ${hoursLabel(s.slotHours * 60)}` : 'Turno',
          value: known && money(hour * s.slotHours),
        },
      ]}
      cta="Elegir turno"
      title="Elegí tu turno"
      note={
        known &&
        `De ${shortRange(s.openMin, s.closeMin)}, en turnos de ${s.slotHours} h · ${money(hour)} la hora`
      }
      tools={<ViewSwitch nav={nav} />}
      straight={nav.asked}
      same={nav.same}
      failed={failed}
    >
      <BookingHint />
      <FullNote agenda={agenda} boxId={boxId} nav={nav} next={next} />

      {(query.error && !query.data) || (settings.error && !s) ? (
        <ErrorState
          error={query.error ?? settings.error}
          onRetry={() => {
            query.refetch();
            settings.refetch();
          }}
        />
      ) : nav.view === 'mes' ? (
        <MonthView agenda={agenda} nav={nav} isFetching={query.isFetching} eventOf={tenantEvent} />
      ) : nav.view === 'semana' ? (
        <WeekView
          agenda={agenda}
          nav={nav}
          solo
          ahead
          isFetching={query.isFetching}
          renderChip={(item, on, date) => <TenantChip item={item} box={on} date={date} {...actions} />}
        />
      ) : (
        <DayCalendar
          agenda={agenda}
          settings={s}
          nav={nav}
          solo
          next={next}
          isFetching={query.isFetching}
          renderItem={(item, on, date) => <TenantSlot item={item} box={on} date={date} {...actions} />}
        />
      )}

      {lastBookable && (
        <p className="small muted agenda-note">
          Por ahora se puede reservar hasta el {fmtDate(lastBookable).toLowerCase()}.
        </p>
      )}
      {nav.view === 'mes' ? (
        <MonthLegend boxes={agenda?.boxes ?? []} />
      ) : (
        <Legend
          items={[
            ['free', 'Libre: tocalo para reservar'],
            ['mine', 'Tus turnos'],
            ['busy', 'Ocupado: tocalo y te avisamos si se libera'],
          ]}
        />
      )}

      {booking && s && (
        <BookingDialog
          key={`${booking.box.id}-${booking.date}-${booking.start}`}
          slot={booking}
          settings={s}
          onClose={() => setBooking(null)}
        />
      )}
      <WaitlistDialog
        key={waiting && `${waiting.box.id}-${waiting.date}-${waiting.start}`}
        slot={waiting}
        onClose={() => setWaiting(null)}
      />
    </BoxShow>
  );
}
