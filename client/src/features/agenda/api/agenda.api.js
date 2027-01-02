import { api } from '../../../shared/api/client.js';
import { daysBetween } from '../../../shared/utils/format.js';

/** La API entrega como mucho 42 días por pedido. */
const MAX_SPAN = 41;

export const agendaApi = {
  /** Agenda de un rango de días: { today, boxes, days: [{ date, open, boxes: { [boxId]: items } }] }. */
  range: (from, to) => api.get('/agenda', { query: { from, to } }),

  /**
   * Agenda de fechas sueltas (por ejemplo, el mismo día de varias semanas). Junta las fechas en
   * rangos que la API acepta y devuelve { [fecha]: día }.
   */
  async days(dates) {
    const sorted = [...dates].sort();
    const chunks = [];
    for (const d of sorted) {
      const last = chunks.at(-1);
      if (last && daysBetween(last[0], d) <= MAX_SPAN) last.push(d);
      else chunks.push([d]);
    }
    const results = await Promise.all(chunks.map((c) => agendaApi.range(c[0], c.at(-1))));
    const byDate = {};
    for (const r of results) for (const day of r.days) byDate[day.date] = day;
    return byDate;
  },

  /** Anotarse o salir de un horario o, con scope 'dia' o 'semana', de todos: { waiting, count }. */
  toggleWait: (slot) => api.post('/waitlist/toggle', slot),
};
