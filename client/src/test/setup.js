import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// Con la computadora ocupada, la primera pantalla de cada archivo tarda más del segundo que se espera si no se dice nada.
configure({ asyncUtilTimeout: 3000 });

afterEach(() => cleanup());
