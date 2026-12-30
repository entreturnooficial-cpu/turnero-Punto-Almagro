import { quote } from '../utils/agenda.util.js';
import { isRented } from '../utils/machine.util.js';

/**
 * Una franja de la agenda según quién mira. La administradora ve todo; el inquilino ve sus
 * reservas y el resto como "ocupado", sin nombre, servicio ni nota (RN09/RF10).
 */
export class AgendaItemDto {
  constructor(item, viewer, settings, opts = {}) {
    Object.assign(
      this,
      { kind: item.kind, start: item.start, end: item.end },
      extra(item, viewer, settings, opts),
    );
  }
}

function extra(item, viewer, settings, { pricePerHour, locked = false } = {}) {
  if (item.kind === 'libre') {
    return {
      past: item.past,
      extra: item.extra,
      ...(item.ref && { windowId: String(item.ref._id) }),
      price: quote(settings, item.start, item.end, { pricePerHour: pricePerHour ?? settings.pricePerHour })
        .total,
      ...(locked && { locked: true }), // más allá de hasta cuándo se puede reservar
    };
  }
  if (item.kind === 'hueco') return {};

  if (viewer.role === 'admin') {
    if (item.kind === 'bloqueo') {
      return {
        blockId: String(item.ref._id),
        note: item.ref.note,
        ...(item.ref.recurring && { recurring: true }),
      };
    }
    const r = item.ref;
    return {
      reservation: {
        id: String(r._id),
        status: r.status,
        tenant: r.tenant?.name
          ? { id: String(r.tenant._id), name: r.tenant.name, profession: r.tenant.profession }
          : { id: String(r.tenant) },
        total: r.total,
        paid: r.paid,
        method: r.method,
        // Qué máquinas tiene que tener en el box, y a qué hora si las alquiló por horas.
        ...(r.machines?.length && {
          machines: r.machines.map((m) => ({
            name: m.name,
            ...(isRented(m) && { start: m.start, end: m.end }),
          })),
        }),
      },
    };
  }

  const tenantId = item.kind === 'reserva' ? String(item.ref.tenant?._id ?? item.ref.tenant) : null;
  if (tenantId === String(viewer._id)) {
    return {
      kind: 'reserva',
      mine: true,
      reservation: { id: String(item.ref._id), status: item.ref.status },
    };
  }
  return { kind: 'ocupado' };
}
