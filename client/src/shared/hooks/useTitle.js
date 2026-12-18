import { useEffect } from 'react';
import { useSite } from '../site/useSite.js';

/** Título de la pestaña según la pantalla y el consultorio ("Mis reservas · Punto Almagro"). */
export function useTitle(title) {
  const { site } = useSite();
  const { name, slug } = site;
  useEffect(() => {
    const home = slug ? `${name} · Alquiler de boxes` : name;
    document.title = title ? `${title} · ${name}` : home;
  }, [title, name, slug]);
}
