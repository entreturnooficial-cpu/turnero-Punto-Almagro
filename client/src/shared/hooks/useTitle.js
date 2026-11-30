import { useEffect } from 'react';

const APP = 'Consultorio Onzari';

/** Título de la pestaña según la pantalla ("Mis reservas · Consultorio Onzari"). */
export function useTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : `${APP} · Alquiler de boxes`;
  }, [title]);
}
