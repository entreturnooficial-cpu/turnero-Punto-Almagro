import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';

export const BRANDING_KEY = ['branding'];
/** Como viene de fábrica: el logo y el verde de Punto Almagro. */
const DEFAULT = { url: '', color: '', logo: null, cover: '' };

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

/** Cómo se ve la página: el color, el logo y la foto de la entrada que eligió la administradora. */
export function useBranding() {
  const { data } = useQuery({
    queryKey: BRANDING_KEY,
    queryFn: fetchBranding,
    staleTime: Infinity,
    gcTime: Infinity,
    placeholderData: remembered,
  });
  return data ?? DEFAULT;
}

/** La foto de la entrada, o '' si no subió ninguna. */
export const coverUrl = ({ cover }) => (cover ? api.url(`/public/cover?v=${cover}`) : '');

/** El logo que subió, o '' si no subió ninguno. */
export const logoUrl = ({ logo }) => (logo ? api.url(`/public/logo?v=${logo.version}`) : '');
