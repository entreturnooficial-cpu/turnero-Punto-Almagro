import { createContext } from 'react';

/** Quién le escribiría a la administradora: su nombre, o '' si no entró. null si es ella misma: no se le ofrece. */
export const WriterContext = createContext('');
