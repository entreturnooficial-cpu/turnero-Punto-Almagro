import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Icon } from '../../../shared/ui/Icon.jsx';
import { ErrorState } from '../../../shared/ui/feedback.jsx';
import { useToast } from '../../../shared/ui/useToast.js';
import { isPast, range, today } from '../../../shared/utils/format.js';
import { useSession } from '../../auth/index.js';
import { useSettings } from '../../settings/index.js';
import { BoxInfoDialog, boxStyle } from '../../boxes/index.js';
import { ReservationDetailDialog } from '../../reservations/index.js';
import { useStats } from '../../stats/index.js';
import { agendaApi } from '../api/agenda.api.js';
import { useDayNav } from '../hooks/useDayNav.js';
import { useWeekAgenda } from '../hooks/useAgenda.js';
import { useAddBlock, useAddWindow, useRemoveBlock, useRemoveWindow } from '../hooks/useAdminAgenda.js';
import { DayCalendar, Legend } from '../components/DayCalendar.jsx';
import { AdminSlot } from '../components/admin/AdminSlot.jsx';
import { WeekView } from '../components/admin/WeekView.jsx';
import { RangeDialog } from '../components/admin/RangeDialog.jsx';
import { AdminBookDialog } from '../components/admin/AdminBookDialog.jsx';
import { BlockDetailDialog, FreeSlotDialog, GapsDialog } from '../components/admin/SlotDialogs.jsx';
import { useTitle } from '../../../shared/hooks/useTitle.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Agenda de la administradora: ve todo, bloquea, publica ratos libres y reserva para profesionales. */
export function AdminAgendaPage() {
  useTitle('Agenda');
  const { user } = useSession();
  const nav = useDayNav();
  const [params, setParams] = useSearchParams();
  const week = params.get('vista') === 'semana';
  const settings = useSettings();
  const agenda = useWeekAgenda(nav.weekStart);
  const stats = useStats();
  const toast = useToast();
  const addBlock = useAddBlock();
  const removeBlock = useRemoveBlock();
  const addWindow = useAddWindow();
  const removeWindow = useRemoveWindow();
  const [dialog, setDialog] = useState(null);
  const [boxInfo, setBoxInfo] = useState(null);
  const close = () => setDialog(null);
  const s = settings.data;
  const boxes = agenda.data?.boxes ?? [];

  const setWeek = (on) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (on) next.set('vista', 'semana');
        else next.delete('vista');
        return next;
      },
      { replace: true },
    );

  /** Desde la vista semanal: ir a ese día en la vista por día (un solo cambio de URL). */
  const openDay = (date) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete('vista');
        if (date === today()) next.delete('dia');
        else next.set('dia', date);
        return next;
      },
      { replace: true },
    );

  const fail = (err) => toast(err.message, { kind: 'error' });

  /** Publica un rato libre; con deshacer. onPublished avisa al diálogo de huecos. */
  const publish = (values, onPublished) =>
    addWindow.mutate(values, {
      onSuccess: (win) => {
        onPublished?.();
        toast(`Publicado: ${range(values.start, values.end)}. Ya se puede reservar.`, {
          undo: () =>
            removeWindow.mutate(win.id, { onSuccess: () => toast('Publicación quitada.'), onError: fail }),
        });
      },
      onError: fail,
    });

  const onAction = (action, item, box, date) => {
    const slot = { box, date, start: item.start, end: item.end };
    if (action === 'reservation') setDialog({ type: 'reservation', id: item.reservation.id });
    if (action === 'block')
      setDialog({
        type: 'block',
        slot: { ...slot, note: item.note, blockId: item.blockId, recurring: item.recurring },
      });
    if (action === 'free') setDialog({ type: 'free', slot: { ...slot, windowId: item.windowId } });
    if (action === 'gap') publish({ boxId: box.id, date, start: item.start, end: item.end });
  };

  const openRange = (kind, slot) =>
    setDialog({
      type: 'range',
      kind,
      initial: slot
        ? { boxId: slot.box.id, date: slot.date, start: slot.start, end: slot.end }
        : {
            boxId: boxes[0]?.id,
            date: nav.day,
            start: kind === 'block' ? 480 : 840,
            end: kind === 'block' ? 720 : 960,
          },
    });

  async function onBlocked({ block, blocks }, values) {
    nav.goTo(values.date);
    const all = blocks?.length ? blocks : [block];
    toast(values.weekly ? 'Horario bloqueado todas las semanas.' : 'Horario bloqueado.', {
      undo: async () => {
        try {
          for (const b of all) await removeBlock.mutateAsync({ id: b.id, undo: true });
          toast('Listo, se deshizo el bloqueo.');
        } catch (err) {
          fail(err);
        }
      },
    });
    // Ofrecer publicar los ratos que quedaron libres ese día.
    try {
      const day = await agendaApi.range(values.date, values.date);
      const gaps = (day.days[0]?.boxes[values.boxId] ?? []).filter(
        (it) => it.kind === 'hueco' && !isPast(values.date, it.start),
      );
      const box = day.boxes.find((b) => b.id === values.boxId);
      if (gaps.length && box) setDialog({ type: 'gaps', box, date: values.date, gaps, published: [] });
      else close();
    } catch {
      close();
    }
  }

  const onPublishedWindow = (win, values) => {
    close();
    nav.goTo(values.date);
    toast(`Horario publicado: ${range(values.start, values.end)}.`, {
      undo: () =>
        removeWindow.mutate(win.id, { onSuccess: () => toast('Publicación quitada.'), onError: fail }),
    });
  };

  const release = ({ blockId, box, date, start, end, note, recurring }, scope = 'all') =>
    removeBlock.mutate(
      { id: blockId, ...(recurring && { scope, date }) },
      {
        onSuccess: () => {
          close();
          if (recurring) {
            toast(
              scope === 'day'
                ? 'Liberaste ese día: el resto de las semanas sigue bloqueado.'
                : 'Quitaste el bloqueo de todas las semanas.',
            );
            return;
          }
          toast('Horario liberado: ya se puede reservar.', {
            undo: () =>
              addBlock.mutate({ boxId: box.id, date, start, end, ...(note && { note }) }, { onError: fail }),
          });
        },
      },
    );

  const pendingUsers = stats.data?.pendingUsers.length ?? 0;
  const boxChanges = stats.data?.boxChanges?.length ?? 0;

  return (
    <>
      <section className="page-head">
        <div>
          <p className="eyebrow">Hola, {user.name.split(' ')[0]}</p>
          <h1>Agenda de boxes</h1>
          <p className="muted">
            Tocá cualquier bloque para ver o cambiar. Los profesionales solo ven &quot;Ocupado&quot;.
          </p>
        </div>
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
      </section>

      <div className="agenda-bar">
        <div className="alerts">
          {pendingUsers > 0 && (
            <Link className="alert-chip" to="/admin/profesionales">
              <Icon name="users" size={18} />
              {plural(pendingUsers, 'solicitud nueva', 'solicitudes nuevas')}
              <Icon name="right" size={16} />
            </Link>
          )}
          {boxChanges > 0 && (
            <Link className="alert-chip" to="/admin/resumen">
              <Icon name="calendar" size={18} />
              {plural(boxChanges, 'cambio de box sin confirmar', 'cambios de box sin confirmar')}
              <Icon name="right" size={16} />
            </Link>
          )}
        </div>
        <div className="seg" role="group" aria-label="Vista">
          <button
            type="button"
            className={week ? '' : 'on'}
            aria-pressed={!week}
            onClick={() => setWeek(false)}
          >
            Día
          </button>
          <button
            type="button"
            className={week ? 'on' : ''}
            aria-pressed={week}
            onClick={() => setWeek(true)}
          >
            Semana
          </button>
        </div>
      </div>

      {(agenda.error && !agenda.data) || (settings.error && !s) ? (
        <ErrorState
          error={agenda.error ?? settings.error}
          onRetry={() => {
            agenda.refetch();
            settings.refetch();
          }}
        />
      ) : week ? (
        <WeekView agenda={agenda.data} nav={nav} onAction={onAction} onOpenDay={openDay} />
      ) : (
        <DayCalendar
          agenda={agenda.data}
          settings={s}
          nav={nav}
          isFetching={agenda.isFetching}
          onBoxInfo={setBoxInfo}
          renderItem={(item, box, date, pos) => (
            <AdminSlot item={item} box={box} date={date} pos={pos} onAction={onAction} />
          )}
        />
      )}

      <Legend
        items={[
          ['free', 'Libre'],
          ['res', 'Reservado'],
          ['pending', 'Pago por verificar'],
          ['block', 'Uso propio'],
          ['gap', 'Sin publicar'],
        ]}
      />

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
          slot={dialog.slot}
          settings={s}
          onClose={close}
          onDone={(tenant) => {
            close();
            toast(`Reserva cargada para ${tenant?.name ?? 'el profesional'}. Se le avisó por mail.`);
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
          onClose={close}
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
}
