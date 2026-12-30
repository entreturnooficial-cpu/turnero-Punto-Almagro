import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { addDays, addMonths, startOfWeek, today } from '../../../shared/utils/format.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const VIEWS = [
  ['dia', 'Día'],
  ['semana', 'Semana'],
  ['mes', 'Mes'],
];
const isView = (value) => VIEWS.some(([key]) => key === value);

function savedView(storageKey) {
  try {
    const value = localStorage.getItem(storageKey);
    return isView(value) ? value : 'dia';
  } catch {
    return 'dia';
  }
}

/**
 * Qué se está mirando en la agenda: el día y la vista (por día, semana o mes). Viven en la URL (?dia=AAAA-MM-DD y
 * ?vista=) para que al recargar o volver atrás quede igual. La última vista elegida se guarda en este navegador
 * (storageKey) y es la que se abre la próxima vez; un link a un día abre ese día.
 * dir indica hacia dónde se movió (para la animación).
 */
export function useAgendaNav(storageKey) {
  const [params, setParams] = useSearchParams();
  const [dir, setDir] = useState(0);
  const [saved, setSaved] = useState(() => savedView(storageKey));
  const asked = params.get('dia');
  const explicit = ISO.test(asked ?? '');
  const day = explicit ? asked : today();
  const askedView = params.get('vista');
  const view = isView(askedView) ? askedView : explicit ? 'dia' : saved;
  const weekStart = startOfWeek(day);

  /** home: la vista que se abre cuando la URL no dice nada. Solo se anota lo que haga falta para no caer en esa. */
  const go = useCallback(
    (nextDay, nextView, home) => {
      setDir(nextDay > day ? 1 : nextDay < day ? -1 : 0);
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          const isToday = nextDay === today();
          if (isToday) next.delete('dia');
          else next.set('dia', nextDay);
          if (nextView === 'dia' && (!isToday || home === 'dia')) next.delete('vista');
          else next.set('vista', nextView);
          return next;
        },
        { replace: true },
      );
    },
    [day, setParams],
  );

  const goTo = useCallback((date) => go(date, view, saved), [go, view, saved]);
  /** Desde la semana o el mes: abrir ese día. No cambia la vista guardada. */
  const openDay = useCallback((date) => go(date, 'dia', saved), [go, saved]);

  const setView = (next) => {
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
  return { day, weekStart, view, dir, explicit, goTo, openDay, setView, shiftDay, shiftWeek, shiftMonth };
}
