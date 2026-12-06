import { Fragment, useEffect, useSyncExternalStore } from 'react';
import type { ComponentType, PropsWithChildren } from 'react';
import { useLocation } from 'react-router-dom';
import { api, ApiError } from '../../client/src/api';
import { useAuth } from '../../client/src/auth/AuthContext';
import { installDesktopPlatform } from '../../client/src/platform/runtime';
import { desktop } from './platform';
import './desktop.css';

function Shell({ children }: PropsWithChildren) {
  const { user, logout, updateUser } = useAuth();
  const { pathname, search } = useLocation();
  const { connection, syncedAt, storageError, revision } =
    useSyncExternalStore(desktop.subscribe, desktop.getStatus);
  const userId = user?.id;

  useEffect(() => {
    if (userId) desktop.rememberRoute(pathname + search);
  }, [pathname, search, userId]);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let checking = false;
    const markOffline = () => desktop.markOffline();
    const verify = async () => {
      if (checking || !active) return;
      if (desktop.expiresAt !== null && desktop.expiresAt * 1000 <= Date.now()) {
        logout();
        return;
      }
      if (desktop.getStatus().connection !== 'offline') return;
      checking = true;
      try {
        const profile = await api.auth.me();
        if (active && profile.id === userId) updateUser(profile);
        else if (active) logout();
      } catch (error) {
        if (active && error instanceof ApiError && [403, 404].includes(error.status)) logout();
      } finally {
        checking = false;
      }
    };
    void verify();
    const timer = window.setInterval(verify, 15_000);
    const expiry = desktop.expiresAt && window.setTimeout(verify, Math.max(0, desktop.expiresAt * 1000 - Date.now()));
    window.addEventListener('online', verify);
    window.addEventListener('offline', markOffline);
    window.addEventListener('focus', verify);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (expiry) window.clearTimeout(expiry);
      window.removeEventListener('online', verify);
      window.removeEventListener('offline', markOffline);
      window.removeEventListener('focus', verify);
    };
  }, [logout, updateUser, userId]);

  const time = syncedAt ? new Date(syncedAt * 1000).toLocaleString('ru-RU') : null;
  return (
    <div className="vector-desktop">
      {connection !== 'online' && (
        <div className="vector-desktop-status" role="status">
          {connection === 'unconfigured' ? 'Адрес API Vector не задан в этой сборке.' :
            user ? `Офлайн-просмотр${time ? ` · Последняя синхронизация ${time}` : ''}` :
              'Сервер Vector недоступен. Для входа требуется подключение.'}
        </div>
      )}
      {storageError && (
        <div className="vector-desktop-status" role="status">Локальное хранилище Vector недоступно.</div>
      )}
      <div className="vector-desktop-body">
        <Fragment key={revision}>{children}</Fragment>
      </div>
    </div>
  );
}

export async function bootstrap(render: (Shell?: ComponentType<PropsWithChildren>) => void): Promise<void> {
  installDesktopPlatform(desktop);
  document.addEventListener('contextmenu', (event) => {
    const editable = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]');
    if (!editable && !window.getSelection()?.toString()) event.preventDefault();
  });
  await Promise.all([desktop.restore(), desktop.restorePreferences()]);
  render(Shell);
}
