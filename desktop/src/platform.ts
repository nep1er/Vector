import { invoke } from '@tauri-apps/api/core';
import { ApiError } from '../../client/src/api';
import type { User } from '../../client/src/types';
import { cacheable, restorableRoute, unavailable } from './policy.mts';

const apiOrigin = import.meta.env.VITE_API_URL ?? '';
const android = import.meta.env.VITE_VECTOR_PLATFORM === 'android';
const profilePath = '/api/auth/me';
const routePath = '@route';

interface Session {
  id: string;
  token: string;
  user: User;
  expiresAt: number;
}

interface Restored {
  session: Session;
  route: string | null;
  syncedAt: number | null;
}

interface Started {
  id: string | null;
  expiresAt: number;
}

interface Snapshot<T> {
  data: T;
  syncedAt: number;
}

type Connection = 'online' | 'offline' | 'unconfigured';
interface Status {
  connection: Connection;
  syncedAt: number | null;
  storageError: boolean;
  revision: number;
}

class Platform {
  token: string | null = null;
  restoredUser: User | null = null;
  expiresAt: number | null = null;
  private sessionId: string | null = null;
  private route: string | null = null;
  private preferences: Record<string, string> = {};
  private preferenceWrites = Promise.resolve();
  private cacheGeneration = 0;
  private sessionWrites = Promise.resolve();
  private snapshotWrites = Promise.resolve();
  private status: Status = {
    connection: apiOrigin ? 'online' : 'unconfigured',
    syncedAt: null, storageError: false, revision: 0,
  };
  private listeners = new Set<() => void>();

  getStatus = () => this.status;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private update(patch: Partial<Status>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener();
  }

  private warnStorage(): void {
    if (!this.status.storageError) this.update({ storageError: true });
  }

  async restorePreferences(): Promise<void> {
    try {
      this.preferences = await invoke<Record<string, string>>('read_preferences');
    } catch {
      this.warnStorage();
    }
  }

  readPreference(name: string): string | null {
    return this.preferences[name] ?? null;
  }

  writePreference(name: string, value: string): void {
    this.preferences[name] = value;
    this.preferenceWrites = this.preferenceWrites.then(async () => {
      try {
        await invoke('write_preference', { name, value });
      } catch {
        this.warnStorage();
      }
    });
  }

  async restore(): Promise<void> {
    if (!apiOrigin) return;
    try {
      const restored = await invoke<Restored | null>('restore_session');
      if (!restored) return;
      const { session, syncedAt } = restored;
      this.sessionId = session.id;
      this.token = session.token;
      this.expiresAt = session.expiresAt;
      this.restoredUser = session.user;
      this.route = restorableRoute(restored.route);
      if (this.route) history.replaceState(null, '', '#' + this.route);
      this.update({ connection: 'offline', syncedAt });
    } catch {
      this.warnStorage();
    }
  }

  persistSession(token: string, user: User): Promise<void> {
    this.sessionWrites = this.sessionWrites.then(async () => {
      if (this.token !== token) return;
      try {
        const session = await invoke<Started>('store_session', { token, user });
        if (this.token !== token) return;
        this.sessionId = session.id;
        this.expiresAt = session.expiresAt;
        this.route = null;
        this.update({
          connection: 'online',
          storageError: !session.id,
          syncedAt: session.id ? Math.floor(Date.now() / 1000) : null,
        });
      } catch {
        this.warnStorage();
      }
    });
    return this.sessionWrites;
  }

  clearSession(): Promise<void> {
    this.restoredUser = null;
    this.sessionId = null;
    this.expiresAt = null;
    this.route = null;
    this.update({ syncedAt: null });
    this.sessionWrites = this.sessionWrites.then(async () => {
      try {
        await invoke('clear_session');
      } catch {
        this.warnStorage();
      }
    });
    return this.sessionWrites;
  }

  markOffline(): void {
    if (this.status.connection === 'online') this.update({ connection: 'offline' });
  }

  private markOnline(revalidate = true): void {
    if (this.status.connection !== 'offline') return;
    this.update({ connection: 'online', revision: this.status.revision + Number(revalidate) });
  }

  private assertToken(token: string | null): void {
    if (token !== this.token || (this.expiresAt !== null && this.expiresAt * 1000 <= Date.now())) {
      throw new ApiError(401, 'Сеанс завершён.');
    }
  }

