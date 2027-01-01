import { randomUUID } from 'node:crypto';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { detectFileType } from '../adapters/storage.adapter.js';
import { badRequest, notFound } from '../handlers/errors/custom-error.js';
import { noticeOn } from '../utils/closures.util.js';
import { imageSize } from '../utils/image-size.util.js';
import { photoId, photoList } from '../utils/photo.util.js';
import { localNow } from '../utils/time.util.js';
import { waNumber } from '../utils/whatsapp.util.js';
import { photoAlbum } from './photos.service.js';

/**
 * Cómo se ve la página, según lo que eligió la administradora:
 *  - color: el de los botones y los detalles.
 *  - logo: va arriba de la página y de los mails. Sin logo, el de Punto Almagro.
 *  - covers: las fotos de la pantalla para ingresar, con lo que se ve en cada una. Sin fotos, queda el dibujo.
 */
export function createBrandingService({ env, storage, settingsService, clock = () => new Date() }) {
  const current = async () => (await settingsService.get()).branding ?? {};

  /**
   * Lo que ve cualquiera, también sin entrar. whatsapp: el número para escribirle a ella, o '' si no lo cargó. notice: el
   * cartel de los días que cierra, o null (utils/closures.util.js).
   */
  function publicInfo(settings) {
    const { color, logo, covers, cover } = settings.branding ?? {};
    return {
      url: env.CLIENT_URL,
      color: color ?? '',
      logo: logo?.key ? { version: photoId(logo), width: logo.width, height: logo.height } : null,
      covers: photoList(covers, cover).map((c) => ({ id: photoId(c), title: c.title ?? '' })),
      whatsapp: waNumber(settings.whatsapp) ?? '',
      notice: noticeOn(settings, localNow(clock()).date),
    };
  }
  /** Guarda un cambio y devuelve cómo quedó todo. */
  const save = async (change) => {
    const patch = Object.fromEntries(Object.entries(change).map(([k, v]) => [`branding.${k}`, v]));
    return publicInfo(await settingsDao.update(patch));
  };

  const get = async () => publicInfo(await settingsService.get());
  const setColor = (color) => save({ color });

  /** Las fotos de la entrada: (await covers()).add(archivo). */
  async function covers() {
    const { covers: photos, cover } = await current();
    return photoAlbum({
      storage,
      folder: 'entrada/',
      photos: photoList(photos, cover),
      save: (list) => save({ covers: list, cover: null }),
    });
  }

  /** Guarda el logo nuevo (o ninguno) y borra el archivo del que había. */
  async function replaceLogo(logo) {
    const before = (await current()).logo;
    const updated = await save({ logo });
    if (before?.key) await storage.remove(before.key).catch(() => {});
    return updated;
  }

  /** JPG o PNG: Outlook no muestra los WEBP. Los mails necesitan saber cuánto mide. */
  async function saveLogo(file) {
    if (!file) throw badRequest('Elegí una imagen.');
    const type = detectFileType(file.buffer);
    const size = type ? imageSize(file.buffer) : null;
    if (!['jpg', 'png'].includes(type?.ext) || !size) throw badRequest('El logo tiene que ser JPG o PNG.');
    const key = `fotos/logo/${randomUUID().slice(0, 8)}.${type.ext}`;
    await storage.put(key, file.buffer, type.mime);
    return replaceLogo({ key, mime: type.mime, ...size });
  }

  const removeLogo = () => replaceLogo(null);

  async function openLogo() {
    const { logo } = await current();
    if (!logo?.key) throw notFound('No tiene logo.');
    return { file: await storage.open(logo.key), mime: logo.mime };
  }

  /**
   * Lo propio que llevan los mails: el logo, con su dirección completa (null si va el de siempre), y cómo contestarle a la
   * administradora: su mail y su WhatsApp ('' lo que no cargó).
   */
  async function forMails() {
    const settings = await settingsService.get();
    const { logo, whatsapp } = publicInfo(settings);
    const { version, ...size } = logo ?? {};
    return {
      logo: logo && { src: `${env.PUBLIC_API_URL ?? env.CLIENT_URL}/api/public/logo?v=${version}`, ...size },
      contact: { email: settings.contactEmail ?? '', whatsapp },
    };
  }

  return { get, setColor, covers, saveLogo, removeLogo, openLogo, forMails };
}
