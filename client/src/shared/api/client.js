/*
 * Cliente de la API. Manda la cookie de sesión (credentials: 'include') y convierte los errores
 * de la API ({ error: { code, message } }) en ApiError, con un mensaje listo para mostrar.
 */
import { currentPreview } from '../preview.js';

const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * Cuántas veces cambió la llave de la sesión (la cookie) con la página abierta: pasa al elegir otra contraseña, acá o en otra
 * pestaña (useSession.js). Lo que ya había salido con la de antes vuelve con un 401, que no es una sesión vencida.
 */
let key = 0;
export const sessionKeyChanged = () => {
  key += 1;
};

async function request(method, path, opts = {}) {
  const { body, query, form, signal, blob = false } = opts;
  const sentWith = key;
  const qs = query
    ? '?' +
      new URLSearchParams(
        Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''),
      ).toString()
    : '';
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const preview = currentPreview();
  if (preview) headers['X-Vista'] = preview;
  let res;
  try {
    res = await fetch(BASE + path + (qs === '?' ? '' : qs), {
      method,
      credentials: 'include',
      signal,
      headers,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK', 'No pudimos conectarnos. Revisá tu conexión y probá de nuevo.');
  }
  if (res.status === 401 && sentWith !== key) return request(method, path, opts); // con la de ahora
  if (res.status === 204) return null;
  if (res.ok && blob) return res.blob();
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiError(
      res.status,
      e?.code ?? 'ERROR',
      e?.message ?? 'Ocurrió un error inesperado. Probá de nuevo.',
      e?.details,
    );
  }
  return data;
}

export const api = {
  get: (path, opts) => request('GET', path, opts),
  blob: (path, opts) => request('GET', path, { ...opts, blob: true }),
  post: (path, body, opts) => request('POST', path, { ...opts, body }),
  patch: (path, body, opts) => request('PATCH', path, { ...opts, body }),
  delete: (path, opts) => request('DELETE', path, opts),
  /** multipart/form-data (por ejemplo, una foto). */
  upload: (path, form, opts) => request('POST', path, { ...opts, form }),
  /** URL absoluta de un recurso de la API (para <img src> o links). */
  url: (path) => BASE + path,
};
