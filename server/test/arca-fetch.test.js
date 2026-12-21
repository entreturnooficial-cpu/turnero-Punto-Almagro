import http from 'node:http';
import tls from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { ARCA_CIPHERS, createArcaFetch } from '../src/adapters/arca-fetch.js';

// Un servidor HTTP local hace de ARCA. En producción el pedido va por HTTPS, con los cifrados de ARCA_CIPHERS.
let server;
afterEach(
  () =>
    new Promise((resolve) => {
      if (!server) return resolve();
      server.closeAllConnections();
      server.close(() => resolve());
      server = null;
    }),
);
function arcaLocal(handler) {
  return new Promise((resolve) => {
    server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}/ws`));
  });
}
const fetchLocal = (o = {}) => createArcaFetch({ request: http.request, ...o });

describe('conexión con ARCA (arcaFetch)', () => {
  it('manda el pedido SOAP y devuelve lo que usa el adaptador', async () => {
    let recibido;
    const url = await arcaLocal((req, res) => {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        recibido = { method: req.method, headers: req.headers, body };
        res.writeHead(200, { 'Content-Type': 'text/xml' });
        res.end('<ok>ñ</ok>');
      });
    });
    const r = await fetchLocal()(url, {
      method: 'POST',
      headers: { SOAPAction: 'accion', 'Content-Type': 'text/xml; charset=utf-8' },
      body: '<pedido>á</pedido>',
    });
    expect(recibido).toMatchObject({ method: 'POST', body: '<pedido>á</pedido>' });
    expect(recibido.headers['content-length']).toBe(String(Buffer.byteLength('<pedido>á</pedido>')));
    expect(recibido.headers.soapaction).toBe('accion');
    expect(r).toMatchObject({ ok: true, status: 200 });
    expect(r.headers.get('Content-Type')).toBe('text/xml');
    expect(r.headers.get('x-no-esta')).toBeNull();
    expect(await r.text()).toBe('<ok>ñ</ok>');
  });

  it('un error del servidor no es ok, pero se lee igual (el adaptador busca el motivo adentro)', async () => {
    const url = await arcaLocal((req, res) => {
      res.writeHead(500);
      res.end('<soap:Fault/>');
    });
    const r = await fetchLocal()(url, { method: 'POST', body: 'x' });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(await r.text()).toBe('<soap:Fault/>');
  });

  it('corta una respuesta demasiado grande', async () => {
    const url = await arcaLocal((req, res) => res.end('x'.repeat(100)));
    await expect(fetchLocal({ maxBytes: 10 })(url, { method: 'POST', body: 'x' })).rejects.toThrow(
      'demasiado grande',
    );
  });

  it('avisa si ARCA corta la respuesta a la mitad', async () => {
    const url = await arcaLocal((req, res) => {
      res.writeHead(200, { 'Content-Length': 100 });
      res.write('<a>');
      setTimeout(() => res.socket.destroy(), 20);
    });
    await expect(fetchLocal()(url, { method: 'POST', body: 'x' })).rejects.toThrow();
  });

  it('si ARCA no contesta a tiempo, el error dice que se terminó el tiempo', async () => {
    const url = await arcaLocal(() => {}); // nunca contesta
    await expect(
      fetchLocal()(url, { method: 'POST', body: 'x', signal: AbortSignal.timeout(50) }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('pide sin cifrados DHE y sin bajar el nivel de seguridad ni dejar de verificar el certificado', async () => {
    let opciones;
    const url = await arcaLocal((req, res) => res.end('ok'));
    const request = (u, o, cb) => {
      opciones = o;
      return http.request(u, o, cb);
    };
    await createArcaFetch({ request })(url, { method: 'POST', body: 'x' });
    expect(ARCA_CIPHERS).toBe(`${tls.DEFAULT_CIPHERS}:!kDHE`);
    expect(opciones.ciphers).toBe(ARCA_CIPHERS);
    expect(opciones.ciphers).not.toMatch(/SECLEVEL/);
    expect(Object.hasOwn(opciones, 'rejectUnauthorized')).toBe(false);
  });
});
