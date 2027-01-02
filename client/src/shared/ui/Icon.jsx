/* Íconos de trazo simple (los mismos de la demo); heredan el color del texto. */
const ICONS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  chart: '<path d="M3 20h18M6 20v-7M11 20V5M16 20v-10"/>',
  sliders:
    '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  right: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  share:
    '<circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="m8.3 10.7 6.9-3.9M8.3 13.3l6.9 3.9"/>',
  upload: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download:
    '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
  bank: '<path d="M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  external:
    '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  logout: '<path d="M14 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l4-4-4-4M14 12H4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  whatsapp:
    '<path d="M4.1 20.4l1.2-4a8.6 8.6 0 1 1 3.3 3.1z"/><path d="M9.3 8.4c.4-.5 1-.5 1.3 0l.7 1.2c.2.4.1.8-.2 1.1l-.5.5a5 5 0 0 0 2.3 2.3l.5-.5c.3-.3.7-.4 1.1-.2l1.2.7c.5.3.5.9 0 1.3-.7.7-1.6.9-2.5.6a7.4 7.4 0 0 1-4.5-4.5c-.3-.9-.1-1.8.6-2.5z"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  bellplus:
    '<path d="M15 5.8A6 6 0 0 0 6 11v5l-1.5 2h15L18 16v-5"/><path d="M10 20.5a2 2 0 0 0 4 0M19 3v5M16.5 5.5h5"/>',
  gcal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
  sparkle:
    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.5"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  // Sol y luna del interruptor de modo claro / oscuro.
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a8 8 0 0 0 11 11z"/>',
  // Un equipo con su pantalla y el cable del cabezal (para «Máquinas»).
  machine:
    '<rect x="3.5" y="3" width="12" height="14" rx="2"/><path d="M6.5 6.5h6M6.5 10h3.5M15.5 9h2.5a2 2 0 0 1 2 2v5.5a3.5 3.5 0 0 1-3.5 3.5H16M6 21h7M9.5 17v4"/>',
  // Lo que tiene cada box (features/boxes/utils/equipment.js).
  bed: '<rect x="3" y="11" width="18" height="3" rx="1.2"/><path d="M4 11l1.2-2.6h4L10.4 11M6 14v6.5M18 14v6.5M6 17.5h12"/>',
  desk: '<path d="M3 8h18M4.5 8v11.5M19.5 8v11.5M12.5 8v6h7M15 11h2"/>',
  trolley:
    '<rect x="5" y="4" width="14" height="13" rx="1.5"/><path d="M5 8.4h14M5 12.7h14M11 6.2h2M11 10.6h2"/><circle cx="7.7" cy="19.5" r="1.2"/><circle cx="16.3" cy="19.5" r="1.2"/>',
  chair: '<path d="M7 3.5V13h10V3.5M7 8h10M7 13v7.5M17 13v7.5M7 17h10"/>',
  stool: '<ellipse cx="12" cy="6" rx="6" ry="2.2"/><path d="M12 8.2V20M12 15l-5.5 4.5M12 15l5.5 4.5"/>',
  loupe:
    '<circle cx="14.5" cy="8" r="5"/><circle cx="14.5" cy="8" r="2.2"/><path d="m10.8 11.4-4.3 4.1V21M3.5 21h6"/>',
  bulb: '<path d="M9.5 17.5h5M10.3 20.5h3.4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.1v1.6h5v-1.6c0-.8.4-1.6 1.1-2.1A6 6 0 0 0 12 3z"/>',
  fan: '<circle cx="12" cy="12" r="1.6"/><path d="M11.2 10.5C9.3 7.6 10 3.9 12.5 3.3c2.7-.6 3.9 3.2.7 7.6M13.7 12.4c3.4-.3 6.2 2.1 5.5 4.6-.8 2.6-4.7 1.7-7-3.3M10.9 13.3c-1.4 3.2-5 4.3-6.8 2.4-1.9-2 .9-4.8 6.4-4.4"/>',
  air: '<rect x="3" y="4" width="18" height="8" rx="2"/><path d="M6.5 9h11M7 15.2c0 1.7-1.6 1.7-1.6 3.6M12 15.2v4.3M17 15.2c0 1.7 1.6 1.7 1.6 3.6"/>',
  heat: '<rect x="4" y="9.5" width="16" height="10.5" rx="2"/><path d="M8.5 12.7v4M12 12.7v4M15.5 12.7v4M8.5 3.5c-1.1 1.2 1.1 1.9 0 3.2M12 3.5c-1.1 1.2 1.1 1.9 0 3.2M15.5 3.5c-1.1 1.2 1.1 1.9 0 3.2"/>',
  music:
    '<path d="M9 17.5V5.5l10-2v12"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/>',
  hanger:
    '<path d="M12 10V8.4a2.3 2.3 0 1 0-2.3-2.3"/><path d="m12 10-8.7 6.1A1.4 1.4 0 0 0 4.1 18.6h15.8a1.4 1.4 0 0 0 .8-2.5z"/>',
  shelf: '<path d="M5 3v18M19 3v18M5 8.5h14M5 14h14M5 19.5h14M8.5 8.5v-3H11v3M13.5 14v-3.2H16V14"/>',
  drop: '<path d="M12 3.5c3.6 4 5.5 6.8 5.5 9.8a5.5 5.5 0 0 1-11 0c0-3 1.9-5.8 5.5-9.8z"/>',
};

export function Icon({ name, size = 20, className = '' }) {
  return (
    <svg
      className={`ico ${className}`.trim()}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: ICONS[name] ?? '' }}
    />
  );
}
