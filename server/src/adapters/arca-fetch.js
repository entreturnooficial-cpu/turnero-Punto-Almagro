import https from 'node:https';
import tls from 'node:tls';

/**
 * El fetch con el que el servidor habla con ARCA (lo usa arca.adapter.js: ok, status, headers.get() y text()).
 *
 * El servidor de factura real de ARCA (servicios1.afip.gov.ar) ofrece Diffie-Hellman con una clave de 1024 bits y,
 * desde Node 24 (OpenSSL 3.5), la conexión se corta con «dh key too small». El facturador de Jarvis lo resuelve
 * bajando el nivel de seguridad de OpenSSL (@SECLEVEL=1); acá se sacan los cifrados DHE (!kDHE), como hace el lector
 * de páginas de Jarvis: no se baja ningún control y el certificado del servidor se verifica igual. Probado el
 * 21/12/2026 con Node 24.20 contra los 6 servidores de ARCA (acceso, factura y padrón; real y homologación): andan.
 */
export const ARCA_CIPHERS = `${tls.DEFAULT_CIPHERS}:!kDHE`;
const MAX_BYTES = 2_000_000; // una respuesta de ARCA pesa unos pocos kB

/** `request` y `maxBytes` se cambian solo en las pruebas. */
export function createArcaFetch({ request = https.request, maxBytes = MAX_BYTES } = {}) {
  return (url, { method = 'GET', headers = {}, body, signal } = {}) =>
    new Promise((resolve, reject) => {
      const payload = body == null ? null : Buffer.from(String(body), 'utf8');
      let settled = false;
      const settle = (fn, value) => {
        if (settled) return;
        settled = true;
        fn(value);
      };
      // Si se cortó por tiempo, que el error diga eso (TimeoutError), como con el fetch de Node.
      const fail = (e) => settle(reject, signal?.aborted && signal.reason ? signal.reason : e);
      const req = request(
        url,
        {
          method,
          headers: payload ? { ...headers, 'Content-Length': payload.length } : headers,
          ciphers: ARCA_CIPHERS,
          signal,
        },
        (res) => {
          const parts = [];
          let size = 0;
          res.on('data', (chunk) => {
            if (settled) return;
            size += chunk.length;
            if (size <= maxBytes) return void parts.push(chunk);
            fail(new Error('Respuesta demasiado grande'));
            // Sin error: si la respuesta ya había llegado entera, un error acá quedaría suelto y tiraría el servidor.
            req.destroy();
          });
          res.on('end', () => {
            if (settled) return;
            const text = Buffer.concat(parts).toString('utf8');
            settle(resolve, {
              ok: res.statusCode >= 200 && res.statusCode < 300,
              status: res.statusCode,
              headers: {
                get: (name) => {
                  const value = res.headers[String(name).toLowerCase()];
                  return value === undefined ? null : [].concat(value).join(', ');
                },
              },
              text: async () => text,
            });
          });
          res.on('error', fail);
          res.on('close', () => {
            if (!res.complete) fail(new Error('ARCA cortó la respuesta'));
          });
        },
      );
      req.on('error', fail);
      req.end(payload ?? undefined);
    });
}

export const arcaFetch = createArcaFetch();
