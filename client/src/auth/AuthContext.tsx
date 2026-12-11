import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, setUnauthorizedHandler, tokenStorage } from '../api';
import { desktopPlatform } from '../platform/runtime';
import type { User } from '../types';

interface AuthState {
  user: User | null;
  /** true, пока при запуске сайта проверяется сохранённый токен */
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Обновить данные пользователя после правки профиля */
  updateUser: (patch: Partial<User>) => void;
}

const AuthContext = createContext<AuthState | null>(null);

async function loadDesktopSession(token: string): Promise<User> {
  try {
    const profile = await api.auth.me();
    await desktopPlatform?.persistSession(token, profile);
    return profile;
  } catch (error) {
    if (tokenStorage.get() === token) await tokenStorage.clear();
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => desktopPlatform?.restoredUser ?? null);
  const [loading, setLoading] = useState(!desktopPlatform);

  const clearSession = useCallback(() => {
    void tokenStorage.clear();
    setUser(null);
  }, []);

  const logout = useCallback(async () => {
    if (!desktopPlatform) await api.auth.logout();
    clearSession();
  }, [clearSession]);

  // Cookie недоступна коду страницы. Наличие сессии проверяет сервер.
  useEffect(() => {
    if (desktopPlatform) return;
    let active = true;
    void tokenStorage.clear();
    api.auth
      .me()
      .then((profile) => { if (active) setUser(profile); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  // Если любой запрос вернёт 401 — выходим из аккаунта.
  useEffect(() => {
    setUnauthorizedHandler(clearSession);
    return () => setUnauthorizedHandler(null);
  }, [clearSession]);

  const acceptSession = useCallback(async (res: Awaited<ReturnType<typeof api.auth.login>>) => {
    if (!desktopPlatform) {
      setUser(res.user);
      return;
    }
    if (!res.token) throw new Error('Сервер не вернул токен для приложения');
    tokenStorage.set(res.token);
    setUser(await loadDesktopSession(res.token));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    await acceptSession(await api.auth.login(email, password));
  }, [acceptSession]);

  const register = useCallback(async (username: string, email: string, password: string) => {
    await acceptSession(await api.auth.register(username, email, password));
  }, [acceptSession]);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, register, logout, updateUser }),
    [user, loading, login, register, logout, updateUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth нужно использовать внутри <AuthProvider>');
  return ctx;
}