  private queueSnapshot(command: 'write_snapshot' | 'purge_snapshots', id: string, args: Record<string, unknown>, synced = false): void {
    this.snapshotWrites = this.snapshotWrites.then(async () => {
      if (this.sessionId !== id) return;
      try {
        const saved = await invoke<boolean | null>(command, { id, ...args });
        if (saved && synced && this.sessionId === id) {
          this.update({ syncedAt: Math.floor(Date.now() / 1000) });
        }
      } catch {
        this.warnStorage();
      }
    });
  }

  rememberRoute(path: string): void {
    const route = restorableRoute(path);
    if (!this.sessionId || !route || route === this.route) return;
    this.route = route;
    this.queueSnapshot('write_snapshot', this.sessionId, { path: routePath, data: route });
  }

  async request<T>(method: string, path: string, token: string | null, execute: () => Promise<T>): Promise<T> {
    const id = this.sessionId;
    const cacheGeneration = this.cacheGeneration;
    const cache = Boolean(id && token && cacheable(method, path));
    const verify = path === profilePath;
    const offline = this.status.connection === 'offline';
    this.assertToken(token);
    if (!apiOrigin) throw new ApiError(0, 'Адрес API Vector не задан в этой сборке.');
    if (offline && token && method !== 'GET') {
      throw new ApiError(0, 'Для изменений требуется подключение к серверу Vector.');
    }

    const read = async () => {
      if (!id || !cache || verify) return null;
      try {
        return await invoke<Snapshot<T> | null>('read_snapshot', { id, path });
      } catch {
        this.warnStorage();
        return null;
      }
    };

    if (offline && token && !verify) {
      const saved = await read();
      this.assertToken(token);
      if (saved) return saved.data;
      throw new ApiError(0, 'На этом устройстве нет сохранённых данных для этого раздела.');
    }

    try {
      const data = await execute();
      this.assertToken(token);
      if (id && cacheGeneration === this.cacheGeneration && data !== null) {
        if (cache) {
          this.queueSnapshot('write_snapshot', id, { path, data }, true);
        } else if ((method === 'PATCH' && /^\/api\/auth\/profile\/(username|email|avatar)$/.test(path))
          || (method === 'POST' && path === '/api/auth/profile/avatar/upload')) {
          this.queueSnapshot('write_snapshot', id, { path: profilePath, data }, true);
        }
      }
      if (verify) this.markOnline();
      return data;
    } catch (error) {
      const status = error instanceof ApiError ? error.status : error instanceof DOMException ? 0 : -1;
      if (cache && id && (status === 403 || status === 404)) {
        this.cacheGeneration++;
        this.queueSnapshot('purge_snapshots', id, {});
      }
      if (token === this.token && unavailable(status)) {
        this.markOffline();
        const saved = await read();
        this.assertToken(token);
        if (saved) return saved.data;
      }
      throw error;
    }
  }

  async fetch(url: string, init?: RequestInit): Promise<Response> {
    const target = new URL(url, location.href);
    if (!apiOrigin || target.origin !== apiOrigin || !target.pathname.startsWith('/api/')) {
      throw new ApiError(0, 'Адрес API Vector не задан в этой сборке.');
    }
    const token = this.token;
    if (token && this.status.connection === 'offline' && init?.method && init.method !== 'GET') {
      throw new ApiError(0, 'Для изменений требуется подключение к серверу Vector.');
    }
    const file = init?.body instanceof Blob || url.endsWith('/download');
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(file ? 120_000 : 8_000),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    }).catch((error: unknown) => {
      if (token === this.token) this.markOffline();
      throw error;
    });
    // Login and registration must remain usable after the first connection failure.
    if (token === this.token) {
      if (unavailable(response.status)) this.markOffline();
      else if (!token && response.ok) this.markOnline(false);
    }
    return response;
  }

  async saveDownload(blob: Blob, fileName: string): Promise<void> {
    try {
      if (android) {
        const encoded = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(reader.error);
          reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
          reader.readAsDataURL(blob);
        });
        await invoke('save_download', { name: fileName, encoded });
      } else {
        await invoke('save_download', await blob.arrayBuffer(), {
          headers: { 'x-vector-file-name': encodeURIComponent(fileName) },
        });
      }
    } catch (error) {
      throw new Error(typeof error === 'string' ? error : 'Не удалось сохранить файл.');
    }
  }
}

export const desktop = new Platform();
