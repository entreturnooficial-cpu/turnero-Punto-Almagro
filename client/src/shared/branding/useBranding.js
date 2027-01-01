import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';

export const BRANDING_KEY = ['branding'];
/** Como viene de fábrica: el logo y el verde de Punto Almagro. */
const DEFAULT = { url: '', color: '', logo: null, covers: [], whatsapp: '', notice: null };

/** La última que se vio en este navegador, para no mostrar un instante el verde de fábrica al abrir la página. */
const STORE = 'onzari-marca';
function remembered() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) ?? DEFAULT;
  } catch {
    return DEFAULT;
  }
}
async function fetchBranding() {
  const branding = await api.get('/public/branding');
  try {
    localStorage.setItem(STORE, JSON.stringify(branding));
  } catch {
    // sin almacenamiento, la próxima vez arranca con el de fábrica
  }
  return branding;
}

/**
 * Cómo se ve la página: el color, el logo y las fotos de la entrada que eligió la administradora. También su WhatsApp, listo
 * para el link ('' si no lo cargó), y el cartel de los días que cierra (notice: shared/closing): se ven sin haber entrado.
 */
export function useBranding() {
  const { data } = useQuery({
    queryKey: BRANDING_KEY,
    queryFn: fetchBranding,
    staleTime: 60_000, // si cambia su WhatsApp o pone un cartel, quien tenía la página abierta lo ve al volver
    gcTime: Infinity,
    placeholderData: remembered,
  });
  return data ?? remembered(); // si el servidor no contesta, lo último que se vio: justo ahí hace falta escribirle
}

/** Las fotos de la entrada, con lo que se ve en cada una (title, puede estar vacío). */
export const coverPhotos = ({ covers = [] }) =>
  covers.map(({ id, title }) => ({
    id,
    title,
    src: api.url(`/public/covers/${id}`),
    alt: title || 'Punto Almagro',
  }));

/** El logo que subió, o '' si no subió ninguno. */
export const logoUrl = ({ logo }) => (logo ? api.url(`/public/logo?v=${logo.version}`) : '');
