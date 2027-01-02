import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { WhatsAppLink } from '../../../shared/contact/WhatsAppLink.jsx';
import { Modal } from '../../../shared/ui/Modal.jsx';
import { Seg } from '../../../shared/ui/Seg.jsx';
import { ErrorState, FormError, Spinner } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { useRefreshAll } from '../../../shared/hooks/useRefreshAll.js';
import { addDays, firstName, fmtDate, money, range, today } from '../../../shared/utils/format.js';
import { agendaApi } from '../../agenda/api/agenda.api.js';
import { adminReservationsApi } from '../api/reservations.api.js';
import { MY_RESERVATIONS_KEY } from '../hooks/useMyReservations.js';
import { noticeOf, reservationText } from '../utils/reservations.js';

const WEEK = 7; // de a cuántos días se va para atrás
const PAGE = 21; // días que se traen al abrir y cada vez que se piden más

const owedText = (owed) => (owed > 0 ? `Le quedan ${money(owed)} por pagar.` : 'No le queda nada por pagar.');

/** Cuántas veces más puede cambiar de día ese turno la profesional. */
function movesText(left, used) {
  if (left > 1) return `A este turno le quedan ${left} cambios de día.`;
  return used
    ? 'Es el último cambio de día de este turno.'
    : 'Este turno se puede cambiar de día una sola vez.';
}

/**
 * Cambiar un turno de día: muestra los horarios libres de la misma duración en su mismo box (la administradora
 * ve todos) y lo mueve. Abre en la fecha del turno, por lejos que esté, y se pueden pedir más días. Lo pagado
 * sigue valiendo. Si ella lo pasa a un box más barato, el turno baja a ese precio y se devuelve lo pagado de
 * más. A uno más caro queda en el precio que tenía, salvo que el cambio lo haya pedido la profesional. Las
 * reglas (cuántas veces, hasta cuántos días antes, el box) las aplica la API. movesLeft: los cambios que le quedan.
 * Si ella lo pasa de box por un imprevisto, a la profesional se le pregunta si le sirve (needsAnswer). Si no le
 * sirve, acá elige otro día en el box nuevo o en el que había elegido, que vuelve al precio que tenía. También si la
 * vuelve ahí la administradora antes de que responda. Mientras se cambia no se cierra: se iba sin saber si había salido.
 */
