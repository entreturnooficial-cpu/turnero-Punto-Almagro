import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { addDays, addMonths, startOfWeek, today } from '../../../shared/utils/format.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Día que se está mirando en la agenda. Vive en la URL (?dia=AAAA-MM-DD) para que al recargar
 * o volver atrás se quede en el mismo día. dir indica hacia dónde se movió (para la animación).
 * keepView (de useAgendaView) anota además cómo se la está mirando: moverse no cambia de vista.
 */
export function useDayNav(keepView) {
  const [params, setParams] = useSearchParams();
  const [dir, setDir] = useState(0);
  const raw = params.get('dia');
  const day = raw && ISO.test(raw) ? raw : today();
  const weekStart = startOfWeek(day);

  const goTo = useCallback(
    (date) => {
      setDir(date > day ? 1 : date < day ? -1 : 0);
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          if (date === today()) next.delete('dia');
          else next.set('dia', date);
          keepView?.(next);
          return next;
        },
        { replace: true },
      );
    },
    [day, keepView, setParams],
  );

  const shiftDay = useCallback((n) => goTo(addDays(day, n)), [day, goTo]);

  /** Semana anterior o siguiente (dir 0 = hoy). Si la semana incluye hoy, va a hoy. */
  const shiftWeek = useCallback(
    (n) => {
      if (n === 0) return goTo(today());
      const start = addDays(weekStart, n * 7);
      const t = today();
      goTo(start <= t && addDays(start, 6) >= t ? t : start);
    },
    [weekStart, goTo],
  );

  /** Mes anterior o siguiente (dir 0 = hoy): va al 1, o a hoy si es el mes en que estamos. */
  const shiftMonth = useCallback(
    (n) => {
      const t = today();
      const first = addMonths(day, n);
      goTo(n === 0 || first === addMonths(t, 0) ? t : first);
    },
    [day, goTo],
  );

  // explicit: el día vino en la URL (si no, la página puede elegir uno mejor que hoy).
  return {
    day,
    weekStart,
    dir,
    goTo,
    shiftDay,
    shiftWeek,
    shiftMonth,
    explicit: Boolean(raw && ISO.test(raw)),
  };
}
