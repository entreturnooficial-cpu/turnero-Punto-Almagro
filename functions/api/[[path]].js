/*
 * Proxy de /api para Cloudflare Pages: le pasa cada pedido al servidor y le dice desde qué dirección se entró.
 * Así la página y la API se ven en la misma dirección (la de cada consultorio) y la sesión queda en esa dirección.
 *
 * Variables del proyecto de Pages (Settings → Variables and Secrets):
 *   API_ORIGIN    dónde está el servidor, por ejemplo https://entreturno-boxes.up.railway.app (sin barra final)
 *   PROXY_SECRET  el mismo secreto que tiene el servidor (PROXY_SECRET): con él, el servidor le cree a este proxy
 *
 * Lo que diga el navegador sobre estas tres cabeceras se pisa siempre: solo este proxy las puede poner.
 */
export async function onRequest({ request, env }) {
  if (!env.API_ORIGIN || !env.PROXY_SECRET) {
    return Response.json(
      {
        error: {
          code: 'PROXY_SIN_CONFIGURAR',
          message: 'La página todavía no está conectada con el servidor.',
        },
      },
      { status: 503 },
    );
  }
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.set('X-Site-Host', url.host);
  headers.set('X-Proxy-Secret', env.PROXY_SECRET);
  headers.set('X-Client-Ip', request.headers.get('CF-Connecting-IP') ?? '');
  headers.delete('host');

  const hasBody = !['GET', 'HEAD'].includes(request.method);
  let response;
  try {
    response = await fetch(env.API_ORIGIN.replace(/\/+$/, '') + url.pathname + url.search, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      ...(hasBody && { duplex: 'half' }),
      // Las vueltas (por ejemplo, la de Mercado Pago a Ajustes) las sigue el navegador, no este proxy.
      redirect: 'manual',
    });
  } catch {
    return Response.json(
      { error: { code: 'SERVIDOR_CAIDO', message: 'No pudimos conectarnos. Probá de nuevo en un momento.' } },
      { status: 502 },
    );
  }
  // Tal cual: estado, cabeceras (la cookie de la sesión incluida) y cuerpo.
  return new Response(response.body, { status: response.status, headers: response.headers });
}
