import mongoose from 'mongoose';
import { Site } from '../DAO/mongo/models/index.js';

/*
 * Paso de la base de UN consultorio (la de antes de que hubiera consultorios) a la de varios: crea ese
 * consultorio y le asigna todo lo que no tiene consultorio. Se corre una vez al publicar esta versión
 * (npm run site:migrate) y conviene correrla otra vez unos minutos después, por si la versión vieja escribió
 * algo mientras se cambiaba. Correrla de nuevo no cambia nada.
 *
 * No borra ni cambia datos: a cada documento le agrega a qué consultorio pertenece. Lo único que saca son los
 * índices únicos viejos que no saben de consultorios (por ejemplo «un mail, una cuenta» en toda la base, que
 * ahora es «un mail, una cuenta en cada consultorio»), y recién después de crear los nuevos.
 */

/** Los modelos con datos de un consultorio (los que tienen el campo site). */
export const siteModels = () =>
  Object.values(mongoose.models).filter((m) => m.modelName !== 'Site' && m.schema.path('site'));

const sameKey = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Cuántos documentos hay en cada colección con datos de consultorio (y cuántos sin consultorio). */
export async function countSiteData() {
  const total = {};
  const withoutSite = {};
  for (const m of siteModels()) {
    total[m.modelName] = await m.collection.countDocuments();
    withoutSite[m.modelName] = await m.collection.countDocuments({ site: { $exists: false } });
  }
  return { total, withoutSite };
}

/**
 * site: { slug, name, subtitle, tagline, accreditation, brand } del consultorio al que pasan los datos.
 * Si ya hay OTROS consultorios, no hace nada (los datos sin consultorio podrían ser de cualquiera), salvo force.
 * Devuelve { site, created, before, after, marked, dropped }.
 */
export async function migrateToSites({ sitesService, site: wanted, force = false }) {
  const slug = String(wanted?.slug ?? '')
    .trim()
    .toLowerCase();
  if (!slug) throw new Error('Falta la dirección del consultorio (slug).');
  const all = await Site.find().lean();
  const others = all.filter((s) => s.slug !== slug && !(s.oldSlugs ?? []).includes(slug));
  if (others.length && !force) {
    throw new Error(
      `Ya hay otros consultorios (${others.map((s) => s.slug).join(', ')}): este paso es solo para la base de un ` +
        'consultorio de antes. No se cambió nada.',
    );
  }

  let site = all.find((s) => s.slug === slug || (s.oldSlugs ?? []).includes(slug));
  const created = !site;
  if (!site) site = await sitesService.create({ ...wanted, slug });

  const before = (await countSiteData()).total;

  // 1. Cada documento sin consultorio pasa a ser de este.
  const marked = {};
  for (const m of siteModels()) {
    const r = await m.collection.updateMany({ site: { $exists: false } }, { $set: { site: site._id } });
    if (r.modifiedCount) marked[m.modelName] = r.modifiedCount;
  }

  // 2. Los índices que piden los esquemas de ahora (con el consultorio). Si alguno no se puede crear, se corta
  //    acá y los viejos quedan como estaban.
  for (const m of siteModels()) await m.createIndexes();

  // 3. Los índices únicos viejos, sin el consultorio, que los esquemas ya no piden.
  const dropped = [];
  for (const m of siteModels()) {
    const declared = m.schema.indexes().filter(([, opts]) => opts?.unique);
    let existing;
    try {
      existing = await m.collection.indexes();
    } catch {
      continue; // la colección no existe todavía
    }
    for (const idx of existing) {
      if (idx.name === '_id_' || !idx.unique || 'site' in idx.key) continue;
      if (declared.some(([key]) => sameKey(key, idx.key))) continue;
      await m.collection.dropIndex(idx.name);
      dropped.push(`${m.collection.collectionName}.${idx.name}`);
    }
  }

  const { total: after, withoutSite } = await countSiteData();
  const left = Object.entries(withoutSite).filter(([, n]) => n > 0);
  if (left.length) {
    throw new Error(`Quedaron datos sin consultorio: ${left.map(([k, n]) => `${k} ${n}`).join(', ')}.`);
  }
  for (const [name, n] of Object.entries(before)) {
    if (after[name] !== n)
      throw new Error(`Cambió la cantidad de ${name}: antes ${n}, después ${after[name]}.`);
  }
  sitesService.forget?.();
  return { site, created, before, after, marked, dropped };
}
