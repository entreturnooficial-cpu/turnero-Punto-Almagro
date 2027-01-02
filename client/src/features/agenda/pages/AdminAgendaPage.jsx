import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { addMonths, isPast, monthName, needsYear, range, today } from '../../../shared/utils/format.js';
import { useSettings } from '../../settings/index.js';
import { BoxInfoDialog, boxStyle } from '../../boxes/index.js';
import { ReservationDetailDialog } from '../../reservations/index.js';
import { agendaApi } from '../api/agenda.api.js';
import { useAgendaNav } from '../hooks/useAgendaNav.js';
import { useUpcoming, useViewAgenda } from '../hooks/useAgenda.js';
import { useTurnFromLink } from '../hooks/useTurnFromLink.js';
import { ALL, useBoxHere } from '../hooks/useBoxHere.js';
import {
  useAddBlock,
  useAddWindow,
  useBlockDayAgain,
  useRemoveBlock,
  useRemoveWindow,
} from '../hooks/useAdminAgenda.js';
import { BoxGone, BoxShow, BoxSwitch } from '../components/BoxShow.jsx';
import { DayCalendar, Legend } from '../components/DayCalendar.jsx';
import { MonthLegend, MonthView } from '../components/MonthView.jsx';
import { ViewSwitch } from '../components/ViewSwitch.jsx';
import { WeekView } from '../components/WeekView.jsx';
import { AdminAlerts } from '../components/admin/AdminAlerts.jsx';
import { AdminSlot, WeekChip } from '../components/admin/AdminSlot.jsx';
import { RangeDialog } from '../components/admin/RangeDialog.jsx';
import { AdminBookDialog } from '../components/admin/AdminBookDialog.jsx';
import { BlockDetailDialog, FreeSlotDialog, GapsDialog } from '../components/admin/SlotDialogs.jsx';
import { adminEvent } from '../utils/month-events.js';
import { outlook, whenText } from '../utils/one-box.js';
import { useTitle } from '../../../shared/hooks/useTitle.js';

const BASE = '/admin/agenda';
const HELP = 'Tocá cualquier bloque para ver o cambiar. Los profesionales solo ven «Ocupado».';
const TWICE = 500; // dos toques en el mismo lugar más seguidos que esto, en milisegundos, son uno solo
const SOON = 3000; // si la agenda tardó más que esto, ya está en otra cosa: no se la lleva a otro consultorio

/** El aviso después de reservar para alguien o de cargar un turno que ya pasó: toast(...bookedNotice(…)). */
function bookedNotice({ late, slot }, tenant, { mailed, invoiced }) {
  const failed = mailed === false;
  const done = `${late ? 'Turno cargado' : 'Reserva cargada'} para ${tenant?.name ?? 'el profesional'}`;
  const text = [done + (failed ? ', pero el mail no salió: avisale vos.' : '. Se le avisó por mail.')];
  if (invoiced)
    text.push('Ya le habías facturado esos días: este turno va en otra factura, desde Facturación.');
  // Facturación abre en el mes pasado: uno de antes no lo iba a ver.
  else if (late && slot.date < addMonths(today(), -1))
    text.push(
      `Para facturarlo, elegí ${monthName(Number(slot.date.slice(5, 7)) - 1)}${needsYear(slot.date) ? ` de ${slot.date.slice(0, 4)}` : ''} en Facturación.`,
    );
  return [text.join(' '), { kind: failed ? 'error' : 'ok', long: failed || text.length > 1 }];
}

/**
 * Agenda de la administradora, de un box o de todos juntos: ve quién reservó, bloquea, publica ratos libres y reserva
 * para profesionales.
 */
