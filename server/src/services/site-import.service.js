import crypto from 'node:crypto';
import { z } from 'zod';
import { settingsPatchBody } from '../validations/settings.validation.js';
import { settingsDao } from '../DAO/mongo/settings-mongo.dao.js';
import { catalogDao, legalDao } from '../DAO/mongo/catalog-mongo.dao.js';
import { boxDao } from '../DAO/mongo/box-mongo.dao.js';
import { userDao } from '../DAO/mongo/user-mongo.dao.js';
import { hashPassword } from './auth.service.js';
import { DEFAULT_SETTINGS, PRIVACY_TEMPLATE } from '../utils/constants/settings.constants.js';
import { runInSite } from '../utils/site-context.util.js';
import { badRequest, conflict } from '../handlers/errors/custom-error.js';

const text = (max) => z.string().trim().max(max);
const price = z.number({ error: 'El precio por hora tiene que ser un número.' }).int().min(0).max(10_000_000);

/** La forma del archivo de alta (ver docs/varios-consultorios.md y docs/alta-ejemplo.json). */
export const siteFileSchema = z
  .object({
    site: z
      .object({
        slug: z.string(),
        name: text(80).min(1, 'Falta el nombre del consultorio.'),
        // Lo que acompaña al nombre en la barra (por ejemplo «Consultorios y gabinetes»).
        subtitle: text(60).default(''),
        // El lema: la frase grande de la entrada.
        tagline: text(160).default(''),
        // Las habilitaciones del lugar: la página las destaca en la entrada.
        accreditation: text(200).default(''),
        // La carpeta del logo en la página (client/public/marcas/<nombre>), si ya se subió. Vacío: marca genérica.
        brand: text(80).default(''),
        oldSlugs: z.array(z.string()).default([]),
      })
      .strict(),
    admins: z
      .array(
        z
          .object({
            name: text(120).min(1),
            email: z.string().trim().toLowerCase().pipe(z.email('Revisá el mail.')),
          })
          .strict(),
      )
      .min(1, 'Hace falta al menos una administradora.'),
    settings: settingsPatchBody.default({}),
    // Quién responde por los datos personales: completa el comienzo del aviso (Ley 25.326).
    privacy: z
      .object({
        responsible: text(160).min(1),
        address: text(200).min(1),
        email: z.email('Revisá el mail del aviso.'),
      })
      .strict()
      .optional(),
    categories: z
      .array(z.object({ name: text(60).min(1), note: text(200).default(''), pricePerHour: price }).strict())
      .min(1, 'Hace falta al menos una categoría.'),
    boxes: z
      .array(z.object({ name: text(60).min(1), desc: text(1000).default('') }).strict())
      .min(1, 'Hace falta al menos un box.'),
    machines: z
      .array(z.object({ name: text(60).min(1), desc: text(1000).default(''), pricePerHour: price }).strict())
      .default([]),
  })
  .strict();

/** El aviso de fábrica, con la responsable ya puesta. */
export function privacyTextFor({ responsible, address, email }) {
  const lines = PRIVACY_TEMPLATE.split('\n');
  lines[0] = `Responsable de la base de datos: ${responsible}, con domicilio en ${address} y mail ${email}.`;
  return lines.join('\n');
}

/**
 * Alta de un consultorio desde un archivo: su dirección, sus ajustes, sus categorías, sus boxes, sus
 * máquinas y las cuentas de quienes lo administran. Es para un consultorio NUEVO: si la dirección ya es
 * de alguno, no toca nada. Primero revisa todo el archivo y recién después escribe.
 *
 * Las administradoras quedan con una contraseña que nadie conoce: eligen la suya con el mail de
 * "Restablecé tu contraseña" (send: false no lo manda; password la fija, solo para probar en la compu).
 */
export function createSiteImportService({ sitesService, authService }) {
  async function run(input, { send = true, password = null } = {}) {
    const parsed = siteFileSchema.safeParse(input);
    if (!parsed.success) {
      const lines = parsed.error.issues.map((i) => `${i.path.join('.') || 'archivo'}: ${i.message}`);
      throw badRequest(`El archivo de alta tiene errores:\n  - ${lines.join('\n  - ')}`);
    }
    const data = parsed.data;
    const emails = data.admins.map((a) => a.email);
    if (new Set(emails).size !== emails.length) throw badRequest('Hay una administradora repetida.');
    if (await sitesService.findBySlug(data.site.slug.trim().toLowerCase())) {
      throw conflict('Ese consultorio ya existe: el alta desde un archivo es solo para uno nuevo.');
    }
    const cuit = data.settings.billing?.cuit;
    if (cuit && (await settingsDao.cuitInUse(cuit))) {
      throw conflict('Esa CUIT ya está cargada para facturar en otro consultorio.');
    }
    const site = await sitesService.create(data.site);

    return runInSite(site, async () => {
      const { privacyText, ...patch } = data.settings;
      const settings = await settingsDao.getOrCreate({
        ...DEFAULT_SETTINGS,
        ...patch,
        billing: { ...DEFAULT_SETTINGS.billing, ...patch.billing },
        privacyText: privacyText ?? (data.privacy ? privacyTextFor(data.privacy) : PRIVACY_TEMPLATE),
      });
      await legalDao.saveTermsVersion(settings.termsVersion, settings.terms);

      for (const [i, c] of data.categories.entries()) await catalogDao.createCategory({ ...c, order: i + 1 });
      for (const [i, b] of data.boxes.entries()) await boxDao.create({ ...b, order: i + 1 });
      for (const [i, m] of data.machines.entries()) await catalogDao.createMachine({ ...m, order: i + 1 });

      for (const admin of data.admins) {
        await userDao.create({
          role: 'admin',
          status: 'aprobado',
          name: admin.name,
          email: admin.email,
          emailVerified: true,
          passwordHash: await hashPassword(password ?? crypto.randomBytes(32).toString('base64url')),
        });
        if (send) await authService.forgotPassword({ email: admin.email });
      }
      return {
        site,
        url: sitesService.urlOf(site),
        admins: emails,
        categories: data.categories.length,
        boxes: data.boxes.length,
        machines: data.machines.length,
      };
    });
  }

  return { run };
}
