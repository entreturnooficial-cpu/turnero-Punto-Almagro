import { useEffect } from 'react';

const APP = 'Punto Almagro';

/** Título de la pestaña según la pantalla ("Mis reservas · Punto Almagro"). */
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : `${APP} · Alquiler de boxes`;
  }, [title]);
}
