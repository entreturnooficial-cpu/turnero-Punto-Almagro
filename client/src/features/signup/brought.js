import { finalAddress } from './address.js';

/**
 * Lo que armó en la página de prueba de entreturno.com.ar. «Crear ahora» (repositorio entreturno-pagina-web,
 * public/ejemplos/alquiler/js/crear.js) la trae acá con eso en la dirección, después del #, que no se le manda a ningún servidor.
 * Se guarda en la pestaña: si pasa a «Iniciar sesión» y vuelve, no lo pierde. Lo revisa el servidor (signup.validation.js).
 */
const KEY = 'armado';
const PLACE = '#armado=';

function decode(code) {
  const bytes = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
  return new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));
}
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const textOf = (v) => (typeof v === 'string' ? v : '');

function parse(json) {
  const { v, setup, pending, ...who } = JSON.parse(json);
  if (v !== 1 || !isObject(setup) || !Array.isArray(setup.boxes) || !isObject(setup.settings)) return null;
  // La foto va a un <img>: que sea una foto y no la dirección de otra cosa.
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(textOf(setup.cover))) delete setup.cover;
  return {
    name: textOf(who.name),
    business: textOf(who.business),
    email: textOf(who.email),
    phone: textOf(who.phone),
    slug: finalAddress(textOf(who.slug)),
    pending: {
      photos: pending?.photos === true,
      logo: pending?.logo === true,
      boxes: pending?.boxes === true,
    }, // lo que no entra en un link
    setup,
  };
}

/** Lo que trae, o null si no trae nada o el link llegó cortado. */
export function readBrought(hash) {
  try {
    const json = hash.startsWith(PLACE) ? decode(hash.slice(PLACE.length)) : sessionStorage.getItem(KEY);
    const brought = json && parse(json);
    if (!brought) return null;
    sessionStorage.setItem(KEY, json);
    return brought;
  } catch {
    return null;
  }
}

export function forgetBrought() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // sin almacenamiento no había nada guardado
  }
}
