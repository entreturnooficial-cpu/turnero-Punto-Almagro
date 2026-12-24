import { z } from 'zod';
import { parseKey } from '../utils/crypto.util.js';

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string({ error: 'Falta MONGODB_URI (cadena de conexión de MongoDB Atlas).' }).min(1),
  // Nombre de la base dentro del cluster (pisa el de la cadena): turnero-onzari-dev en la compu,
  // entreturno-boxes en producción.
  MONGODB_DB: optional,
  JWT_SECRET: z
    .string({ error: 'Falta JWT_SECRET.' })
    .min(32, 'JWT_SECRET tiene que tener al menos 32 caracteres.'),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  // 'lax' si front y API comparten dominio; 'none' si están en dominios distintos (exige HTTPS).
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  PUBLIC_API_URL: optional,
  MP_ACCESS_TOKEN: optional,
  MP_WEBHOOK_SECRET: optional,
  // Aplicación de Mercado Pago para que la administradora conecte SU cuenta (OAuth).
  MP_CLIENT_ID: optional,
  MP_CLIENT_SECRET: optional,
  // Llave para cifrar en la base los pases de la cuenta conectada (32 bytes en base64 o hexadecimal).
  MP_TOKEN_KEY: optional,
  // Opcional: a dónde vuelve Mercado Pago después de autorizar (por defecto, la API + /api/payments/mp/oauth/callback).
  MP_REDIRECT_URI: optional,
  // Facturación con ARCA: apagado (por defecto), prueba (homologación) o real.
  ARCA_MODE: z.enum(['apagado', 'prueba', 'real']).default('apagado'),
  ARCA_CERT: optional, // certificado real de Entreturno (PEM o base64)
  ARCA_KEY: optional,
  ARCA_TEST_CERT: optional, // certificado de homologación
  ARCA_TEST_KEY: optional,
  ARCA_TEST_CUIT: optional, // en prueba se factura con la CUIT autorizada en el WSASS
  ARCA_TEST_POINT_OF_SALE: optional,
  // Copias de seguridad: llaves públicas (PEM o base64, separadas por coma) y mail para avisar si fallan.
  BACKUP_PUBLIC_KEYS: optional,
  SUPPORT_EMAIL: optional,
  R2_ACCOUNT_ID: optional,
  R2_ACCESS_KEY_ID: optional,
  R2_SECRET_ACCESS_KEY: optional,
  R2_BUCKET: optional,
  RESEND_API_KEY: optional,
  // De acá sale la DIRECCIÓN desde la que se mandan los mails; el nombre visible es el de cada consultorio.
  MAIL_FROM: z.string().default('Entreturno <avisos@entreturno.com.ar>'),
  // --- Consultorios ---
  // Cada consultorio entra por <dirección>.<SITE_DOMAIN> (por ejemplo, puntoalmagro.entreturno.com.ar).
  SITE_DOMAIN: optional,
  // Cómo se escriben esas direcciones en los enlaces de los mails y las vueltas de Mercado Pago ({slug} se
  // reemplaza). Por defecto https://{slug}.<SITE_DOMAIN>; sin SITE_DOMAIN, CLIENT_URL (un consultorio, en la compu).
  SITE_URL: optional,
  // El consultorio de las direcciones que no nombran a ninguno (localhost, la de prueba del hosting).
  DEFAULT_SITE: optional,
  // --- Alta y prueba gratis (/alta) ---
  // A qué mail se le avisa cuando alguien se anota o se le termina la prueba. Sin esto, no se puede anotar nadie.
  SIGNUP_OWNER: optional,
  // Dónde está la Agenda (https://agenda.entreturno.com.ar): comparte el dominio, así que se le pregunta si una dirección está libre.
  AGENDA_URL: optional,
  // Con esto, la API solo atiende lo que le pasa el proxy de la página, que manda este mismo secreto.
  PROXY_SECRET: optional,
});

