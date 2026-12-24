/** Dónde queda la página de cada consultorio: su-nombre.entreturno.com.ar */
export const DOMAIN = 'entreturno.com.ar';
const MAX = 40;

/** Lo que se escribe en la dirección, ya como tiene que ser: minúsculas, sin acentos y con guiones. */
export const cleanAddress = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, MAX);

/** Sin el guion que puede quedar al final mientras se escribe. */
export const finalAddress = (text) => cleanAddress(text).replace(/-+$/, '');
