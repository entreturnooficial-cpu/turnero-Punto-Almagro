import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { today } from '../../../shared/utils/format.js';

export const VIEWS = [
  ['dia', 'Día'],
  ['semana', 'Semana'],
  ['mes', 'Mes'],
];
const isView = (v) => VIEWS.some(([key]) => key === v);

function stored(key) {
  try {
    const v = localStorage.getItem(key);
    return isView(v) ? v : 'dia';
  } catch {
    return 'dia';
  }
}

/** Anota la vista en la URL. Si es el día y es también la elegida (home), no hace falta. */
function write(params, view, home) {
  if (view === 'dia' && home === 'dia') params.delete('vista');
  else params.set('vista', view);
}

/**
 * Cómo se mira la agenda: por día, semana o mes. Va en la URL (?vista=) y la última que se eligió queda
 * guardada en este navegador (storageKey), para que la próxima vez se abra igual. Un link a un día (?dia=…)
 * sin vista abre ese día.
 */
export function useAgendaView(storageKey) {
  const [params, setParams] = useSearchParams();
  const [home, setHome] = useState(() => stored(storageKey)); // la que se elige con el selector
  const asked = params.get('vista');
  const view = isView(asked) ? asked : params.has('dia') ? 'dia' : home;

  const change = (edit) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        edit(next);
        return next;
      },
      { replace: true },
    );

  const setView = (v) => {
    try {
      localStorage.setItem(storageKey, v);
    } catch {
      /* sin almacenamiento: vale hasta que se cierre la página */
    }
    setHome(v);
    change((p) => write(p, v, v));
  };

  /** Desde la semana o el mes: abrir ese día (sin cambiar la vista que se eligió). */
  const openDay = (date) =>
    change((p) => {
      write(p, 'dia', home);
      if (date === today()) p.delete('dia');
      else p.set('dia', date);
    });

  /** Para useDayNav: al moverse de fecha, la vista queda como estaba. */
  const keepView = useCallback((p) => write(p, view, home), [view, home]);

  return { view, setView, openDay, keepView };
}
