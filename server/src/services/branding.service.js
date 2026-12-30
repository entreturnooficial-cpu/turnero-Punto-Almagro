import { randomUUID } from 'node:crypto';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { detectFileType } from '../adapters/storage.adapter.js';
import { badRequest, notFound } from '../handlers/errors/custom-error.js';
import { imageSize } from '../utils/image-size.util.js';

/**
 * Las imágenes que la administradora sube de su página, una de cada una:
 *  - cover: la foto de la entrada, que ocupa el lado izquierdo de «Ingresar». Sin foto, queda la presentación.
 *  - logo: va arriba de la página y de los mails. Sin logo, el de Punto Almagro. No puede ser WEBP: Outlook no
 *    lo muestra.
 */
const KINDS = {
  cover: {
    folder: 'entrada',
    types: ['jpg', 'png', 'webp'],
    pick: 'Elegí una foto.',
    wrong: 'La foto tiene que ser JPG, PNG o WEBP.',
    none: 'No tiene foto.',
  },
  logo: {
    folder: 'logo',
    types: ['jpg', 'png'],
    sized: true, // los mails necesitan saber cuánto mide
    pick: 'Elegí una imagen.',
    wrong: 'El logo tiene que ser JPG o PNG.',
    none: 'No tiene logo.',
  },
};

/** Cambia con cada imagen: así el navegador no se queda con la anterior. */
const versionOf = (image) => image?.key?.match(/([0-9a-f]{8})\.\w+$/)?.[1] ?? '';

/** Cómo se ve la página: el color, el logo y la foto de la entrada. */
export function createBrandingService({ env, storage, settingsService }) {
  const current = async () => (await settingsService.get()).branding ?? {};

  const publicInfo = ({ color, logo, cover } = {}) => ({
    url: env.CLIENT_URL,
    color: color ?? '',
    logo: logo?.key ? { version: versionOf(logo), width: logo.width, height: logo.height } : null,
    cover: versionOf(cover),
  });

  const get = async () => publicInfo(await current());

  const setColor = async (color) =>
    publicInfo((await settingsDao.update({ 'branding.color': color })).branding);

  /** Guarda la nueva (o ninguna) y borra el archivo de la que había. */
  async function replace(kind, image) {
    const before = (await current())[kind];
    const updated = await settingsDao.update({ [`branding.${kind}`]: image });
    if (before?.key) await storage.remove(before.key).catch(() => {});
    return publicInfo(updated.branding);
  }

  async function saveImage(kind, buffer) {
    const { folder, types, sized, pick, wrong } = KINDS[kind];
    if (!buffer) throw badRequest(pick);
    const type = detectFileType(buffer);
    const size = sized && type ? imageSize(buffer) : null;
    if (!types.includes(type?.ext) || (sized && !size)) throw badRequest(wrong);
    const key = `fotos/${folder}/${randomUUID().slice(0, 8)}.${type.ext}`;
    await storage.put(key, buffer, type.mime);
    return replace(kind, { key, mime: type.mime, ...size });
  }

  const removeImage = (kind) => replace(kind, null);

  async function locate(kind) {
    const image = (await current())[kind];
    if (!image?.key) throw notFound(KINDS[kind].none);
    return { ...(await storage.locate(image.key)), mime: image.mime };
  }

  /** El logo propio para los mails, con su dirección completa, o null si va el de siempre. */
  async function mailLogo() {
    const { logo } = await get();
    if (!logo) return null;
    const { version, ...size } = logo;
    return { src: `${env.PUBLIC_API_URL ?? env.CLIENT_URL}/api/public/logo?v=${version}`, ...size };
  }

  return { get, setColor, saveImage, removeImage, locate, mailLogo };
}
