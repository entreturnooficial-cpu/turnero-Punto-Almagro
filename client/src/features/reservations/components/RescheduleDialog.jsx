import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { addDays, fmtDate, range, today } from '../../../shared/utils/format.js';
import { agendaApi } from '../../agenda/api/agenda.api.js';
import { adminReservationsApi } from '../api/reservations.api.js';
import { reservationText } from '../utils/reservations.js';

const DAYS_AHEAD = 41; // lo que la API entrega de una vez

/**
 * Cambiar un turno de día: muestra los horarios libres de la misma duración en su mismo box (la administradora
 * ve todos) y lo mueve. Lo pagado sigue valiendo. Las reglas (cuántas veces, hasta cuántos días antes, el box)
 * las aplica la API.
 */
export function RescheduleDialog({ reservation: r, onClose, isAdmin = false }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [pick, setPick] = useState(null);
  const from = addDays(today(), 1);
  const agenda = useQuery({
    queryKey: ['reschedule-options', r.id, from],
    queryFn: () => agendaApi.range(from, addDays(from, DAYS_AHEAD)),
  });
  const move = useMutation({
    mutationFn: (to) => adminReservationsApi.reschedule(r.id, to),
    onSuccess: () => {
      refresh();
      toast('Listo: el turno cambió de día. Te mandamos el detalle por mail.');
      onClose();
    },
  });

  const duration = r.end - r.start;
  // Cada box vale distinto según cómo está equipado: la profesional se queda en el suyo.
  const fromBox = r.box?.id ?? r.box;
  const boxes = (agenda.data?.boxes ?? []).filter((b) => isAdmin || b.id === fromBox);
  const options = [];
  for (const day of agenda.data?.days ?? []) {
    for (const box of boxes) {
      for (const it of day.boxes[box.id] ?? []) {
        if (it.kind === 'libre' && !it.past && !it.locked && it.end - it.start === duration) {
          options.push({ date: day.date, box, start: it.start, end: it.end });
        }
      }
    }
  }
  const byDate = options.reduce((m, o) => m.set(o.date, [...(m.get(o.date) ?? []), o]), new Map());
  const key = (o) => `${o.date}-${o.box.id}-${o.start}`;

  return (
    <Modal
      open
      title="Cambiar de día"
      onClose={onClose}
      autoFocus={false}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Volver
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!pick || move.isPending}
            onClick={() =>
              move.mutate({ boxId: pick.box.id, date: pick.date, start: pick.start, end: pick.end })
            }
          >
            {move.isPending && <span className="spinner" aria-hidden="true" />}
            Cambiar
          </button>
        </>
      }
    >
      <p className="muted small">
        Ahora: <strong>{reservationText(r)}</strong>
      </p>
      {!isAdmin && (
        <p className="small muted">
          Lo que pagaste sigue valiendo. Si después cancelás, la devolución se cuenta desde la fecha más
          temprana que tuvo el turno. El cambio es dentro del mismo box; si necesitás otro, pedíselo a la
          administración.
        </p>
      )}
      {agenda.isPending && <Spinner label="Buscando horarios libres…" />}
      {agenda.error && <ErrorState error={agenda.error} onRetry={agenda.refetch} />}
      {agenda.data && !options.length && (
        <p className="empty">No hay horarios libres de la misma duración{isAdmin ? '' : ' en tu box'}.</p>
      )}
      <div className="move-options" role="radiogroup" aria-label="Horarios libres">
        {[...byDate.entries()].slice(0, 14).map(([date, list]) => (
          <div key={date} className="move-day">
            <strong>{fmtDate(date)}</strong>
            <div className="move-slots">
              {list.map((o) => (
                <label key={key(o)} className={`move-slot${pick && key(pick) === key(o) ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="move"
                    checked={pick ? key(pick) === key(o) : false}
                    onChange={() => setPick(o)}
                  />
                  {o.box.name} · {range(o.start, o.end)}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
      <FormError>{move.error?.message}</FormError>
    </Modal>
  );
}
