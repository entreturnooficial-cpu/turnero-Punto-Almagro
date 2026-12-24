import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../shared/api/client.js';
import { leavePage } from '../../shared/utils/leavePage.js';

/** El valor cuando se deja de escribir, para no preguntar en cada letra. */
function useSettled(value, ms = 350) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** ¿Está libre esa dirección? { free, message, similar }, o null mientras no se sabe. */
export function useAddress(slug) {
  const asked = useSettled(slug);
  const { data } = useQuery({
    queryKey: ['address', asked],
    queryFn: () => api.get('/signup/address', { query: { slug: asked } }),
    enabled: asked.length > 1,
    staleTime: 30_000,
  });
  return asked === slug ? (data ?? null) : null;
}

/** Cuánto dura la prueba y cuánto sale después. */
export function useOffer() {
  const { data } = useQuery({
    queryKey: ['signup-plans'],
    queryFn: () => api.get('/signup/plans'),
    staleTime: Infinity,
  });
  return { days: data?.trialDays ?? 3, prices: data?.prices ?? null };
}

/** Crea la página: la API contesta a dónde ir, que es su panel en su propia dirección. */
export const useStart = () =>
  useMutation({
    mutationFn: (data) => api.post('/signup/trials', data),
    onSuccess: ({ url }) => leavePage(url),
  });

/** Iniciar sesión sin saber la dirección. Devuelve las páginas de esa cuenta; si es una sola, va directo. */
export const useEnter = () =>
  useMutation({
    mutationFn: (data) => api.post('/signup/enter', data).then((r) => r.pages),
    onSuccess: (pages) => pages.length === 1 && leavePage(pages[0].url),
  });

export const useForgot = () => useMutation({ mutationFn: (email) => api.post('/signup/forgot', { email }) });
