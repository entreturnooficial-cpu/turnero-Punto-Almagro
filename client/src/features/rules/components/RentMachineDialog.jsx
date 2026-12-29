import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { EmptyState, ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { fmtDateShort, hoursLabel, isPast, money, shortRange } from '../../../shared/utils/format.js';
import { openCheckout } from '../../payments/checkout.js';
import { reservationsApi, useMyReservations } from '../../reservations/index.js';
import { machinePrice, useSettings } from '../../settings/index.js';
import { hourBlocks, pickHours } from '../utils/hours.js';

const STATE = { free: 'Libre', busy: 'Ocupada', mine: 'Ya es tuya', past: 'Ya pasó' };
const turnLabel = (r) => `${fmtDateShort(r.date)} · ${r.box?.name} · ${shortRange(r.start, r.end)}`;

/**
 * Alquilar una máquina por horas: en cuál de sus turnos la usa, a qué hora, y paga solo esas horas por
 * Mercado Pago. Los demás turnos (y el resto de ese) quedan sin máquina.
 */
export function RentMachineDialog({ machine, onClose }) {
  const navigate = useNavigate();
  const { data: settings } = useSettings();
  const mine = useMyReservations();
  const [turnId, setTurnId] = useState('');
  const [picked, setPicked] = useState(null); // { start, end }

  const turns = (mine.data ?? [])
    .filter((r) => r.status === 'confirmada' && !isPast(r.date, r.end))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
  const turn = turns.length === 1 ? turns[0] : turns.find((r) => r.id === turnId);

  const hours = useQuery({
    queryKey: ['machine-hours', machine.id, turn?.id],
    queryFn: () => reservationsApi.machineHours({ id: turn.id, machineId: machine.id }),
    enabled: Boolean(turn),
    staleTime: 0,
    gcTime: 0,
  });
  const rent = useMutation({
    mutationFn: reservationsApi.rentMachine,
    onSuccess: (checkout) => openCheckout(checkout, navigate),
    // Lo más probable es que otra profesional la haya tomado recién: que se vea.
    onError: () => {
      setPicked(null);
      hours.refetch();
    },
  });

  const blocks = hours.data ? hourBlocks(hours.data) : [];
  const min = hours.data?.minMinutes ?? 60;
  const minutes = picked ? picked.end - picked.start : 0;
  const amount = picked ? machinePrice(picked, hours.data.machine.pricePerHour) : 0;
  const anyFree = blocks.some((b) => b.state === 'free');
  const chooseTurn = (id) => {
    setTurnId(id);
    setPicked(null);
    rent.reset();
  };

  let body;
  if (rent.isPending || rent.isSuccess) {
    body = (
      <div className="paying" role="status">
        <span className="spinner big-spinner" aria-hidden="true" />
        <p>
          <strong>Te llevamos a Mercado Pago…</strong>
        </p>
        <p className="muted small">
          La máquina queda guardada {settings?.payWindowMin ?? 15} minutos mientras pagás.
        </p>
      </div>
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
            Reservar un box
          </Link>
        }
      >
        Las máquinas se usan durante tu turno. Primero reservá un box y después volvé a alquilarla.
      </EmptyState>
    );
  } else {
    body = (
      <div className="rent">
        <label className="field">
          <span>¿En qué turno la vas a usar?</span>
          <select value={turn?.id ?? ''} onChange={(e) => chooseTurn(e.target.value)}>
            {!turn && <option value="">Elegí un turno</option>}
            {turns.map((r) => (
              <option key={r.id} value={r.id}>
                {turnLabel(r)}
              </option>
            ))}
          </select>
        </label>

        {turn && hours.isPending && <Spinner label="Buscando qué horas están libres…" />}
        {turn && hours.error && <ErrorState error={hours.error} onRetry={hours.refetch} />}
        {turn && hours.data && (
          <fieldset className="hour-pick">
            <legend>¿A qué hora?</legend>
            <p className="small muted">
              {anyFree
                ? `Tocá la primera y la última hora que la necesitás.${
                    min > 60 ? ` Se alquila por ${hoursLabel(min)} como mínimo.` : ''
                  }`
                : 'Ya no quedan horas libres de esta máquina en ese turno.'}
            </p>
            <div className="hour-grid">
              {blocks.map((b) => {
                const on = Boolean(picked) && b.start >= picked.start && b.end <= picked.end;
                return (
                  <button
                    key={b.start}
                    type="button"
                    className={`hour${on ? ' on' : ''} ${b.state}`}
                    aria-pressed={on}
                    disabled={b.state !== 'free'}
                    onClick={() => {
                      setPicked(pickHours(blocks, picked, b, min));
                      rent.reset();
                    }}
                  >
                    <strong>{shortRange(b.start, b.end)}</strong>
                    <small>{on ? 'Elegida' : STATE[b.state]}</small>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Siempre a la vista: si apareciera al elegir, las horas se correrían justo antes del segundo toque. */}
        {turn && hours.data && anyFree && (
          <div className={`rent-total${picked ? '' : ' empty-total'}`} role="status">
            <span>
              {picked
                ? `${shortRange(picked.start, picked.end)} · ${hoursLabel(minutes)}`
                : 'Todavía no elegiste horas'}
            </span>
            <strong>{money(amount)}</strong>
          </div>
        )}
        {picked && minutes < min && (
          <p className="small warn-text">
            Se alquila por {hoursLabel(min)} como mínimo y acá no entran. Elegí otra hora.
          </p>
        )}
        <FormError>{rent.error?.message}</FormError>
        {turn && hours.data && anyFree && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              disabled={!picked || minutes < min}
              onClick={() => rent.mutate({ id: turn.id, machineId: machine.id, ...picked })}
            >
              <Icon name="lock" size={18} />
              {picked ? `Pagar ${money(amount)} con Mercado Pago` : 'Elegí las horas'}
            </button>
            {settings && (
              <p className="small muted">
                {hours.data.removable
                  ? `La máquina se paga entera. Si la quitás del turno con ${settings.cancelDays} días o más de anticipación, se devuelve todo; después ya no se puede quitar.`
                  : `La máquina se paga entera. Como faltan menos de ${settings.cancelDays} días para ese turno, después no la vas a poder quitar.`}
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <Modal
      open
      title={`Alquilar ${machine.name}`}
      onClose={rent.isPending || rent.isSuccess ? undefined : onClose}
      className="bk-modal"
      autoFocus={false}
    >
      {body}
    </Modal>
  );
}
