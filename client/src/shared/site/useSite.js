import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';

/** Lo que se muestra mientras no se sabe (o si no se pudo saber) de qué consultorio es la dirección. */
export const NO_SITE = {
  slug: '',
  name: 'Alquiler de boxes',
  subtitle: '',
  tagline: '',
  accreditation: '',
  brand: '',
  cover: '',
  url: '',
};

let last = NO_SITE;

async function fetchSite() {
  const site = await api.get('/public/site');
  if (site?.name) last = site;
  return site;
}

/**
 * El consultorio de esta dirección: su nombre, su descripción corta, su lema, sus habilitaciones, la carpeta de
 * su logo (brand) y su dirección vigente. Cada consultorio entra por la suya (puntoalmagro.entreturno.com.ar) y
 * la API contesta según por cuál se entró. Se pide una sola vez.
 *  - loading: todavía no se sabe (la marca espera sin verse, para no mostrar un instante la de otro).
 *  - missing: la dirección no es de ningún consultorio.
 */
export function useSite() {
  const { data, error, isPending } = useQuery({
    queryKey: ['site'],
    queryFn: fetchSite,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: (count, err) => count < 2 && (!err?.status || err.status >= 500),
  });
  return { site: data?.name ? data : NO_SITE, loading: isPending, missing: error?.code === 'SITE_NOT_FOUND' };
}

/** La foto de la entrada, o '' si no subió ninguna. */
export const coverUrl = (site) => (site.cover ? api.url(`/public/cover?v=${site.cover}`) : '');

/** El nombre del consultorio para lo que no es un componente (por ejemplo, armar un enlace). */
export const siteName = () => last.name;

/**
 * Si se entró por una dirección que el consultorio ya no usa, a dónde hay que ir: la misma pantalla en la
 * dirección vigente. Solo entre direcciones del mismo dominio: en la compu o en la dirección de prueba del
 * hosting devuelve null (no hay que moverse).
 */
export function currentAddressFor(site, location = window.location) {
  if (!site?.url) return null;
  let target;
  try {
    target = new URL(site.url);
  } catch {
    return null;
  }
  const domain = (host) => host.split('.').slice(1).join('.');
  if (target.hostname === location.hostname) return null;
  if (!domain(location.hostname) || domain(target.hostname) !== domain(location.hostname)) return null;
  return target.origin + location.pathname + location.search + location.hash;
}
