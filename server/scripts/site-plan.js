/*
 * El plan de un consultorio: hasta cuándo tiene cubierta la página. Mientras no se pague solo, se anota a mano.
 *   npm run site:plan -w server -- <dirección>                       muestra cómo está
 *   npm run site:plan -w server -- <dirección> --pago 2027-01-31     pagó: cubierto hasta ese día, incluido
 *   npm run site:plan -w server -- <dirección> --prueba 2026-12-30   le da más días de prueba
 *   npm run site:plan -w server -- <dirección> --sin-cargo           no se le cobra ni se le termina
 * Usa MONGODB_URI y MONGODB_DB de las variables de entorno (en el hosting, o un .env).
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '../src/configs/app.config.js';
import { connectDb, disconnectDb, initModels } from '../src/db/index.js';
import { createSitesService } from '../src/services/sites.service.js';
import { resolveDatabase } from '../src/utils/database-name.util.js';
import { createLogger } from '../src/utils/logger.util.js';
import { planState } from '../src/utils/plan.util.js';
import { isValidDate, localNow } from '../src/utils/time.util.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { pago: { type: 'string' }, prueba: { type: 'string' }, 'sin-cargo': { type: 'boolean' } },
});
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const [slug] = positionals;
if (!slug) fail('Falta la dirección del consultorio (por ejemplo: consultorio-sur).');
const until = values.pago ?? values.prueba;
if (until && !isValidDate(until)) fail('La fecha va como AAAA-MM-DD, por ejemplo 2027-01-31.');

const env = loadEnv();
const db = resolveDatabase(env);
if (db.error) fail(db.error);
await connectDb(env.MONGODB_URI, db.name);
await initModels();
const sites = createSitesService({ env, logger: createLogger(env) });
let site = await sites.findBySlug(slug);
if (!site) {
  await disconnectDb();
  fail(`Ningún consultorio tiene la dirección "${slug}".`);
}
if (values['sin-cargo']) site = await sites.setPlan(site, null);
else if (until) site = await sites.setPlan(site, { until, paid: Boolean(values.pago) });
const { state, until: last } = planState(site.plan, localNow().date);
console.log(`${site.name} (${sites.urlOf(site)}): ${state}${last ? `, hasta el ${last}` : ''}`);
await disconnectDb();
