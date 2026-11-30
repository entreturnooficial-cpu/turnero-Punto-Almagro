/*
 * La base de prueba y la de producción viven en el mismo cluster de Atlas: lo único que las
 * separa es el nombre. Estas reglas evitan usar la de producción por error desde una compu.
 *
 *   desarrollo  → MONGODB_DB=turnero-onzari-dev   (el nombre tiene que decir dev, test o prueba)
 *   producción  → MONGODB_DB=turnero-onzari       (NODE_ENV=production, en el hosting)
 */

/** El nombre de la base que viene en la cadena de conexión (lo que va después de la "/"), o null. */
export function dbNameFromUri(uri) {
  const rest = uri.replace(/^mongodb(\+srv)?:\/\//, '').split('?')[0];
  const hostsAndPath = rest.slice(rest.lastIndexOf('@') + 1); // sin usuario y contraseña
  const name = hostsAndPath.split('/')[1];
  return name ? decodeURIComponent(name) : null;
}

/** Una base "de prueba": su nombre dice dev, test o prueba (por ejemplo turnero-onzari-dev). */
export const isTestDbName = (name) => /(^|[-_.])(dev|test|prueba)([-_.]|$)/i.test(name ?? '');

/**
 * Qué base usar: MONGODB_DB si está, si no la de la cadena de conexión. Devuelve
 * { name } o { error } con un mensaje para mostrar al arrancar.
 */
export function resolveDatabase(env) {
  const name = env.MONGODB_DB ?? dbNameFromUri(env.MONGODB_URI);
  if (!name) {
    return {
      error: env.isProd
        ? 'Falta el nombre de la base: definí MONGODB_DB (por ejemplo turnero-onzari).'
        : 'Falta el nombre de la base: agregá MONGODB_DB=turnero-onzari-dev en server/.env.',
    };
  }
  if (!env.isProd && !isTestDbName(name)) {
    return {
      error:
        `Estás en desarrollo y la base "${name}" parece la de producción.\n` +
        'Usá una base de prueba: MONGODB_DB=turnero-onzari-dev en server/.env.',
    };
  }
  return { name };
}
