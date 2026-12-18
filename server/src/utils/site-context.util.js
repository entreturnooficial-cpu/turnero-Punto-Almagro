import { AsyncLocalStorage } from 'node:async_hooks';

/*
 * El consultorio "en curso". Cada pedido a la API, cada tarea automática y cada script corre adentro de
 * un consultorio (runInSite). Los modelos que guardan datos de un consultorio usan esto para filtrar lo
 * que leen y para marcar lo que crean (DAO/mongo/plugins/site-scope.plugin.js): ningún DAO tiene que
 * acordarse de filtrar.
 *
 * Sin consultorio en curso, esos modelos se niegan a leer o escribir: es preferible un error a mezclar
 * los datos de dos consultorios. Lo único que corre "sin consultorio" a propósito (runUnscoped) es lo que
 * mira a todos: averiguar de quién es un aviso de Mercado Pago o un pedido de conexión, y los scripts de
 * mantenimiento.
 *
 * El consultorio viaja como un objeto simple: { _id, slug, name, subtitle, tagline, accreditation, brand, active }.
 */
const storage = new AsyncLocalStorage();
const ALL = Symbol('todos los consultorios');
let fallback = null;

/*
 * Una consulta de Mongoose no se ejecuta al armarla sino cuando alguien la espera (await). Por eso estas
 * dos esperan el resultado ADENTRO: aunque fn devuelva la consulta sin esperarla, corre en el consultorio
 * que corresponde y no en el de quien llamó. Siempre devuelven una promesa.
 */

/** Corre fn adentro de un consultorio (y todo lo que fn espere con await). */
export const runInSite = (site, fn) => storage.run({ site }, async () => await fn());

/** Corre fn mirando a todos los consultorios a la vez. Usar lo menos posible. */
export const runUnscoped = (fn) => storage.run({ site: ALL }, async () => await fn());

/**
 * Como runInSite, pero sin esperar nada: para seguir un pedido de Express (el "next"), que no devuelve
 * una promesa y cuyos errores atiende Express.
 */
export const enterSite = (site, next) => storage.run({ site }, next);

/**
 * Consultorio para todo lo que no corra adentro de runInSite. Solo para scripts y pruebas, que trabajan
 * con un consultorio de principio a fin; el servidor no lo usa nunca.
 */
export function setDefaultSite(site) {
  fallback = site ?? null;
}

const current = () => storage.getStore()?.site ?? fallback;

export const isUnscoped = () => current() === ALL;

/** El consultorio en curso, o null si no hay (o si se está mirando a todos). */
export function currentSite() {
  const site = current();
  return site && site !== ALL ? site : null;
}

export const currentSiteId = () => currentSite()?._id ?? null;

export function requireSite(what = 'Esta operación') {
  const site = currentSite();
  if (!site) throw new Error(`${what} necesita un consultorio en curso (runInSite).`);
  return site;
}
