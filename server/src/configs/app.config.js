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
  // Nombre de la base dentro del cluster (pisa el de la cadena): turnero-onzari-dev o turnero-onzari.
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
  MAIL_FROM: z.string().default('Punto Almagro <avisos@entreturno.com.ar>'),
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
  return {
    ...env,
    isProd: env.NODE_ENV === 'production',
    isTest: env.NODE_ENV === 'test',
    features: {
      mercadoPago: Boolean(env.MP_ACCESS_TOKEN),
      mpOAuth: someOAuth && !missing.length,
      r2: Boolean(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET),
      resend: Boolean(env.RESEND_API_KEY),
    },
  };
}
