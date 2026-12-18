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
