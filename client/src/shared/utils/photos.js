import { api } from '../api/client.js';

/** Cuántas entran en cada box, cada máquina y la entrada (lo mismo que deja la API). */
export const MAX_PHOTOS = 8;

/**
 * Las fotos de un box o de una máquina (kind: 'boxes' o 'machines'), listas para mostrar; la primera es la principal.
 * La dirección de una foto no cambia nunca, así que el navegador la baja una sola vez.
 */
export const photosOf = (kind, item) =>
  (item.photos ?? []).map((id, i, all) => ({
    id,
    src: api.url(`/catalog/${kind}/${item.id}/photos/${id}`),
    alt: all.length > 1 ? `${item.name}, foto ${i + 1} de ${all.length}` : `Foto de ${item.name}`,
  }));
