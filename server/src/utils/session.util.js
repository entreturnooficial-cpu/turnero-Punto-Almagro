import jwt from 'jsonwebtoken';

export const SESSION_COOKIE = 'onzari_session';
const SESSION_DAYS = 7;
const HALF_MS = (SESSION_DAYS * 24 * 60 * 60 * 1000) / 2;

export function signSession(env, user) {
  return jwt.sign({ sub: String(user._id), v: user.tokenVersion ?? 0 }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: `${SESSION_DAYS}d`,
  });
}

export function verifySession(env, token) {
  try {
    return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

/** ¿Le queda menos de la mitad? Se renueva mientras se usa: así no se corta justo en medio de algo. */
export const isAging = (payload) => payload.exp * 1000 - Date.now() < HALF_MS;

function cookieOptions(env) {
  return {
    httpOnly: true,
    secure: env.isProd || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
  };
}

export function setSessionCookie(res, env, user) {
  res.cookie(SESSION_COOKIE, signSession(env, user), {
    ...cookieOptions(env),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res, env) {
  res.clearCookie(SESSION_COOKIE, cookieOptions(env));
}
