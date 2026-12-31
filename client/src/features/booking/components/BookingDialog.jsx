import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { FormError } from '../../../shared/ui/feedback.jsx';
import { photosOf } from '../../../shared/utils/photos.js';
import {
  addDays,
  fmtDateShort,
  hoursLabel,
  money,
  startOfWeek,
  today,
} from '../../../shared/utils/format.js';
import { policyLines, quote } from '../../settings/index.js';
import { useSlotStates } from '../../agenda/hooks/useAgenda.js';
import { openCheckout, paymentsApi } from '../../payments/checkout.js';
import { useBook } from '../hooks/useBooking.js';
import { Ticket } from './Ticket.jsx';
import { TermsDialog } from './TermsDialog.jsx';
import { DaysPicker } from './DaysPicker.jsx';
import { SeriesGrid } from './SeriesGrid.jsx';
import { bookingApi } from '../api/booking.api.js';
import { FIXED_WEEKS, MAX_DATES } from '../constants.js';
import { whyNoBooking, whyNoDeposit } from '../utils/deposit.js';
import { PrivacyDialog, authApi } from '../../auth/index.js';
import { owedSummary, useMyReservations } from '../../reservations/index.js';

const STEPS = ['Monto', 'Confirmar y pagar'];
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const WEEKS = [
  [1, 'Solo este día'],
  [FIXED_WEEKS, `${FIXED_WEEKS} semanas`],
];

/**
 * Máquinas y en qué días elegidos están ocupadas en ese horario (busyOn). Cada día se pide una sola
 * vez: al sumar días o semanas, solo se piden las fechas nuevas.
 */
async function machinesFor(qc, dates, start, end) {
  const lists = await Promise.all(
    dates.map((date) =>
      qc.fetchQuery({
        queryKey: ['machines-day', date, start, end],
        queryFn: () => bookingApi.machinesAvailability({ date, start, end }),
        staleTime: 60_000,
      }),
    ),
  );
  return lists[0].map((m) => {
    const busyOn = dates.filter((_, i) => !lists[i].find((x) => x.id === m.id)?.available);
    return { ...m, available: busyOn.length === 0, busyOn };
  });
}

function Stepper({ step }) {
  return (
    <ol className="steps" aria-label="Pasos">
      {STEPS.map((name, i) => {
        const k = i + 1;
        const cls = k < step ? 'is-done' : k === step ? 'is-current' : '';
        return (
          <li key={name} className={cls} aria-current={k === step ? 'step' : undefined}>
            {name}
          </li>
        );
      })}
    </ol>
  );
}

function Option({ selected, onClick, title, sub, amount, icon, flag, disabled }) {
  return (
    <button
      type="button"
      className={`opt${selected ? ' selected' : ''}`}
      aria-pressed={selected}
      onClick={onClick}
      disabled={disabled}
    >
      {icon && (
        <span className="opt-ico">
          <Icon name={icon} size={22} />
        </span>
      )}
      <span className="opt-text">
        <strong>{title}</strong>
        <small>{sub}</small>
      </span>
      {amount && <span className="opt-amount">{amount}</span>}
      {flag && <span className="opt-flag">{flag}</span>}
    </button>
  );
}

/**
 * Reserva en dos pasos: cuánto pagar (seña o total, si se repite todas las semanas y si se suman
 * otros días) y confirmar aceptando los términos. Todos los días van en un solo pago, siempre por
 * Mercado Pago (es el único medio de pago).
 * slot = { box, boxStyle, date, start, end, price, extra } (extra: un rato publicado solo para ese día).
 */
