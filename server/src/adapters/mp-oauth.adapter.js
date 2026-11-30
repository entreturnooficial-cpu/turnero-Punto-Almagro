/*
 * Conectar la cuenta de Mercado Pago de la administradora (OAuth con PKCE). La dueña autoriza a la
 * aplicación desde Mercado Pago (no pasa ninguna clave) y la plata de las reservas entra en SU cuenta.
 *
 *   Autorizar: https://auth.mercadopago.com.ar/authorization?client_id&response_type=code&platform_id=mp
 *              &state&redirect_uri&code_challenge&code_challenge_method=S256   (el código dura 10 minutos)
 *   Pases:     POST https://api.mercadopago.com/oauth/token
 *              { client_id, client_secret, grant_type, code | refresh_token, redirect_uri, code_verifier }
 *              El pase dura 180 días; al renovarlo cambia también el de renovar.
 *   Quién es:  GET /users/me
 *
 * Los tests lo reemplazan por uno falso con la misma forma. Nunca pone un pase en un mensaje de error.
 */
const API = 'https://api.mercadopago.com';
// Con auth.mercadopago.com (sin país) aparece antes una pantalla para elegir el país.
const AUTHORIZE = 'https://auth.mercadopago.com.ar/authorization';

export class MpOAuthError extends Error {
  constructor(code, status) {
    super(`Mercado Pago respondió ${status}: ${code}`);
    this.name = 'MpOAuthError';
    this.code = code; // por ejemplo invalid_grant (el pase de renovar ya no sirve)
    this.status = status;
  }
}

export function createMpOAuthClient(env, fetchFn = fetch) {
  async function call(method, path, { body, token } = {}) {
    let res;
    try {
      res = await fetchFn(API + path, {
        method,
        headers: {
          Accept: 'application/json',
          ...(body && { 'Content-Type': 'application/json' }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw new MpOAuthError('sin_respuesta', 0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok)
      throw new MpOAuthError(String(data?.error ?? data?.message ?? 'error').slice(0, 60), res.status);
    return data;
  }

  const tokens = (j) => {
    if (!j?.access_token || !j?.refresh_token) throw new MpOAuthError('respuesta_incompleta', 200);
    return {
      accessToken: j.access_token,
      refreshToken: j.refresh_token,
      mpUserId: String(j.user_id ?? ''),
      liveMode: Boolean(j.live_mode),
      expiresIn: Number(j.expires_in) || 15552000,
    };
  };

  return {
    authorizeUrl({ state, challenge, redirectUri }) {
      const q = new URLSearchParams({
        client_id: env.MP_CLIENT_ID,
        response_type: 'code',
        platform_id: 'mp',
        state,
        redirect_uri: redirectUri,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      return `${AUTHORIZE}?${q}`;
    },
    async exchangeCode({ code, verifier, redirectUri }) {
      return tokens(
        await call('POST', '/oauth/token', {
          body: {
            client_id: env.MP_CLIENT_ID,
            client_secret: env.MP_CLIENT_SECRET,
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            code_verifier: verifier,
          },
        }),
      );
    },
    async refresh(refreshToken) {
      return tokens(
        await call('POST', '/oauth/token', {
          body: {
            client_id: env.MP_CLIENT_ID,
            client_secret: env.MP_CLIENT_SECRET,
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          },
        }),
      );
    },
    async whoAmI(accessToken) {
      const j = await call('GET', '/users/me', { token: accessToken });
      const person = [j?.first_name, j?.last_name].filter(Boolean).join(' ');
      return {
        mpUserId: String(j?.id ?? ''),
        name: String(person || j?.nickname || 'Cuenta de Mercado Pago').slice(0, 120),
        email: typeof j?.email === 'string' ? j.email.slice(0, 200) : '',
        siteId: String(j?.site_id ?? '').slice(0, 6),
      };
    },
  };
}
