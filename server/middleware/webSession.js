const cookieName = 'vector_session';
export const SESSION_LIFETIME_SECONDS = 6 * 60 * 60;

function options() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api',
  };
}

export const isWebSession = (req) => req.headers['x-vector-session'] === 'web';

export function readWebSession(req) {
  return req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
}

export function setWebSession(res, token) {
  res.cookie(cookieName, token, { ...options(), maxAge: SESSION_LIFETIME_SECONDS * 1000 });
}

export function clearWebSession(res) {
  res.clearCookie(cookieName, options());
}

export function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret?.trim()) throw new Error('JWT_SECRET is required');
  return secret;
}
