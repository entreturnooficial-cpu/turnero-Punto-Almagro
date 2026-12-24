import { randomUUID } from 'node:crypto';
import { detectImage } from '../adapters/storage.adapter.js';
import { badRequest, notFound } from '../handlers/errors/custom-error.js';

/** La foto de la entrada del consultorio: ocupa el lado izquierdo de «Ingresar». Sin foto, queda el color. */
export function createCoverService({ storage, sitesService }) {
  const drop = (site) =>
    site.cover?.key ? storage.remove(site.cover.key).catch(() => {}) : Promise.resolve();

  /** Reemplaza la que había. Devuelve el consultorio como quedó. */
  async function save(site, buffer) {
    if (!buffer) throw badRequest('Elegí una foto.');
    const type = detectImage(buffer);
    if (!type) throw badRequest('La foto tiene que ser JPG, PNG o WEBP.');
    const key = `fotos/entrada/${site._id}-${randomUUID().slice(0, 8)}.${type.ext}`;
    await storage.put(key, buffer, type.mime);
    const before = await sitesService.findById(site._id);
    const updated = await sitesService.setCover(site, { key, mime: type.mime });
    await drop(before);
    return updated;
  }

  async function remove(site) {
    const before = await sitesService.findById(site._id);
    const updated = await sitesService.setCover(site, null);
    await drop(before);
    return updated;
  }

  async function locate(site) {
    if (!site.cover?.key) throw notFound('No tiene foto.');
    return { ...(await storage.locate(site.cover.key)), mime: site.cover.mime };
  }

  return { save, remove, locate };
}
