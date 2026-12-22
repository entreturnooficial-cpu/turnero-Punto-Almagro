import { useEffect, useState } from 'react';
import { Icon } from './Icon.jsx';
import { chooseTheme, currentTheme, watchTheme } from '../utils/theme.js';

/** Interruptor de sol y luna de la barra de arriba: modo claro u oscuro. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState(currentTheme);
  useEffect(() => watchTheme(setTheme), []);
  const dark = theme === 'dark';
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    chooseTheme(next);
    setTheme(next);
  };
  return (
    <button
      type="button"
      className="theme-switch"
      role="switch"
      aria-checked={dark}
      aria-label="Modo oscuro"
      title={dark ? 'Pasar a modo claro' : 'Pasar a modo oscuro'}
      onClick={toggle}
    >
      <span className="theme-switch-track">
        <span className="theme-switch-knob" />
        <Icon name="sun" size={15} className="theme-switch-sun" />
        <Icon name="moon" size={15} className="theme-switch-moon" />
      </span>
    </button>
  );
}
