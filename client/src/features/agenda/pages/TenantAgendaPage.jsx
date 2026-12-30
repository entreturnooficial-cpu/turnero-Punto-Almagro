import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState } from '../../../shared/ui/feedback.jsx';
import { useNow } from '../../../shared/hooks/useNow.js';
import { addDays, fmtDateShort, isPast, relDays, shortRange, today } from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { priceRangeText, useSettings } from '../../settings/index.js';
import { BoxInfoDialog, boxStyle } from '../../boxes/index.js';
import { BookingDialog } from '../../booking/index.js';
import { isActive, useMyReservations } from '../../reservations/index.js';
import { useDayNav } from '../hooks/useDayNav.js';
import { useWeekAgenda } from '../hooks/useAgenda.js';
import { DayCalendar, Legend } from '../components/DayCalendar.jsx';
import { TenantSlot } from '../components/TenantSlot.jsx';
import { WaitlistDialog } from '../components/WaitlistDialog.jsx';
import { BookingHint } from '../components/BookingHint.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

/** Próximo turno activo de la inquilina, para el acceso rápido del encabezado. */
function useNextReservation() {
  const { data } = useMyReservations();
  const now = useNow();
  return (data ?? [])
    .filter((r) => isActive(r, now) && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)[0];
}

/** Reservar: la agenda por día con los horarios libres, los propios y los ocupados. */
export function TenantAgendaPage() {
  useTitle('Reservar');
  const { user } = useSession();
  const navigate = useNavigate();
  const nav = useDayNav();
  const settings = useSettings();
  const agenda = useWeekAgenda(nav.weekStart);
  const next = useNextReservation();
  const [booking, setBooking] = useState(null);
  const [waiting, setWaiting] = useState(null);
  const [boxInfo, setBoxInfo] = useState(null);
  const s = settings.data;
  const boxes = agenda.data?.boxes;

  // Si hoy ya no quedan horarios libres, abrir en el primer día que tenga (como la demo).
  const picked = useRef(false);
  useEffect(() => {
    const data = agenda.data;
    if (picked.current || nav.explicit || !data || data.days[0]?.date !== nav.weekStart) return;
    picked.current = true;
    const t = today();
    const hasFree = (d) =>
      Object.values(d.boxes).some((items) => items.some((it) => it.kind === 'libre' && !it.past));
    const first = data.days.find((d) => d.date >= t && hasFree(d));
    if (!first) nav.goTo(addDays(nav.weekStart, 7));
    else if (first.date !== t) nav.goTo(first.date);
  }, [agenda.data, nav]);

  const agreed = agenda.data?.agreedPrice;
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

      {(agenda.error && !agenda.data) || (settings.error && !s) ? (
        <ErrorState
          error={agenda.error ?? settings.error}
          onRetry={() => {
            agenda.refetch();
            settings.refetch();
          }}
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
            <TenantSlot
              item={item}
              box={box}
              date={date}
              pos={pos}
              onBook={(it, b, d) =>
                setBooking({
                  box: b,
                  boxStyle: boxStyle(boxes, b.id),
                  date: d,
                  start: it.start,
                  end: it.end,
                  price: it.price,
                })
              }
              onMine={() => navigate('/mis-reservas')}
              onWait={(it, b, d) =>
                setWaiting({ box: b, date: d, start: it.start, end: it.end, waiting: it.waiting })
              }
            />
          )}
        />
      )}

      <Legend
        items={[
          ['free', 'Libre: tocalo para reservar'],
          ['mine', 'Tus turnos'],
          ['busy', 'Ocupado: tocalo y te avisamos si se libera'],
        ]}
      />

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
