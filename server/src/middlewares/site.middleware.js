import { AppError } from '../handlers/errors/custom-error.js';
import { enterSite } from '../utils/site-context.util.js';

/**
 * Averigua de qué consultorio es el pedido (por la dirección desde la que se entró) y corre todo lo que
 * sigue adentro de ese consultorio. Sin consultorio no se pasa: ninguna ruta de más abajo puede leer ni
 * escribir datos "de nadie".
 */
export function siteScoped({ sitesService }) {
  return async (req, _res, next) => {
    const site = await sitesService.fromRequest(req);
    if (!site) {
      throw new AppError(404, 'SITE_NOT_FOUND', 'Esta dirección no corresponde a ningún consultorio.');
    }
    req.site = site;
    req.clientIp = sitesService.clientIp(req);
    enterSite(site, next);
  };
}

/**
 * Para envolver el "next" de un middleware que lee el cuerpo del pedido de a partes (la subida de archivos):
 * esas lecturas pueden perder el consultorio en curso, así que se vuelve a entrar antes de seguir.
 */
export const backInSite = (req, next) => (err) =>
  req.site ? enterSite(req.site, () => next(err)) : next(err);
