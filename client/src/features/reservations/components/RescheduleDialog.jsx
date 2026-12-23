import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Seg } from '../../../shared/ui/Seg.jsx';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { addDays, fmtDate, money, range, today } from '../../../shared/utils/format.js';
import { agendaApi } from '../../agenda/api/agenda.api.js';
import { adminReservationsApi } from '../api/reservations.api.js';
import { reservationText } from '../utils/reservations.js';

const WEEK = 7; // de a cuántos días se va para atrás
const PAGE = 21; // días que se traen al abrir y cada vez que se piden más

const owedText = (owed) => (owed > 0 ? `Le quedan ${money(owed)} por pagar.` : 'No le queda nada por pagar.');

/**
 * Cambiar un turno de día: muestra los horarios libres de la misma duración en su mismo box (la administradora
 * ve todos) y lo mueve. Abre en la fecha del turno, por lejos que esté, y se pueden pedir más días. Lo pagado
 * sigue valiendo. Si ella lo pasa a un box más barato, el turno baja a ese precio y se devuelve lo pagado de
 * más. A uno más caro queda en el precio que tenía, salvo que el cambio lo haya pedido la profesional. Las
 * reglas (cuántas veces, hasta cuántos días antes, el box) las aplica la API.
 * Si ella lo pasa de box por un imprevisto, a la profesional se le pregunta si le sirve (needsAnswer). Si no le
 * sirve, acá elige otro día en el box nuevo o en el que había elegido, que vuelve al precio que tenía.
 */
