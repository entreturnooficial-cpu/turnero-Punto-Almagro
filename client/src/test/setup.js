import { afterEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';

// Con la compu cargada, una pantalla puede tardar más del segundo que se espera de fábrica
configure({ asyncUtilTimeout: 4000 });

afterEach(() => cleanup());
