import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState } from '../../../shared/ui/feedback.jsx';
import { useNow } from '../../../shared/hooks/useNow.js';
import {
  addDays,
  fmtDate,
  fmtDateShort,
  isPast,
  monthRange,
  relDays,
  shortRange,
  startOfWeek,
  today,
} from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { priceRangeText, useSettings } from '../../settings/index.js';
import { BoxInfoDialog, boxStyle } from '../../boxes/index.js';
import { BookingDialog } from '../../booking/index.js';
import { isActive, useMyReservations } from '../../reservations/index.js';
import { useAgendaNav } from '../hooks/useAgendaNav.js';
import { useViewAgenda } from '../hooks/useAgenda.js';
import { DayCalendar, Legend } from '../components/DayCalendar.jsx';
import { MonthLegend, MonthView } from '../components/MonthView.jsx';
import { TenantChip, TenantSlot } from '../components/TenantSlot.jsx';
import { ViewSwitch } from '../components/ViewSwitch.jsx';
import { WeekView } from '../components/WeekView.jsx';
import { WaitlistDialog } from '../components/WaitlistDialog.jsx';
import { BookingHint } from '../components/BookingHint.jsx';
import { dayInfo } from '../utils/day-info.js';
import { tenantEvent } from '../utils/month-events.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Próximo turno activo de la inquilina, para el acceso rápido del encabezado. */
function useNextReservation() {
  const { data } = useMyReservations();
  const now = useNow();
  return (data ?? [])
    .filter((r) => isActive(r, now) && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)[0];
}

/**
 * El último día que se puede reservar (la misma cuenta que hace el servidor), si lo que se está mirando se pasa de ahí.
 */
function lastBookableIfBeyond({ view, day, weekStart }, settings) {
  if (!settings) return null;
  const last = addDays(startOfWeek(today()), (settings.bookingWeeksAhead ?? 8) * 7 + 6);
  const shownTo = { dia: day, semana: addDays(weekStart, 6), mes: monthRange(day).to }[view];
  return shownTo > last ? last : null;
}

/** Reservar: la agenda por día, semana o mes con los horarios libres, los propios y los ocupados. */
export function TenantAgendaPage() {
  useTitle('Reservar');
  const { user } = useSession();
  const navigate = useNavigate();
  const nav = useAgendaNav('onzari-vista-reservar');
  const settings = useSettings();
  const agenda = useViewAgenda(nav);
  const next = useNextReservation();
  const [booking, setBooking] = useState(null);
  const [waiting, setWaiting] = useState(null);
  const [boxInfo, setBoxInfo] = useState(null);
  const s = settings.data;
  const boxes = agenda.data?.boxes;
  const lastBookable = lastBookableIfBeyond(nav, s);

  // Al entrar, si hoy ya no quedan horarios libres, abrir en el primer día que tenga (como la demo). En el mes no hace
  // falta, y si ya eligió un día o vuelve a «Hoy» se queda donde pidió.
  const picked = useRef(false);
  useEffect(() => {
    const data = agenda.data;
    if (nav.explicit) picked.current = true;
    if (picked.current || nav.view === 'mes' || data?.days[0]?.date !== nav.weekStart) return;
    picked.current = true;
    const t = today();
    const first = data.days.find((d) => d.date >= t && dayInfo(d).free > 0);
    if (!first) nav.goTo(addDays(nav.weekStart, 7));
    else if (first.date !== t) nav.goTo(first.date);
  }, [agenda.data, nav]);

  const agreed = agenda.data?.agreedPrice;
  // Lo que hace cada bloque al tocarlo, igual en el día y en la semana.
  const actions = {
    onBook: (it, box, date) =>
      setBooking({
        box,
        boxStyle: boxStyle(boxes, box.id),
        date,
        start: it.start,
        end: it.end,
        price: it.price,
      }),
    onMine: () => navigate('/mis-reservas'),
    onWait: (it, box, date) => setWaiting({ box, date, start: it.start, end: it.end, waiting: it.waiting }),
  };
  return (
    <>
      <section className="page-head">
        <div>
          <p className="eyebrow">Hola, {user.name.split(' ')[0]}</p>
          <h1>Reservá tu box</h1>
          {s && (
            <p className="muted">
              Turnos de {s.slotHours} h ·{' '}
              {priceRangeText(boxes, agenda.data?.pricePerHour ?? s.pricePerHour, { agreed })} la hora
            </p>
          )}
        </div>
        {next && (
          <button type="button" className="next-chip" onClick={() => navigate('/mis-reservas')}>
            <Icon name="calendar" size={18} />
            <span>
              <small>Tu próximo turno{relDays(next.date) ? ` · ${relDays(next.date)}` : ''}</small>
              <strong>
                {next.box?.name} · {fmtDateShort(next.date)} · {shortRange(next.start, next.end)}
              </strong>
            </span>
          </button>
        )}
      </section>

      <BookingHint />

      <div className="agenda-bar">
        <ViewSwitch nav={nav} />
      </div>

      {(agenda.error && !agenda.data) || (settings.error && !s) ? (
        <ErrorState
          error={agenda.error ?? settings.error}
          onRetry={() => {
            agenda.refetch();
            settings.refetch();
          }}
        />
      ) : nav.view === 'mes' ? (
        <MonthView agenda={agenda.data} nav={nav} isFetching={agenda.isFetching} eventOf={tenantEvent} />
      ) : nav.view === 'semana' ? (
        <WeekView
          agenda={agenda.data}
          nav={nav}
          isFetching={agenda.isFetching}
          renderChip={(item, box, date) => <TenantChip item={item} box={box} date={date} {...actions} />}
        />
      ) : (
        <DayCalendar
          agenda={agenda.data}
          settings={s}
          pricePerHour={agenda.data?.pricePerHour}
          nav={nav}
          isFetching={agenda.isFetching}
          onBoxInfo={setBoxInfo}
          renderItem={(item, box, date, pos) => (
            <TenantSlot item={item} box={box} date={date} pos={pos} {...actions} />
          )}
        />
      )}

      {lastBookable && (
        <p className="small muted agenda-note">
          Por ahora se puede reservar hasta el {fmtDate(lastBookable).toLowerCase()}.
        </p>
      )}
      {nav.view === 'mes' ? (
        <MonthLegend boxes={boxes ?? []} />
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
      <WaitlistDialog slot={waiting} onClose={() => setWaiting(null)} />
      <BoxInfoDialog
        box={boxInfo}
        style={boxInfo ? boxStyle(boxes, boxInfo.id) : undefined}
        settings={s}
        pricePerHour={agenda.data?.pricePerHour}
        agreedPrice={agreed}
        onClose={() => setBoxInfo(null)}
      />
    </>
  );
}