export function RescheduleDialog({ reservation: r, onClose, isAdmin = false }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const [pick, setPick] = useState(null);
  // Por qué cambia de box: 'box' (hubo un problema: no se le cobra de más y se le pregunta si le sirve) o
  // 'pedido' (lo pidió la profesional).
  const [why, setWhy] = useState('box');
  // La administradora también puede pasarlo a otro box o a otra hora de hoy.
  const first = isAdmin ? today() : addDays(today(), 1);
  const latest = (a, b) => (a > b ? a : b);
  // Si el turno es en menos de una semana, se ve todo desde el primer día.
  const start = r.date > addDays(first, WEEK) ? r.date : first;
  const agenda = useInfiniteQuery({
    queryKey: ['reschedule-options', r.id, r.date, first],
    queryFn: ({ pageParam }) => agendaApi.range(pageParam.from, pageParam.to),
    initialPageParam: { from: start, to: addDays(start, PAGE - 1) },
    getPreviousPageParam: (_page, _pages, { from }) =>
      from > first ? { from: latest(first, addDays(from, -WEEK)), to: addDays(from, -1) } : undefined,
    // La profesional reserva hasta cierta fecha: lo que sigue llega trabado y ya no se piden más días.
    getNextPageParam: (page, _pages, { to }) =>
      page.days.some((d) => Object.values(d.boxes).some((items) => items.some((it) => it.locked)))
        ? undefined
        : { from: addDays(to, 1), to: addDays(to, PAGE) },
  });
  const prices = useQuery({
    queryKey: ['box-prices', r.id],
    queryFn: () => adminReservationsApi.boxPrices(r.id),
    enabled: isAdmin,
  });
  const move = useMutation({
    mutationFn: (to) => adminReservationsApi.reschedule(r.id, to),
    onSuccess: (moved) => {
      refresh();
      toast(
        isAdmin && moved?.needsAnswer
          ? `Listo: el turno cambió. Le mandamos un mail a ${who} para que diga si le sirve.`
          : `Listo: el turno cambió de día. ${isAdmin ? 'Le' : 'Te'} mandamos el detalle por mail.`,
      );
      onClose();
    },
    // Si no se pudo porque cambió el precio del box, se vuelve a buscar y lo ve de nuevo.
    onError: () => {
      if (!isAdmin) return;
      setWhy('box');
      prices.refetch();
    },
  });

  const who = r.tenant?.name?.split(' ')[0] ?? 'la profesional';
  const duration = r.end - r.start;
  // Cada box vale distinto según cómo está equipado: la profesional se queda en el suyo.
  const fromBox = r.box?.id ?? r.box;
  // Si la pasaron por un imprevisto, también puede volver al que había elegido (salvo ese mismo día).
  const own = !isAdmin && r.needsAnswer ? r.boxChange.from : null;
  const boxes = (agenda.data?.pages[0].boxes ?? []).filter(
    (b) => isAdmin || b.id === fromBox || b.id === own?.box,
  );
  const options = [];
  for (const day of agenda.data?.pages.flatMap((p) => p.days) ?? []) {
    for (const box of boxes) {
      if (own?.box === box.id && own.date === day.date) continue;
      for (const it of day.boxes[box.id] ?? []) {
        if (it.kind === 'libre' && !it.past && !it.locked && it.end - it.start === duration) {
          options.push({ date: day.date, box, start: it.start, end: it.end });
        }
      }
    }
  }
  const byDate = options.reduce((m, o) => m.set(o.date, [...(m.get(o.date) ?? []), o]), new Map());
  // Precio del box elegido, si no es el suyo. Con uno más barato siempre baja; con uno más caro, solo si lo pidió.
  const otherBox = isAdmin && pick && pick.box.id !== fromBox;
  const price = otherBox ? prices.data?.[pick.box.id] : undefined;
  const cheaper = price < r.total;
  const pricier = price > r.total;
  const newTotal = cheaper || (pricier && why === 'pedido') ? price : undefined;
  const refund = cheaper ? Math.max(0, r.paid - price) : 0;
  const backToOwn = own && pick && pick.box.id === own.box && own.box !== fromBox && own.total !== r.total;
  const ready = pick && (!otherBox || (price !== undefined && !prices.isFetching));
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
            disabled={!ready || move.isPending}
            onClick={() =>
              move.mutate({
                boxId: pick.box.id,
                date: pick.date,
                start: pick.start,
                end: pick.end,
                ...(newTotal !== undefined && { newTotal }),
                ...(otherBox && { requested: why === 'pedido' }),
              })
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
      {own && (
        <p className="small muted">
          Elegí el día que te sirva: no te gasta los cambios de día que tenés. Lo que pagaste sigue valiendo.
        </p>
      )}
      {!isAdmin && !own && (
        <p className="small muted">
          Lo que pagaste sigue valiendo. Si después cancelás, la devolución se cuenta desde la fecha más
          temprana que tuvo el turno. El cambio es dentro del mismo box; si necesitás otro, pedíselo a la
          administración.
        </p>
      )}
      {agenda.isPending && <Spinner label="Buscando horarios libres…" />}
      {agenda.error && <ErrorState error={agenda.error} onRetry={agenda.refetch} />}
      {agenda.data && !options.length && (
        <p className="empty">
          No hay horarios libres de la misma duración{isAdmin ? '' : ' en tu box'} en estos días.
        </p>
      )}
      <div className="move-options" role="radiogroup" aria-label="Horarios libres">
        {agenda.hasPreviousPage && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={agenda.isFetching}
            onClick={() => agenda.fetchPreviousPage()}
          >
            {agenda.isFetchingPreviousPage ? 'Buscando…' : 'Ver días anteriores'}
          </button>
        )}
        {[...byDate.entries()].map(([date, list]) => (
          <div key={date} className="move-day">
            <strong>
              {fmtDate(date)}
              {date === r.date && ' · mismo día'}
            </strong>
            <div className="move-slots">
              {list.map((o) => (
                <label key={key(o)} className={`move-slot${pick && key(pick) === key(o) ? ' on' : ''}`}>
                  <input
                    type="radio"
                    name="move"
                    checked={pick ? key(pick) === key(o) : false}
                    onChange={() => {
                      setPick(o);
                      if (o.box.id !== pick?.box.id) setWhy('box');
                    }}
                  />
                  {o.box.name} · {range(o.start, o.end)}
                </label>
              ))}
            </div>
          </div>
        ))}
        {agenda.hasNextPage && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={agenda.isFetching}
            onClick={() => agenda.fetchNextPage()}
          >
            {agenda.isFetchingNextPage ? 'Buscando…' : 'Ver más días'}
          </button>
        )}
      </div>
      {otherBox && prices.isPending && <Spinner label="Buscando el precio…" />}
      {otherBox && prices.error && <ErrorState error={prices.error} onRetry={prices.refetch} />}
      {backToOwn && (
        <p className="small move-price">
          En el {pick.box.name} el turno vuelve a salir <strong>{money(own.total)}</strong>. Si ya te
          devolvimos la diferencia, te queda como saldo para pagar.
        </p>
      )}
      {otherBox && price !== undefined && (
        <div className="move-price">
          {pricier && (
            <p className="small">
              En el {pick.box.name} este turno sale <strong>{money(price)}</strong> y hoy está en{' '}
              <strong>{money(r.total)}</strong>.
            </p>
          )}
          {cheaper && (
            <p className="small">
              El {pick.box.name} sale menos: el turno pasa de {money(r.total)} a{' '}
              <strong>{money(price)}</strong>.{' '}
              {refund > 0 ? (
                <>
                  Se le devuelven <strong>{money(refund)}</strong>.
                </>
              ) : (
                owedText(price - r.paid)
              )}
            </p>
          )}
          {refund > 0 && (
            <p className="small muted">
              Lo que pagó por Mercado Pago vuelve solo. Lo que pagó en efectivo queda en Pagos para que se lo
              devuelvas.
            </p>
          )}
          <Seg
            label="¿Por qué lo cambiás?"
            name="move-why"
            value={why}
            onChange={setWhy}
            options={[
              ['box', 'Hubo un problema'],
              ['pedido', `Lo pidió ${who}`],
            ]}
          />
          {pricier && (
            <p className="small muted">
              {why === 'box'
                ? `Sigue en ${money(r.total)}: no se le cobra de más.`
                : `Pasa a ${money(price)}.`}{' '}
              {owedText((why === 'box' ? r.total : price) - r.paid)}
            </p>
          )}
          <p className="small muted">
            {why === 'box'
              ? `Le llega un mail a ${who} para que confirme el cambio, elija otro día o cancele con devolución completa.`
              : `Le llega un mail a ${who} con el detalle.`}
          </p>
        </div>
      )}
      <FormError>{move.error?.message}</FormError>
    </Modal>
  );
}
