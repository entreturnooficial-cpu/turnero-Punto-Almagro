import { useCallback, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { addDays, addMonths, startOfWeek, today } from '../../../shared/utils/format.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const VIEWS = [
  ['dia', 'Día'],
  ['semana', 'Semana'],
  ['mes', 'Mes'],
];
const isView = (value) => VIEWS.some(([key]) => key === value);

function savedView(storageKey, first) {
  if (!storageKey) return first;
  try {
    const value = localStorage.getItem(storageKey);
    return isView(value) ? value : first;
  } catch {
    return first;
  }
}

/**
 * Qué se está mirando en la agenda: el día y la vista (por día, semana o mes). Viven en la URL (?dia=AAAA-MM-DD y
 * ?vista=) para que al recargar o volver atrás quede igual; un link a un día abre ese día. first: la vista con la que se
 * abre. Con storageKey, la última que se eligió se guarda en este navegador y es la que se abre la próxima vez.
 * dir indica hacia dónde se movió (para la animación).
 */
export function useAgendaNav(first, storageKey) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const [dir, setDir] = useState(0);
  const [saved, setSaved] = useState(() => savedView(storageKey, first));
  const askedDay = params.get('dia');
  const explicit = ISO.test(askedDay ?? '');
  const day = explicit ? askedDay : today();
  const askedView = params.get('vista');
  const view = isView(askedView) ? askedView : explicit ? 'dia' : saved;
  const weekStart = startOfWeek(day);

  /**
   * home: la vista que se abre cuando la URL no dice nada. Solo se anota lo que haga falta para no caer en esa.
   * auto: el día lo eligió la página, no la persona. push: con «atrás» se vuelve a lo que se estaba mirando.
   */
  const go = useCallback(
    (nextDay, nextView, home, auto = false, push = false) => {
      setDir(nextDay > day ? 1 : nextDay < day ? -1 : 0);
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.delete('turno'); // era de ese día (hooks/useTurnFromLink.js)
          const isToday = nextDay === today();
          if (isToday) next.delete('dia');
          else next.set('dia', nextDay);
          if (nextView === 'dia' && (!isToday || home === 'dia')) next.delete('vista');
          else next.set('vista', nextView);
          return next;
        },
        { replace: !push, state: auto ? { auto } : null },
      );
    },
    [day, setParams],
  );

  const goTo = useCallback((date, auto) => go(date, view, saved, auto), [go, view, saved]);
  /** Desde la semana o el mes: abrir ese día. No cambia la vista guardada. */
  const openDay = useCallback((date) => go(date, 'dia', saved, false, true), [go, saved]);

  const setView = (next) => {
    if (!storageKey) return go(day, next, first);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      /* sin almacenamiento: vale mientras la página siga abierta */
    }
    setSaved(next);
    go(day, next, next);
  };

  const shiftDay = useCallback((n) => goTo(addDays(day, n)), [day, goTo]);

  /** Semana anterior o siguiente (n 0 = hoy). Si la semana incluye hoy, va a hoy. */
  const shiftWeek = useCallback(
    (n) => {
      if (n === 0) return goTo(today());
      const start = addDays(weekStart, n * 7);
      const t = today();
      goTo(start <= t && addDays(start, 6) >= t ? t : start);
    },
    [weekStart, goTo],
  );

  /** Mes anterior o siguiente (n 0 = hoy): va al día 1, o a hoy si es el mes en curso. */
  const shiftMonth = useCallback(
    (n) => {
      const t = today();
      const first = addMonths(day, n);
      goTo(n === 0 || first === addMonths(t, 0) ? t : first);
    },
    [day, goTo],
  );

  // explicit: el día vino en la URL (si no, la página puede elegir uno mejor que hoy).
  // asked: el día o la vista. chosen: el día lo eligió la persona.
  const asked = explicit || isView(askedView);
  const auto = explicit && Boolean(state?.auto);
  const chosen = explicit && !auto;
  // Lo que hay que agregarle al link a otro box para que se abra igual: el mismo día y la misma vista.
  const same = [chosen && `dia=${day}`, isView(askedView) && `vista=${askedView}`].filter(Boolean).join('&');
  return {
    day,
    weekStart,
    view,
    dir,
    explicit,
    auto,
    asked,
    same: same && `?${same}`,
    goTo,
    openDay,
    setView,
    shiftDay,
    shiftWeek,
    shiftMonth,
  };
}