export function AdminAgendaPage() {
  const navigate = useNavigate();
  // Un box se abre siempre por semana; todos juntos, como los miró la última vez.
  const together = useParams().boxId === ALL;
  const nav = useAgendaNav(together ? 'dia' : 'semana', together ? 'onzari-vista-agenda' : null);
  const settings = useSettings();
  const agenda = useViewAgenda(nav);
  const toast = useToast();
  const qc = useQueryClient();
  const addBlock = useAddBlock();
  const removeBlock = useRemoveBlock();
  const blockDayAgain = useBlockDayAgain();
  const addWindow = useAddWindow();
  const removeWindow = useRemoveWindow();
  const [dialog, showDialog] = useState(null);
  const current = useRef(null); // la ventana de ahora, para lo que llega tarde: true si ya se fue de esta pantalla
  const setDialog = (next) => {
    current.current = typeof next === 'function' ? next(current.current) : next;
    showDialog(current.current);
  };
  useEffect(() => {
    current.current = null;
    return () => {
      current.current = true;
    };
  }, []);
  const [boxInfo, setBoxInfo] = useState(null);
  const lastGap = useRef(null); // el último rato que tocó para publicar, y cuándo
  const close = () => setDialog(null);
  useTurnFromLink((id) => setDialog({ type: 'reservation', id })); // el link de un aviso o de un mail abre esa reserva
  const s = settings.data;
  const {
    all,
    box: here,
    boxes = [],
    agenda: shown,
    missing,
    failed,
  } = useBoxHere(agenda, { together: true });
  const upcoming = useUpcoming({ enabled: !all });
  useTitle(here?.name ?? 'Agenda');

  const fail = (err) => toast(err.message, { kind: 'error' });
  /** «Reintentar» pide de nuevo todo lo que falló en la pantalla: un solo toque la recupera entera. */
  const retry = () => qc.refetchQueries({ type: 'active', predicate: (q) => q.state.status === 'error' });

  const namesOf = (ids) =>
    new Intl.ListFormat('es').format(boxes.filter((b) => ids.includes(b.id)).map((b) => b.name));

  /**
   * Va a donde quedó lo que se hizo: ese día y, si no es del box que está mirando, a ese box (o a todos juntos). Cambiar
   * de box abre la página de nuevo: por eso es lo último, y los «Deshacer» no dependen de que siga abierta.
   */
  const isHere = (ids) => all || ids.includes(here.id);
  const show = (date, ids) =>
    isHere(ids)
      ? nav.goTo(date)
      : navigate(`${BASE}/${ids.length === 1 ? ids[0] : ALL}?dia=${date}&vista=${nav.view}`);

  const unpublish = async (win) => {
    try {
      await removeWindow.mutateAsync(win.id);
      lastGap.current = null; // se puede volver a publicar
      toast('Publicación quitada.');
    } catch (err) {
      fail(err);
    }
  };

  /** Publica un rato libre; con deshacer. onPublished avisa al diálogo de huecos. */
  const publish = (values, onPublished) =>
    addWindow.mutate(values, {
      onSuccess: (win) => {
        onPublished?.();
        toast(`Publicado: ${range(values.start, values.end)}. Ya se puede reservar.`, {
          undo: () => unpublish(win),
        });
      },
      onError: (err) => {
        lastGap.current = null; // se puede probar de nuevo enseguida
        fail(err);
      },
    });

  const onAction = (action, item, box, date) => {
    // Dos toques en «Publicar» son uno: el segundo chocaría con el primero, o caería en el turno recién publicado.
    const place = `${box.id} ${date} ${item.start}`;
    const last = lastGap.current;
    // También mientras se trae la agenda: con poca señal el hueco sigue a la vista un rato, ya publicado.
    const waiting =
      addWindow.isPending ||
      (action === 'gap' && agenda.isFetching) ||
      performance.now() - (last?.at ?? 0) < TWICE;
    if (last?.place === place && waiting) return;
    const slot = { box, date, start: item.start, end: item.end };
    // Cada ventana empieza sin el error que haya dejado la anterior.
    removeBlock.reset();
    removeWindow.reset();
    if (action === 'reservation') setDialog({ type: 'reservation', id: item.reservation.id });
    if (action === 'block')
      setDialog({
        type: 'block',
        slot: { ...slot, note: item.note, blockId: item.blockId, recurring: item.recurring },
      });
    if (action === 'free') setDialog({ type: 'free', slot: { ...slot, windowId: item.windowId } });
    if (action === 'late') setDialog({ type: 'book', late: true, slot });
    if (action === 'gap') {
      lastGap.current = { place, at: performance.now() };
      publish({ boxId: box.id, date, start: item.start, end: item.end });
    }
  };

  const openRange = (kind, slot) =>
    setDialog({
      type: 'range',
      kind,
      initial: slot
        ? { boxId: slot.box.id, date: slot.date, start: slot.start, end: slot.end }
        : {
            boxId: (here ?? boxes[0])?.id,
            date: nav.day,
            start: kind === 'block' ? 480 : 840,
            end: kind === 'block' ? 720 : 960,
          },
    });

  async function onBlocked({ block, blocks }, values) {
    const ids = values.boxIds;
    const goShow = () => show(values.date, ids);
    if (isHere(ids)) goShow();
    const done = blocks?.length ? blocks : [block];
    toast(`Horario bloqueado en ${namesOf(ids)}${values.weekly ? ', todas las semanas' : ''}.`, {
      undo: async () => {
        try {
          for (const b of done) await removeBlock.mutateAsync({ id: b.id, undo: true });
          toast('Listo, se deshizo el bloqueo.');
        } catch (err) {
          fail(err);
        }
      },
    });
    close();
    const since = performance.now();
    // Ofrecer publicar los ratos que quedaron libres ese día. Con poca señal tarda: si mientras tanto abrió otra ventana o se
    // fue a otra pantalla, no se la pisa.
    let gaps = [];
    let box;
    try {
      const day = await agendaApi.range(values.date, values.date);
      box = day.boxes.find((b) => b.id === values.boxId);
      gaps = (day.days[0]?.boxes[values.boxId] ?? []).filter(
        (it) => it.kind === 'hueco' && !isPast(values.date, it.start),
      );
    } catch {
      // Sin saber qué quedó libre, no se ofrece nada.
    }
    if (current.current) return;
    if (gaps.length && box) {
      const onLeave = isHere(ids) ? undefined : goShow;
      setDialog({ type: 'gaps', box, date: values.date, gaps, published: [], onLeave });
    } else if (!isHere(ids) && performance.now() - since < SOON) goShow();
  }

  const onPublishedWindow = (win, values) => {
    close();
    toast(`Horario publicado en ${namesOf([values.boxId])}: ${range(values.start, values.end)}.`, {
      undo: () => unpublish(win),
    });
    show(values.date, [values.boxId]);
  };

  /** El «Deshacer» de algo que se liberó: lo vuelve a bloquear, y avisa si no se pudo aunque haya cambiado de pantalla. */
  const undoing = (blockAgain, done) => async () => {
    try {
      await blockAgain();
      if (done) toast(done);
    } catch (err) {
      fail(err);
    }
  };

  const release = ({ blockId, box, date, start, end, note, recurring }, scope = 'all') =>
    removeBlock.mutate(
      { id: blockId, ...(recurring && { scope, date }) },
      {
        // block: cómo estaba. free: si lo que se liberó se puede reservar (un día cerrado, por ejemplo, no).
        onSuccess: ({ block, free }) => {
          close();
          const again = { boxId: box.id, start, end, ...(note && { note }) };
          if (!recurring)
            return toast(free === false ? 'Horario liberado.' : 'Horario liberado: ya se puede reservar.', {
              undo: undoing(() => addBlock.mutateAsync({ ...again, date })),
            });
          if (scope === 'day')
            return toast('Liberaste ese día: el resto de las semanas sigue bloqueado.', {
              undo: undoing(
                () => blockDayAgain.mutateAsync({ id: blockId, date }),
                'Listo, ese día sigue bloqueado.',
              ),
            });
          const { fromDate, exceptions } = block;
          toast('Quitaste el bloqueo de todas las semanas.', {
            undo: undoing(
              () => addBlock.mutateAsync({ ...again, date: fromDate, weekly: true, exceptions }),
              'Listo, sigue bloqueado todas las semanas.',
            ),
          });
        },
      },
    );

  const soon = here && outlook(upcoming.data, here.id);
  if (missing) return <BoxGone to={BASE} />;

  const tools = (
    <div className="head-actions">
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => openRange('block')}
        disabled={!boxes.length}
      >
        <Icon name="lock" size={18} />
        Lo uso yo
      </button>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => openRange('window')}
        disabled={!boxes.length}
      >
        <Icon name="plus" size={18} />
        Publicar horario
      </button>
    </div>
  );

  const calendar = (
    <>
      <div className="agenda-bar">
        <AdminAlerts />
        <ViewSwitch nav={nav} />
      </div>

      {(agenda.error && !agenda.data) || (settings.error && !s) ? (
        <ErrorState error={agenda.error ?? settings.error} onRetry={retry} />
      ) : nav.view === 'mes' ? (
        <MonthView agenda={shown} nav={nav} isFetching={agenda.isFetching} eventOf={adminEvent} />
      ) : nav.view === 'semana' ? (
        <WeekView
          agenda={shown}
          nav={nav}
          solo={!all}
          isFetching={agenda.isFetching}
          renderChip={(item, box, date) => <WeekChip item={item} box={box} date={date} onAction={onAction} />}
        />
      ) : (
        <DayCalendar
          agenda={shown}
          settings={s}
          nav={nav}
          solo={!all}
          isFetching={agenda.isFetching}
          onBoxInfo={setBoxInfo}
          renderItem={(item, box, date, pos) => (
            <AdminSlot item={item} box={box} date={date} pos={pos} onAction={onAction} />
          )}
        />
      )}

      {nav.view === 'mes' ? (
        <MonthLegend boxes={shown?.boxes ?? []} own />
      ) : (
        <Legend
          items={[
            ['free', 'Libre'],
            ['res', 'Reservado'],
            ['pending', 'Pago por verificar'],
            ['block', 'Uso propio'],
            // En un día que ya pasó, lo punteado es lo que nadie usó.
            ['gap', nav.view === 'dia' && nav.day < today() ? 'Vacío' : 'Sin publicar'],
          ]}
        />
      )}

      {dialog?.type === 'reservation' && <ReservationDetailDialog id={dialog.id} onClose={close} />}
      {dialog?.type === 'block' && (
        <BlockDetailDialog
          slot={dialog.slot}
          onClose={close}
          onRelease={(scope) => release(dialog.slot, scope)}
          busy={removeBlock.isPending}
          error={removeBlock.error?.message}
        />
      )}
      {dialog?.type === 'free' && (
        <FreeSlotDialog
          slot={dialog.slot}
          onClose={close}
          onBook={() => setDialog({ type: 'book', slot: dialog.slot })}
          onBlock={() => openRange('block', dialog.slot)}
          onRemoveWindow={() =>
            removeWindow.mutate(dialog.slot.windowId, {
              onSuccess: () => {
                close();
                toast('Publicación quitada.');
              },
            })
          }
          busy={removeWindow.isPending}
          error={removeWindow.error?.message}
        />
      )}
      {dialog?.type === 'range' && (
        <RangeDialog
          kind={dialog.kind}
          initial={dialog.initial}
          boxes={boxes}
          onClose={close}
          onDone={dialog.kind === 'block' ? onBlocked : onPublishedWindow}
        />
      )}
      {dialog?.type === 'book' && s && (
        <AdminBookDialog
          // El consultorio como está ahora: si le cambió el precio con la ventana abierta, se ve el nuevo.
          slot={{ ...dialog.slot, box: boxes.find((b) => b.id === dialog.slot.box.id) ?? dialog.slot.box }}
          settings={s}
          late={dialog.late}
          onClose={close}
          onDone={(tenant, result) => {
            close();
            toast(...bookedNotice(dialog, tenant, result));
          }}
        />
      )}
      {dialog?.type === 'gaps' && s && (
        <GapsDialog
          box={dialog.box}
          date={dialog.date}
          gaps={dialog.gaps}
          settings={s}
          published={dialog.published}
          busy={addWindow.isPending}
          onClose={() => {
            close();
            // Si la cerró con «atrás», el navegador todavía lo está deshaciendo: cambiar de página ahora los cruzaría.
            if (dialog.onLeave) setTimeout(dialog.onLeave, 100);
          }}
          onPublish={(g) =>
            publish({ boxId: dialog.box.id, date: dialog.date, start: g.start, end: g.end }, () =>
              setDialog((d) => d && { ...d, published: [...d.published, `${g.start}-${g.end}`] }),
            )
          }
        />
      )}
      <BoxInfoDialog
        box={boxInfo}
        style={boxInfo ? boxStyle(boxes, boxInfo.id) : undefined}
        settings={s}
        onClose={() => setBoxInfo(null)}
      />
    </>
  );

  if (!all)
    return (
      <BoxShow
        box={here}
        boxes={boxes}
        base={BASE}
        facts={[
          {
            label: 'Próxima reserva',
            value: soon && (soon.booked ? whenText(soon.booked) : 'Ninguna en 14 días'),
          },
          ...(soon?.booked ? [{ label: 'Reservó', value: soon.booked.reservation.tenant?.name }] : []),
          { label: 'Libres en 7 días', value: soon && String(soon.free) },
        ]}
        title="Agenda"
        note={HELP}
        tools={tools}
        straight={nav.asked}
        same={nav.same}
        failed={failed && { ...failed, onRetry: retry }}
        slim
        all
      >
        {calendar}
      </BoxShow>
    );
  return (
    <>
      <section className="page-head">
        <div>
          <BoxSwitch boxes={boxes} base={BASE} all same={nav.same} />
          <h1>Agenda de consultorios</h1>
          <p className="muted">{HELP}</p>
        </div>
        {tools}
      </section>
      {calendar}
    </>
  );
}