/** Lee y valida las variables de entorno. Corta el arranque con un mensaje claro si falta algo. */
export function loadEnv(source = process.env) {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuración inválida:\n${lines.join('\n')}`);
  }
  const env = parsed.data;
  const oauthVars = {
    MP_CLIENT_ID: env.MP_CLIENT_ID,
    MP_CLIENT_SECRET: env.MP_CLIENT_SECRET,
    MP_TOKEN_KEY: env.MP_TOKEN_KEY,
  };
  const someOAuth = Boolean(env.MP_CLIENT_ID || env.MP_CLIENT_SECRET);
  const missing = Object.entries(oauthVars)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (someOAuth && missing.length) {
    throw new Error(`Configuración inválida:\n  - Para conectar Mercado Pago faltan: ${missing.join(', ')}.`);
  }
  if (env.MP_TOKEN_KEY && !parseKey(env.MP_TOKEN_KEY)) {
    throw new Error(
      'Configuración inválida:\n  - MP_TOKEN_KEY tiene que ser una llave de 32 bytes (base64 o 64 caracteres hexadecimales).',
    );
  }
  const siteDomain = env.SITE_DOMAIN?.toLowerCase().replace(/^\.+|\.+$/g, '') || undefined;
  const defaultSite = env.DEFAULT_SITE?.toLowerCase();
  if (env.NODE_ENV === 'production' && !siteDomain && !defaultSite) {
    throw new Error(
      'Configuración inválida:\n  - Falta SITE_DOMAIN (por ejemplo entreturno.com.ar): sin eso no se sabe de qué consultorio es cada dirección.',
    );
  }
  if (env.PROXY_SECRET && env.PROXY_SECRET.length < 32) {
    throw new Error('Configuración inválida:\n  - PROXY_SECRET tiene que tener al menos 32 caracteres.');
  }
  if (env.SITE_URL && siteDomain && !env.SITE_URL.includes('{slug}')) {
    throw new Error(
      'Configuración inválida:\n  - SITE_URL tiene que decir dónde va la dirección de cada consultorio, con {slug} (por ejemplo https://{slug}.entreturno.com.ar).',
    );
  }
  const isProd = env.NODE_ENV === 'production';
  // Con varios consultorios, la dirección por la que se entró la cuenta el proxy de la página: sin el secreto,
  // cualquiera podría decir que entró por otra, y todos los pedidos parecerían venir de la misma IP (la de
  // Cloudflare), así que el límite de intentos de login frenaría a todos juntos.
  if (isProd && siteDomain && !env.PROXY_SECRET) {
    throw new Error(
      'Configuración inválida:\n  - Falta PROXY_SECRET: con varios consultorios (SITE_DOMAIN), la API solo le cree al proxy de la página. El mismo secreto va en Cloudflare Pages.',
    );
  }
  const publicApiUrl = env.PUBLIC_API_URL?.replace(/\/+$/, '') || undefined;
  if (isProd && (someOAuth || env.MP_ACCESS_TOKEN) && !publicApiUrl) {
    throw new Error(
      'Configuración inválida:\n  - Falta PUBLIC_API_URL (la dirección del servidor, https://…): sin eso Mercado Pago no puede volver después de conectar la cuenta ni avisar los pagos.',
    );
  }
  if (isProd && publicApiUrl && !publicApiUrl.startsWith('https://')) {
    throw new Error('Configuración inválida:\n  - PUBLIC_API_URL tiene que empezar con https://.');
  }
  return {
    ...env,
    PUBLIC_API_URL: publicApiUrl,
    AGENDA_URL: env.AGENDA_URL?.replace(/\/+$/, ''),
    SITE_DOMAIN: siteDomain,
    DEFAULT_SITE: defaultSite,
    SITE_URL: (env.SITE_URL ?? (siteDomain ? `https://{slug}.${siteDomain}` : env.CLIENT_URL)).replace(
      /\/+$/,
      '',
    ),
    isProd,
    isTest: env.NODE_ENV === 'test',
    features: {
      mercadoPago: Boolean(env.MP_ACCESS_TOKEN),
      mpOAuth: someOAuth && !missing.length,
      r2: Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET),
      resend: Boolean(env.RESEND_API_KEY),
    },
  };
}

/**
 * Lo que falta para trabajar de verdad. El servidor arranca igual (así se puede prender por partes), pero en
 * producción lo muestra al arrancar, para que se vea en el registro del servicio. Recibe lo que devuelve loadEnv.
 */
export function productionWarnings(env) {
  const faltan = [];
  if (!env.features.mpOAuth) {
    faltan.push(
      'Mercado Pago: faltan MP_CLIENT_ID, MP_CLIENT_SECRET y MP_TOKEN_KEY. Sin eso nadie puede pagar, así que no se puede reservar.',
    );
  } else if (!env.MP_WEBHOOK_SECRET) {
    faltan.push(
      'Mercado Pago: falta MP_WEBHOOK_SECRET. Sin eso no se comprueba que los avisos vengan de Mercado Pago.',
    );
  }
  if (env.MP_ACCESS_TOKEN && env.SITE_DOMAIN) {
    faltan.push(
      'Mercado Pago: está puesto MP_ACCESS_TOKEN. Con varios consultorios, lo que cobre uno que no conectó su cuenta iría a esa: sacalo.',
    );
  }
  if (!env.features.resend)
    faltan.push('Mails: falta RESEND_API_KEY. Los mails no salen: solo quedan en el registro.');
  if (!env.features.r2) {
    faltan.push(
      'Archivos: faltan R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY y R2_BUCKET. Las fotos y las copias quedan en el disco del servidor, que se borra en cada publicación.',
    );
  }
  if (!env.BACKUP_PUBLIC_KEYS)
    faltan.push('Copia diaria: falta BACKUP_PUBLIC_KEYS. No se hace la copia de seguridad.');
  else if (!env.SUPPORT_EMAIL)
    faltan.push('Copia diaria: falta SUPPORT_EMAIL. Si una copia falla, no se avisa a nadie.');
  return faltan;
}
