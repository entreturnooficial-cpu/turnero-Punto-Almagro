import mongoose from 'mongoose';
import { isUnscoped, requireSite } from '../../../utils/site-context.util.js';

/*
 * Separa los datos de cada consultorio. Un esquema con este plugin:
 *  - guarda en cada documento a qué consultorio pertenece (site);
 *  - solo lee, cuenta, cambia y borra documentos del consultorio en curso;
 *  - marca solo lo que crea con el consultorio en curso.
 * El consultorio en curso sale de utils/site-context.util.js. Si no hay ninguno, la operación falla.
 *
 * Con runUnscoped no se filtra nada: quien lo use tiene que saber lo que hace.
 * No pasan por acá las operaciones directas sobre la colección (Model.collection.…) ni bulkWrite:
 * no usarlas en modelos con datos de un consultorio (la copia de seguridad las usa a propósito).
 */
const QUERIES = [
  'countDocuments',
  'deleteMany',
  'deleteOne',
  'distinct',
  'find',
  'findOne',
  'findOneAndDelete',
  'findOneAndReplace',
  'findOneAndUpdate',
  'replaceOne',
  'updateMany',
  'updateOne',
];

const siteId = (modelName) => requireSite(`Usar ${modelName}`)._id;

export function siteScope(schema) {
  schema.add({
    site: { type: mongoose.Schema.Types.ObjectId, ref: 'Site', required: true, index: true },
  });

  // Toda consulta queda atada al consultorio en curso (un "site" puesto a mano en el filtro se pisa).
  // En un upsert, MongoDB copia los campos del filtro al documento nuevo: también queda marcado.
  schema.pre(QUERIES, function () {
    if (isUnscoped()) return;
    this.where({ site: siteId(this.model.modelName) });
  });

  schema.pre('aggregate', function () {
    if (isUnscoped()) return;
    this.pipeline().unshift({ $match: { site: siteId(this.model().modelName) } });
  });

  // Documentos nuevos (create, save): se marcan antes de validar, siempre con el consultorio en curso
  // (igual que en las consultas, un "site" puesto a mano se pisa). Uno que ya existía no cambia de consultorio.
  schema.pre('validate', function () {
    if (isUnscoped()) return;
    const id = siteId(this.constructor.modelName);
    if (this.isNew) this.site = id;
    else if (String(this.site) !== String(id)) {
      throw new Error(`Ese dato de ${this.constructor.modelName} es de otro consultorio.`);
    }
  });

  // Ojo: lo que llega acá son los objetos de quien llamó (a veces una lista fija que se usa de nuevo para
  // otro consultorio), así que se marca siempre, tengan o no un "site" de antes.
  schema.pre('insertMany', function (docs) {
    if (isUnscoped() || !Array.isArray(docs)) return;
    const id = siteId(this.modelName);
    for (const doc of docs) if (doc) doc.site = id;
  });
}
