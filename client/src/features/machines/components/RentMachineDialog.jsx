import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import {
  daysText,
  fmtDateShort,
  hoursLabel,
  isPast,
  money,
  shortRange,
} from '../../../shared/utils/format.js';
import { openCheckout } from '../../payments/checkout.js';
import { useMyReservations } from '../../reservations/index.js';
import { rentalPrice, useSettings } from '../../settings/index.js';
import { useMachineHours, useRentMachine } from '../hooks/useMachineRental.js';
import { splitHours } from '../utils/hours.js';
import { HourPicker } from './HourPicker.jsx';

/** Los turnos en los que se puede usar una máquina: los confirmados que todavía no terminaron. */
const rentableTurns = (reservations = []) =>
  reservations
    .filter((r) => r.status === 'confirmada' && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);

/** Hasta cuándo la puede quitar del turno (removable: si la alquila ahora, ¿todavía está a tiempo?). */
function removalText(removable, days) {
  if (removable)
    return days
      ? `Si lo quitás del turno con ${daysText(days)} o más de anticipación, se devuelve todo; después ya no se puede quitar.`
      : 'Si lo quitás antes de que empiece el turno, se devuelve todo; después ya no se puede quitar.';
  const why = days
    ? `${days === 1 ? 'falta' : 'faltan'} menos de ${daysText(days)} para ese turno`
    : 'ese turno ya empezó';
  return `Como ${why}, después no lo vas a poder quitar.`;
}

/**
 * Alquilar una máquina por horas: en cuál de sus turnos la usa y a qué hora. Paga solo esas horas, por Mercado
 * Pago; mientras paga, la máquina queda guardada.
 */
export function RentMachineDialog({ machine, onClose }) {
  const navigate = useNavigate();
  const { data: settings } = useSettings();
  const mine = useMyReservations();
  const rent = useRentMachine();
  const [turnId, setTurnId] = useState('');
  const [picked, setPicked] = useState(null); // { start, end }

  const turns = rentableTurns(mine.data);
  const turn = turns.length === 1 ? turns[0] : turns.find((r) => r.id === turnId);
  const slot = useMachineHours(turn?.id, machine.id);
  const leaving = rent.isPending || rent.isSuccess;

  const choose = (next) => {
    setPicked(next);
    rent.reset();
  };
  const pay = () =>
    rent.mutate(
      {
        turnId: turn.id,
        machineId: machine.id,
        ...picked,
        shown: rentalPrice(picked, slot.data.machine.pricePerHour),
      },
      {
        // Lo que se alquila no aparece en Mis reservas hasta que se paga: si vuelve sin pagar, queda acá.
        onSuccess: (checkout) => openCheckout(checkout, navigate, { back: null }),
        // Lo más probable es que otra profesional la haya tomado recién: que se vea.
        onError: () => {
          setPicked(null);
          slot.refetch();
        },
      },
    );

  let body;
  if (leaving) {
    body = (
      <div className="paying" role="status">
        <span className="spinner big-spinner" aria-hidden="true" />
        <p>
          <strong>Te llevamos a Mercado Pago…</strong>
        </p>
        <p className="muted small">
          El equipo queda guardado {settings?.payWindowMin ?? 15} minutos mientras pagás.
        </p>
      </div>
    );
  } else if (settings?.canCharge === false) {
    // Sin Mercado Pago conectado no se puede pagar: se dice antes de que elija el turno y las horas.
    body = (
      <p>
        Por ahora los equipos no se pueden alquilar desde acá. Si necesitás este, hablalo con la
        administración.{' '}
        <WhatsAppLink className="inline-link" about={`Te escribo por el equipo «${machine.name}».`}>
          Escribirle por WhatsApp
        </WhatsAppLink>
      </p>
    );
  } else if (mine.isPending) {
    body = <Spinner label="Buscando tus turnos…" />;
  } else if (mine.error) {
    body = <ErrorState error={mine.error} onRetry={mine.refetch} />;
  } else if (!turns.length) {
    body = (
      <EmptyState
        icon="calendar"
        action={
          <Link className="btn btn-primary" to="/agenda">
            Agendá tu espacio
          </Link>
        }
      >
        Los equipos se usan durante tu turno. Primero reservá un consultorio y después volvé acá para alquilar
        el equipo.
      </EmptyState>
    );
  } else {
    body = (
      <div className="rent">
        <label className="field">
          <span>¿En qué turno lo vas a usar?</span>
          <select
            value={turn?.id ?? ''}
            onChange={(e) => {
              setTurnId(e.target.value);
              choose(null);
            }}
          >
            {!turn && <option value="">Elegí un turno</option>}
            {turns.map((r) => (
              <option key={r.id} value={r.id}>
                {fmtDateShort(r.date)} · {r.box?.name} · {shortRange(r.start, r.end)}
              </option>
            ))}
          </select>
        </label>
        {turn && slot.isPending && <Spinner label="Buscando qué horas están libres…" />}
        {turn && slot.error && <ErrorState error={slot.error} onRetry={slot.refetch} />}
        {turn && slot.data && (
          <RentHours
            slot={slot.data}
            picked={picked}
            onPick={choose}
            onPay={pay}
            error={rent.error}
            cancelDays={settings?.cancelDays}
          />
        )}
      </div>
    );
  }

  return (
    <Modal
      open
      title={`Alquilar ${machine.name}`}
      onClose={rent.isSuccess ? undefined : onClose}
      onBack={onClose} // yendo a pagar, también: si Mercado Pago no abre, con «atrás» el navegador deja de ir
      busy={rent.isPending}
      className="bk-modal"
      autoFocus={false}
    >
      {body}
    </Modal>
  );
}

/** Las horas de un turno, cuánto sale lo elegido y el botón para pagarlo. slot: lo que dice la API de ese turno. */
function RentHours({ slot, picked, onPick, onPay, error, cancelDays }) {
  const { minMinutes: min, machine, removable } = slot;
  const hours = splitHours(slot);
  const length = picked ? picked.end - picked.start : 0;
  const amount = picked ? rentalPrice(picked, machine.pricePerHour) : 0;
  const tooShort = Boolean(picked) && length < min;
  return (
    <>
      <HourPicker hours={hours} picked={picked} min={min} onPick={onPick} />
      {hours.some((h) => h.state === 'free') && (
        <>
          {/* Siempre a la vista: si apareciera al elegir, las horas se correrían justo antes del segundo toque. */}
          <div className={`rent-total${picked ? ' on' : ''}`} role="status">
            <span>
              {picked
                ? `${shortRange(picked.start, picked.end)} · ${hoursLabel(length)}`
                : 'Todavía no elegiste horas'}
            </span>
            <strong>{money(amount)}</strong>
          </div>
          {tooShort && (
            <p className="small warn-text">
              Se alquila por {hoursLabel(min)} como mínimo y acá no entran. Elegí otra hora.
            </p>
          )}
          <FormError>{error?.message}</FormError>
          <button
            type="button"
            className="btn btn-primary btn-block btn-lg"
            disabled={!picked || tooShort}
            onClick={onPay}
          >
            <Icon name="lock" size={18} />
            {picked ? `Pagar ${money(amount)} con Mercado Pago` : 'Elegí las horas'}
          </button>
          {cancelDays !== undefined && (
            <p className="small muted">El equipo se paga entero. {removalText(removable, cancelDays)}</p>
          )}
        </>
      )}
    </>
  );
}
