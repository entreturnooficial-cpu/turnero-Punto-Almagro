import { useEffect } from 'react';
import { paint } from '../shared/branding/theme.js';
import { logoUrl, useBranding } from '../shared/branding/useBranding.js';

const ICONS = { icon: '/favicon.png', 'apple-touch-icon': '/apple-touch-icon.png' };

/** Aplica lo que eligió la administradora en Ajustes: el color y, si subió su logo, el ícono de la pestaña. */
export function Branding({ children }) {
  const branding = useBranding();
  const logo = logoUrl(branding);

  useEffect(() => paint(branding.color), [branding.color]);

  useEffect(() => {
    for (const [rel, own] of Object.entries(ICONS)) {
      const link = document.head.querySelector(`link[rel="${rel}"]`);
      if (link) link.href = logo || own;
    }
  }, [logo]);

  return children;
}
