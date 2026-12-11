import jwt from 'jsonwebtoken';
import { isWebSession, jwtSecret, readWebSession, SESSION_LIFETIME_SECONDS } from './webSession.js';

/**
 * Middleware для проверки JWT-токена авторизации.
 * Ожидает заголовок вида: Authorization: Bearer <TOKEN>
 */
export const authMiddleware = (req, res, next) => {
  // Игнорируем OPTIONS-запросы от браузера (CORS preflight)
  if (req.method === 'OPTIONS') {
    return next();
  }

  const authHeader = req.headers.authorization;
  const cookie = authHeader ? undefined : readWebSession(req);
  if (!authHeader && !cookie) {
    return res.status(401).json({ message: 'Ошибка авторизации: Заголовок Authorization отсутствует' });
  }

  if (cookie && !['GET', 'HEAD'].includes(req.method) && !isWebSession(req)) {
    return res.status(403).json({ message: 'Запрос не подтверждён веб-клиентом' });
  }
  const token = cookie ?? /^Bearer\s+(\S+)$/i.exec(authHeader)?.[1];
  if (!token) {
    return res.status(401).json({ message: 'Ошибка авторизации: Токен не предоставлен' });
  }

  try {
    const user = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
    if (!Number.isInteger(user?.id) || typeof user.email !== 'string') throw new Error('Invalid session claims');
    req.user = user;
    next();
  } catch (error) {
    console.error('JWT Verification Error:', error.message);
    // 401 — токен недействителен или просрочен: клиент должен войти заново.
    // (403 теперь означает только «нет прав на действие»)
    return res.status(401).json({ message: 'Недействительный или просроченный токен авторизации' });
  }
};

/**
 * Вспомогательная функция для генерации JWT-токена
 */
export const generateToken = (id, email) => {
  return jwt.sign(
    { id, email },
    jwtSecret(),
    { expiresIn: SESSION_LIFETIME_SECONDS }
  );
};
