/**
 * «Verla como profesional»: la administradora abre su página en otra pestaña y la ve como un profesional. La pestaña se
 * acuerda; cada pedido lleva X-Vista y el servidor contesta como a un profesional de ejemplo (auth.middleware.js), sin
 * dejar reservar ni cambiar nada.
 * El valor es «profesional» o el id de la categoría con la que mira.
 */
const KEY = 'vista';
export const PREVIEW_URL = '/agenda?como=profesional';

export function previewAs(value) {
  try {
    if (value) sessionStorage.setItem(KEY, value);
    else sessionStorage.removeItem(KEY);
  } catch {
    // sin almacenamiento no hay vista previa: entra como quien es
  }
}

export function currentPreview() {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Al abrir la pestaña: se queda con ?como=… y lo saca de la dirección. (?vista= es de la agenda: día o semana). */
export function readPreview() {
  const url = new URL(window.location.href);
  const value = url.searchParams.get('como');
  if (!value) return;
  previewAs(value);
  url.searchParams.delete('como');
  window.history.replaceState(null, '', url);
}
readPreview();
