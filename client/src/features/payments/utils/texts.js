import { fmtDateShort, shortRange } from '../../../shared/utils/format.js';

/** Si la persona ya no está en el sistema. */
export const NOBODY = 'Alguien que ya no está';

/** "Mar 5/1, 8 a 12 h · Gabinete" */
export const turnText = (r) =>
  `${fmtDateShort(r.date)}, ${shortRange(r.start, r.end)} · ${r.box?.name ?? 'Consultorio'}`;

/** Qué se pagó, o por qué se devolvió: "Seña de 4 turnos desde el mar 5/1". */
export function whatText({ type, what, turns }) {
  const day = turns.length > 0 && fmtDateShort(turns[0].date).toLowerCase();
  const many = turns.length > 1 && `${turns.length} turnos desde el ${day}`;
  const of = many ? `de ${many}` : `del ${day}`;
  if (what === 'sobrante') return 'Pago que no correspondía';
  if (type === 'out') {
    if (what === 'cambio_box') return 'Diferencia por el cambio de consultorio';
    if (what === 'maquina') return 'Equipo que se quitó';
    return day ? `Devolución por el turno cancelado del ${day}` : 'Devolución por un turno cancelado';
  }
  if (what === 'sena') return `Seña ${of}`;
  if (what === 'saldo') return `Saldo ${of}`;
  if (what === 'maquina') return `Equipo ${of}`;
  return many || `Turno ${of}`;
}
