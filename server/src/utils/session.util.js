import jwt from 'jsonwebtoken';

export const SESSION_COOKIE = 'entreturno_session';
const SESSION_DAYS = 7;

export function signSession(env, user) {
  // La sesión es de un consultorio (site): en la dirección de otro no vale.
  const payload = { sub: String(user._id), v: user.tokenVersion ?? 0, site: String(user.site) };
  return jwt.sign(payload, env.JWT_SECRET, {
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

/** Un pase para entrar a una página desde otra dirección (la cookie es de cada dirección). Dura poco y no sirve como sesión. */
const ENTRY = { audience: 'entrada', algorithm: 'HS256', expiresIn: '10m' };
export const signEntry = (env, user) =>
  jwt.sign(
    { sub: String(user._id), site: String(user.site), version: user.tokenVersion ?? 0 },
    env.JWT_SECRET,
    ENTRY,
  );

export function readEntry(env, pass) {
  try {
    return jwt.verify(pass, env.JWT_SECRET, { algorithms: ['HS256'], audience: ENTRY.audience });
  } catch {
    return null;
  }
}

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