export function RescheduleDialog({ reservation: r, onClose, isAdmin = false, movesLeft }) {
  const toast = useToast();
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  const [pick, setPick] = useState(null);
  // Por qué cambia de box: 'box' (hubo un problema: no se le cobra de más y se le pregunta si le sirve) o
  // 'pedido' (lo pidió la profesional). De eso depende qué se le cobra y qué le llega: no se contesta solo.
  const [why, setWhy] = useState(null);
  const bottom = useRef(null);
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
          : `Listo: el turno cambió${moved?.date === r.date ? '' : ' de día'}. ${isAdmin ? 'Le' : 'Te'} mandamos el detalle por mail.`,
      );
      onClose();
    },
    onError: (err) => {
      if (err.status >= 400 && err.status < 500) {
        // Algo cambió mientras elegía (lo tomó otra persona, el precio): se trae lo de ahora y elige de nuevo.
        setPick(null);
        setWhy(null);
        refresh();
      } else {
        // Sin conexión queda lo elegido, para probar de nuevo. Pero pudo haberse cambiado igual: se mira cómo está.
        qc.invalidateQueries({ queryKey: MY_RESERVATIONS_KEY });
      }
    },
  });
  const choose = (o) => {
    setPick(o);
    if (o.box.id !== pick?.box.id) setWhy(null);
    move.reset();
  };

  const who = firstName(r.tenant?.name) || 'la profesional';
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
  // La administradora la vuelve al que había elegido ella antes de que responda: recupera el precio que tenía. Si es
  // tal cual lo había reservado, tampoco hay nada que preguntarle.
  const hers = isAdmin && r.needsAnswer ? r.boxChange.from : null;
  const comingBack = otherBox && pick.box.id === hers?.box;
  const asItWas = comingBack && pick.date === hers.date && pick.start === hers.start;
  const asks = otherBox && price !== undefined && !asItWas;
  const cheaper = price < r.total;
  const pricier = price > r.total;
  const newTotal = cheaper || (pricier && (comingBack || why === 'pedido')) ? price : undefined;
  const refund = cheaper ? Math.max(0, r.paid - price) : 0;
  const backToOwn = own && pick && pick.box.id === own.box && own.box !== fromBox && own.total !== r.total;
  const ready = pick && (!otherBox || (price !== undefined && !prices.isFetching)) && (!asks || why);
  // Lo adelanta sin que se le pregunte por qué: la profesional conserva la anticipación que tenía.
  const had = noticeOf(r);
  const sooner =
    isAdmin &&
    pick &&
    !otherBox &&
    (pick.date < had.date || (pick.date === had.date && pick.start < had.start));
  const key = (o) => `${o.date}-${o.box.id}-${o.start}`;

  // En el celular la lista ocupa media pantalla: la pregunta (y lo que pasa según lo que conteste) y el error quedaban
  // abajo, sin que se vieran.
  useEffect(() => {
    if (asks || move.error) bottom.current?.scrollIntoView?.({ block: 'end' });
  }, [asks, why, pick, move.error]);

  return (
    <Modal
      open
      title="Cambiar de día"
      onClose={onClose}
      busy={move.isPending}
      autoFocus={false}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={move.isPending}>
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
                ...(asks && { requested: why === 'pedido' }),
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
          Elegí el día que te sirva: no te gasta los cambios de día que tenés.
          {r.paid > 0 && ' Lo que pagaste sigue valiendo.'}
        </p>
      )}
      {!isAdmin && !own && movesLeft > 0 && (
        <p className="small">
          <strong>{movesText(movesLeft, r.rescheduleCount > 0)}</strong>
        </p>
      )}
      {!isAdmin && !own && (
        <p className="small muted">
          {r.paid > 0 &&
            'Lo que pagaste sigue valiendo. Si después cancelás, la devolución se cuenta desde la fecha más temprana que tuvo el turno. '}
          El cambio es dentro del mismo consultorio; si necesitás otro, pedíselo a la administración.{' '}
          <WhatsAppLink
            className="inline-link"
            about={`Quiero pasar este turno a otro consultorio: ${reservationText(r)}.`}
          >
            Escribirle por WhatsApp
          </WhatsAppLink>
        </p>
      )}
      {agenda.isPending && <Spinner label="Buscando horarios libres…" />}
      {agenda.error && <ErrorState error={agenda.error} onRetry={agenda.refetch} />}
      {agenda.data && !options.length && (
        <p className="empty">
          No hay horarios libres de la misma duración{isAdmin ? '' : ' en tu consultorio'} en estos días.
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
                    disabled={move.isPending}
                    onChange={() => choose(o)}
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
      {/* Lo que sigue todavía no se puede reservar: si no se dice, parece que no hay más lugar. */}
      {!isAdmin && agenda.data && !agenda.hasNextPage && (
        <p className="small muted move-later">
          Más adelante todavía no se puede: cada lunes se habilita una semana más.
        </p>
      )}
      <div ref={bottom} className="move-bottom">
        {otherBox && prices.isPending && <Spinner label="Buscando el precio…" />}
        {otherBox && prices.error && <ErrorState error={prices.error} onRetry={prices.refetch} />}
        {backToOwn && (
          <p className="small move-price">
            En {pick.box.name} el turno vuelve a salir <strong>{money(own.total)}</strong>. Si ya te
            devolvimos la diferencia, te queda como saldo para pagar.
          </p>
        )}
        {sooner && (
          <p className="small muted move-price">
            Queda más cerca: si {who} lo cancela o lo cambia de día, la anticipación se le cuenta como antes
            de este cambio.
          </p>
        )}
        {otherBox && price !== undefined && (
          <div className="move-price">
            {pricier && !comingBack && (
              <p className="small">
                En {pick.box.name} este turno sale <strong>{money(price)}</strong> y hoy está en{' '}
                <strong>{money(r.total)}</strong>.
              </p>
            )}
            {pricier && comingBack && (
              <p className="small">
                En {pick.box.name} el turno vuelve a salir <strong>{money(price)}</strong>. Si ya se le
                devolvió la diferencia, le queda como saldo para pagar; si se la ibas a devolver en mano, ya
                no hace falta.
              </p>
            )}
            {cheaper && (
              <p className="small">
                {pick.box.name} sale menos: el turno pasa de {money(r.total)} a{' '}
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
                Lo que pagó por Mercado Pago vuelve solo. Lo que pagó en efectivo queda en Pagos para que se
                lo devuelvas.
              </p>
            )}
            {asks && (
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
            )}
            {pricier && !comingBack && why && (
              <p className="small muted">
                {why === 'box'
                  ? `Sigue en ${money(r.total)}: no se le cobra de más.`
                  : `Pasa a ${money(price)}.`}{' '}
                {owedText((why === 'box' ? r.total : price) - r.paid)}
              </p>
            )}
            {asItWas && (
              <p className="small muted">
                Queda como lo había reservado: no tiene que confirmar nada. Le llega un mail a {who} con el
                detalle.
              </p>
            )}
            {asks && why && (
              <p className="small muted">
                {why === 'box'
                  ? `Le llega un mail a ${who} para que confirme el cambio, elija otro día o cancele con devolución completa. ${r.box?.name ?? 'El otro consultorio'} queda libre a esa hora: si no se puede usar, bloquealo con «Lo uso yo».`
                  : `Le llega un mail a ${who} con el detalle.`}
              </p>
            )}
          </div>
        )}
        <FormError>{move.error?.message}</FormError>
      </div>
    </Modal>
  );
}
