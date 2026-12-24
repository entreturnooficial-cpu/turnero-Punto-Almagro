import mongoose from 'mongoose';
import { Site } from './models/site.model.js';

/** Los consultorios. Es lo único que se consulta sin estar adentro de uno. */
class SiteMongoDao {
  findBySlug(slug) {
    return Site.findOne({ slug }).lean();
  }

  /** Consultorios que tuvieron esa dirección antes (si hay más de uno, no se sabe cuál es). */
  findByOldSlug(slug) {
    return Site.find({ oldSlugs: slug }).limit(2).lean();
  }

  findById(id) {
    return Site.findById(id).lean();
  }

  findActive() {
    return Site.find({ active: true }).sort({ slug: 1 }).lean();
  }

  findAll() {
    return Site.find().sort({ slug: 1 }).lean();
  }

  async create(data) {
    return (await Site.create(data)).toObject();
  }

  update(id, patch) {
    return Site.findByIdAndUpdate(
      id,
      { $set: patch },
      { returnDocument: 'after', runValidators: true },
    ).lean();
  }

  /** Anota que ese aviso del plan ya salió. Devuelve si todavía no había salido. */
  async takePlanNotice(id, key) {
    const r = await Site.updateOne(
      { _id: id, 'plan.until': { $exists: true }, 'plan.notices': { $ne: key } },
      { $push: { 'plan.notices': key } },
    );
    return r.modifiedCount === 1;
  }

  /** Borra un consultorio recién creado y todo lo suyo. Solo para un alta que quedó a medio hacer. */
  async discard(id) {
    for (const model of Object.values(mongoose.models)) {
      if (model.schema.path('site')) await model.collection.deleteMany({ site: id });
    }
    await Site.deleteOne({ _id: id });
  }

  /** Cambia la dirección y deja la anterior entre las viejas, en un solo paso. */
  rename(id, from, to) {
    return Site.findOneAndUpdate(
      { _id: id, slug: from },
      { $set: { slug: to }, $addToSet: { oldSlugs: from } },
      { returnDocument: 'after', runValidators: true },
    ).lean();
  }
}

export const siteDao = new SiteMongoDao();