export function BookingDialog({ slot, settings, onClose }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const book = useBook();

  const [step, setStep] = useState(1); // 1, 2 o 'redirect'
  const [weeks, setWeeks] = useState(1);
  const [pickDays, setPickDays] = useState(false); // se abrió "Agregar días"
  const [weekStart, setWeekStart] = useState(() => startOfWeek(slot.date)); // la semana que se mira
  const [extra, setExtra] = useState([]); // días sumados a mano
  const [payType, setPayType] = useState(null);
  const [price, setPrice] = useState(slot.price); // lo que sale el turno en la agenda, o lo que avisó el servidor
  const [terms, setTerms] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [error, setError] = useState(null);
  // Reservas ya creadas (retenidas): si falla el link de pago, se reintenta solo eso.
  const [created, setCreated] = useState(null);
  const [service, setService] = useState('');
  const [machineIds, setMachineIds] = useState([]);
  const [askPrivacy, setAskPrivacy] = useState(false);
  const why = useRef(null);
  // Si vuelve al primer paso por un error, que se vea el motivo: queda más abajo que la pantalla.
  useEffect(() => {
    if (error && step === 1) why.current?.scrollIntoView?.({ block: 'center' });
  }, [error, step]);
  const mine = useMyReservations();

  const { box, boxStyle, date, start, end } = slot;
  // Los días elegidos (el de la agenda y los sumados), cada uno repetido las semanas elegidas.
  const picked = [date, ...extra];
  const series = [
    ...new Set(picked.flatMap((d) => Array.from({ length: weeks }, (_, i) => addDays(d, i * 7)))),
  ].sort();
  // Ese horario se mira en todas esas fechas y en la semana que muestra "Agregar días".
  const span = [...series, ...(pickDays ? [weekStart, addDays(weekStart, 6)] : [])].sort();
  const slots = useSlotStates({
    boxId: box.id,
    start,
    end,
    from: span[0],
    to: span.at(-1),
    enabled: weeks > 1 || pickDays,
  });
  const states = slots.data ?? {};
  // El día elegido en la agenda siempre va; las demás fechas, si siguen libres.
  const isOk = (d) => d === date || states[d] === 'libre';
  const known = series.every((d) => d === date || states[d] !== undefined);
  // Si ya se reservó y solo falta pagar, son esas: en la agenda ya figuran como suyas.
  const dates = created ? created.map((r) => r.date).sort() : known ? series.filter(isOk) : undefined;
  const n = dates?.length ?? 0;
  const tooMany = n > MAX_DATES;
  // Último lunes que se puede mirar: la semana del último día que se puede reservar (como el servidor).
  const lastWeek = addDays(startOfWeek(today()), (settings.bookingWeeksAhead ?? 8) * 7);
  const lastDay = addDays(lastWeek, 6);
  // De las que se saltean, cuáles es porque todavía no se puede reservar tan adelante (las otras: ocupadas o cerradas).
  const tooFar = series.filter((d) => d > lastDay).length;
  const taken = series.length - n - tooFar;
  // Máquinas que se pueden sumar (y si están libres en ese horario todos los días elegidos).
  const machineDates = dates ?? [date];
  const machinesQuery = useQuery({
    queryKey: ['machines-availability', machineDates.join(','), start, end],
    queryFn: () => machinesFor(qc, machineDates, start, end),
    placeholderData: keepPreviousData,
  });
  const machines = machinesQuery.data ?? [];
  const chosen = machines.filter((m) => m.available && machineIds.includes(m.id));
  // El precio por hora (el del box, o el arreglado con quien reserva) viene en el precio del
  // turno de la agenda.
  const pricePerHour = Number.isFinite(price) ? price / ((end - start) / 60) : settings.pricePerHour;
  const q = quote(settings, start, end, { pricePerHour, machines: chosen });
  // Lo que suman las máquinas marcadas a toda la reserva: van por todo el turno, en cada día elegido.
  const machinesTotal = (q.total - quote(settings, start, end, { pricePerHour }).total) * Math.max(n, 1);
  // Si se puede dejar seña, o por qué no. En un turno fijo cuentan las semanas que pidió, aunque alguna se saltee.
  const owed = owedSummary(mine.data ?? []);
  const noBooking = whyNoBooking(settings, owed);
  const noSena =
    noBooking ||
    (known
      ? whyNoDeposit(settings, { turns: Math.max(n, 1), asked: weeks > 1 ? series.length : n, owed })
      : 'Según las fechas que estén libres');
  // Si no, pero fijándolo sí, se lo contamos (si entra al menos una semana más de las que se pueden reservar).
  const fixed = picked.length * FIXED_WEEKS;
  const senaIfFixed =
    weeks === 1 &&
    noSena &&
    !noBooking &&
    !slot.extra &&
    fixed <= MAX_DATES &&
    addDays(date, 7) <= lastDay &&
    !whyNoDeposit(settings, { turns: fixed, owed });
  // Lo que sale cada turno: si ya se reservó, lo que quedó guardado.
  const { total, deposit } = created?.[0] ?? q;
  const each = payType === 'sena' ? deposit : total;
  const amountNow = each * n;
  const balance = (total - each) * n;
  const many = n > 1;
  const busy = book.isPending;

  const pay = (type) => {
    setPayType(type);
    setError(null);
    setStep(2);
  };

  async function confirm() {
    setError(null);
    try {
      if (!created) {
        const res = await book.mutateAsync({
          boxId: box.id,
          dates,
          start,
          end,
          payType,
          method: 'mp',
          acceptTerms: true,
          termsVersion: settings.termsVersion,
          service: service.trim() || undefined,
          // Solo las que están libres todos los días elegidos (las otras quedan sin marcar).
          machineIds: chosen.length ? chosen.map((m) => m.id) : undefined,
          // Lo que se le mostró: si cambió mientras elegía, el servidor avisa en vez de cobrar otra cosa.
          total: q.total,
          deposit: payType === 'sena' ? q.deposit : undefined,
        });
        setCreated(res.reservations);
        if (!res.checkout)
          throw new Error('Reservamos el turno, pero no pudimos abrir Mercado Pago. Probá de nuevo.');
        setStep('redirect');
        return openCheckout(res.checkout, navigate);
      }
      setStep('redirect');
      return openCheckout(await paymentsApi.checkoutForBooking(created[0].id), navigate);
    } catch (err) {
      setStep(2);
      if (err.code === 'PRIVACY_REQUIRED') {
        setAskPrivacy(true);
        return;
      }
      setError(err.message);
      if (err.code === 'PRICE_CHANGED') setPrice(err.details.price);
      // La seña ya no va (cambiaron los turnos libres o los ajustes) o cambió el precio: que elija de nuevo, con lo que
      // haya ahora.
      if (['DEPOSIT_NOT_ALLOWED', 'PRICE_CHANGED'].includes(err.code)) {
        setPayType(null);
        setStep(1);
      }
      if (err.status === 409) {
        qc.invalidateQueries({ queryKey: ['agenda'] });
        qc.invalidateQueries({ queryKey: ['settings'] });
        // Si una máquina se ocupó mientras tanto, que se vea: se vuelven a pedir todos los días.
        qc.invalidateQueries({ queryKey: ['machines-day'] });
        qc.invalidateQueries({ queryKey: ['machines-availability'] });
      }
    }
  }

  const ticket = (
    <Ticket
      boxName={box.name}
      style={boxStyle}
      dates={dates ?? [date]}
      weeks={weeks}
      start={start}
      end={end}
      total={total * Math.max(n, 1)}
    />
  );
  let body;

  if (step === 'redirect') {
    body = (
      <div className="paying" role="status">
        <span className="spinner big-spinner" aria-hidden="true" />
        <p>
          <strong>Te llevamos a Mercado Pago…</strong>
        </p>
        <p className="muted small">
          El turno queda guardado {settings.payWindowMin ?? 15} minutos mientras pagás.
        </p>
      </div>
    );
  } else {
    body = (
      <div className="bk-step" key={step}>
        <Stepper step={step} />
        {ticket}

        {step === 1 && (
          <>
            <div className="repeat">
              <span className="repeat-label" id="bk-repeat">
                ¿Lo querés fijo todas las semanas?
              </span>
              <div className="seg" role="group" aria-labelledby="bk-repeat">
                {WEEKS.map(([w, label]) => (
                  <button
                    key={w}
                    type="button"
                    className={weeks === w ? 'on' : ''}
                    aria-pressed={weeks === w}
                    onClick={() => setWeeks(w)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {senaIfFixed && (
                <p className="small repeat-perk">
                  <Icon name="check" size={15} />
                  Fijándolo {FIXED_WEEKS} semanas podés pagar ahora solo el {settings.depositPct}%.
                </p>
              )}
              {weeks > 1 && !known && !slots.error && (
                <p className="small muted">Buscando si está libre esas semanas…</p>
              )}
              {weeks > 1 && known && (
                <>
                  {extra.length ? (
                    // Varios días: una fila por semana y una columna por día.
                    <SeriesGrid dates={series} isOk={isOk} lastDay={lastDay} />
                  ) : (
                    <div className="series">
                      {series.map((d) => {
                        const ok = isOk(d);
                        const what = ok
                          ? 'disponible'
                          : d > lastDay
                            ? 'todavía no se puede reservar'
                            : 'ocupado o cerrado';
                        return (
                          <span key={d} className={ok ? 'ok' : 'no'} title={capital(what)}>
                            {ok ? <Icon name="check" size={13} /> : '×'}
                            {fmtDateShort(d)}
                            <span className="sr-only"> {what}</span>
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {n < series.length && (
                    <p className="small muted">
                      {taken > 0 && 'Las fechas ocupadas o cerradas se saltean. '}
                      {tooFar > 0 && `Por ahora se puede reservar hasta el ${fmtDateShort(lastDay)}. `}
                      {n > 1 ? 'Se reservan' : 'Se reserva'} {n} de {series.length}.
                    </p>
                  )}
                </>
              )}
            </div>
            {pickDays ? (
              <DaysPicker
                boxName={box.name}
                start={start}
                end={end}
                weekStart={weekStart}
                lastWeek={lastWeek}
                onWeek={setWeekStart}
                base={date}
                included={series.filter((d) => !picked.includes(d))}
                extra={extra}
                weeks={weeks}
                states={states}
                count={n}
                max={MAX_DATES}
                onToggle={(d) => setExtra((xs) => (xs.includes(d) ? xs.filter((x) => x !== d) : [...xs, d]))}
              />
            ) : (
              <button type="button" className="add-days" onClick={() => setPickDays(true)}>
                <Icon name="plus" size={18} />
                <span>
                  <strong>Agregar días</strong>
                  <small>El mismo consultorio y horario otro día, todo en un solo pago</small>
                </span>
              </button>
            )}
            {(weeks > 1 || pickDays) && slots.error && <FormError>{slots.error.message}</FormError>}
            {tooMany && (
              <p className="small warn-text" role="status">
                Son {n} turnos y se pueden reservar hasta {MAX_DATES} juntos: sacá algún día o elegí menos
                semanas.
              </p>
            )}
            <div className="field">
              <label htmlFor="bk-service">¿Qué vas a hacer? (opcional)</label>
              <input
                id="bk-service"
                type="text"
                value={service}
                maxLength={120}
                placeholder="Ej.: consultas de nutrición"
                onChange={(e) => setService(e.target.value)}
              />
            </div>
            {machines.length > 0 && (
              <fieldset className="machines-pick">
                <legend>¿Sumás algún equipo?</legend>
                {machines.map((m) => (
                  <label key={m.id} className={`machine-opt${m.available ? '' : ' busy'}`}>
                    <input
                      type="checkbox"
                      checked={m.available && machineIds.includes(m.id)}
                      disabled={!m.available || Boolean(created)}
                      onChange={(e) =>
                        setMachineIds((ids) =>
                          e.target.checked ? [...ids, m.id] : ids.filter((x) => x !== m.id),
                        )
                      }
                    />
                    {m.photos?.length > 0 && <img src={photosOf('machines', m)[0].src} alt="" />}
                    <span>
                      <strong>{m.name}</strong>
                      <small>
                        {m.available
                          ? `${money(m.pricePerHour)} la hora`
                          : machineDates.length > 1 && m.busyOn?.length
                            ? `Ocupado el ${fmtDateShort(m.busyOn[0]).toLowerCase()}${m.busyOn.length > 1 ? ' y otros días' : ''} en ese horario`
                            : 'Ocupado en ese horario'}
                      </small>
                    </span>
                  </label>
                ))}
                <p className="small muted">
                  {chosen.length > 0 && (
                    <>
                      <strong>
                        {chosen.length === 1 ? 'Suma' : 'Suman'} {money(machinesTotal)}.
                      </strong>{' '}
                    </>
                  )}
                  Van por todo el turno ({hoursLabel(end - start)}
                  {many ? `, en los ${n} turnos` : ''}). ¿Necesitás un equipo menos horas? Reservá el
                  consultorio y después alquilá el equipo por hora en <Link to="/equipos">Equipos</Link>.
                </p>
              </fieldset>
            )}
            <h3 className="q" ref={why}>
              ¿Cuánto pagás ahora?
            </h3>
            <FormError>{error}</FormError>
            <div className="opts">
              <Option
                selected={payType === 'total'}
                onClick={() => {
                  pay('total');
                }}
                disabled={!n || tooMany || Boolean(noBooking)}
                title="Todo ahora"
                amount={n > 0 && money(total * n)}
                sub={noBooking || (many ? `${n} turnos abonados` : 'Ya queda todo abonado')}
                flag={!noBooking && 'Recomendado'}
              />
              {settings.depositFrom !== null && (
                <Option
                  selected={payType === 'sena' && !noSena}
                  onClick={() => {
                    pay('sena');
                  }}
                  disabled={!n || tooMany || Boolean(noSena)}
                  title={`Seña del ${settings.depositPct}%`}
                  amount={noSena ? null : money(deposit * n)}
                  sub={
                    noSena ||
                    `El resto (${money((total - deposit) * n)}) ${many ? 'antes de cada turno' : 'antes del turno'}`
                  }
                />
              )}
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h3 className="q">Revisá y confirmá</h3>
            <dl className="recap">
              <dt>Pagás ahora</dt>
              <dd>
                <strong>{money(amountNow)}</strong> · {payType === 'total' ? 'total' : 'seña'}
              </dd>
              {many && (
                <>
                  <dt>Turnos</dt>
                  <dd>{dates.map(fmtDateShort).join(', ')}</dd>
                </>
              )}
              {balance > 0 && (
                <>
                  <dt>Saldo</dt>
                  <dd>
                    {money(balance)} {many ? 'antes de cada turno' : 'antes del turno'}
                  </dd>
                </>
              )}
              <dt>Medio</dt>
              <dd>Mercado Pago (tarjeta o dinero en cuenta)</dd>
            </dl>
            <details className="policy">
              <summary>¿Y si tengo que cancelar?</summary>
              <ul>
                {policyLines(settings).map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </details>
            <label className={`check-card${terms ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
                disabled={Boolean(created)}
              />
              <span>
                Acepto los{' '}
                <button type="button" className="inline-link" onClick={() => setShowTerms(true)}>
                  términos y condiciones
                </button>
                : dejo el espacio limpio y ordenado al terminar.
              </span>
            </label>
            <FormError>{error}</FormError>
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              onClick={confirm}
              disabled={!terms || busy}
            >
              {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={18} />}
              {`Pagar ${money(amountNow)} con Mercado Pago`}
            </button>
          </>
        )}

        {step > 1 && !created && (
          <button type="button" className="back-link" onClick={() => setStep(step - 1)} disabled={busy}>
            <Icon name="left" size={16} />
            Volver
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      <Modal
        open
        title="Reservar turno"
        onClose={busy || step === 'redirect' ? undefined : onClose}
        className="bk-modal"
        autoFocus={false}
      >
        {body}
      </Modal>
      <TermsDialog open={showTerms} settings={settings} onClose={() => setShowTerms(false)} />
      <PrivacyDialog
        open={askPrivacy}
        onClose={() => setAskPrivacy(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setAskPrivacy(false)}>
              Volver
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                try {
                  const p = await authApi.privacy();
                  await authApi.acceptPrivacy({ version: p.version, hash: p.hash });
                  setAskPrivacy(false);
                  confirm();
                } catch (err) {
                  setAskPrivacy(false);
                  setError(err.message);
                }
              }}
            >
              Acepto y reservo
            </button>
          </>
        }
      />
    </>
  );
}
