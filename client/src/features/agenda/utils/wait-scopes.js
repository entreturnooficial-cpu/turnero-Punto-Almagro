import { DAYS, fmtDate, isPast, range, startOfWeek, weekday } from '../../../shared/utils/format.js';

/** "Del lunes 11 al sábado 16" o, si son de dos meses, "Del lunes 28 de diciembre al sábado 2 de enero". */
function spanText(from, to) {
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const day = (iso) => (sameMonth ? `${DAYS[weekday(iso)]} ${Number(iso.slice(8))}` : fmtDate(iso));
  return `Del ${day(from).toLowerCase()} al ${day(to).toLowerCase()}`;
}
const turns = (n) => `${n}\u00a0horarios`; // el número no queda solo al final del renglón

/**
 * «Avisame si se libera»: lo que se puede elegir al tocar un horario ocupado (slot), según los otros que haya por venir
 * ese día y esa semana en ese box: [{ scope, title, text }]. Si ya está en la lista (slot.waiting), de cuáles puede salir:
 * solo cuentan los que espera. Con uno solo no hay nada para elegir. agenda: la que se está mirando (utils/one-box.js).
 */
export function waitScopes(agenda, { box, date, start, end, waiting }) {
  const counts = (it, d) => it.kind === 'ocupado' && !isPast(d, it.start) && (!waiting || it.waiting);
  const week = agenda.days
    .filter((d) => startOfWeek(d.date) === startOfWeek(date))
    .map((d) => ({ date: d.date, count: d.boxes[box.id].filter((it) => counts(it, d.date)).length }))
    .filter((d) => d.count > 0);
  const inDay = week.find((d) => d.date === date)?.count ?? 0;
  const inWeek = week.reduce((sum, d) => sum + d.count, 0);
  const any = waiting ? 'Los' : 'Cualquiera';
  return [
    { scope: 'turno', title: 'Solo ese horario', text: `${fmtDate(date)}, de ${range(start, end)}` },
    inDay > 1 && { scope: 'dia', title: `${any} de ese día`, text: `${fmtDate(date)}: ${turns(inDay)}` },
    // Si los de la semana son los mismos que los de ese día, no se pregunta dos veces lo mismo.
    inWeek > Math.max(inDay, 1) && {
      scope: 'semana',
      title: `${any} de esa semana`,
      text: `${spanText(week[0].date, week.at(-1).date)}: ${turns(inWeek)}`,
    },
  ].filter(Boolean);
}
