import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

afterEach(() => {
  cleanup();
  // La vista de la agenda (día, semana o mes) queda guardada en el navegador: que no pase de una prueba a otra.
  localStorage.clear();
});
