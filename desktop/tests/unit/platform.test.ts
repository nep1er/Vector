import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const origin = 'https://vector.test';
const user = { id: 1, username: 'Tester', email: 'tester@example.test' };
const future = 1_900_000_000;
const path = '/api/projects';
const profile = '/api/auth/me';
const project = { id: 4, title: 'Vector' };
const token = 'session-token';
const id = 'session-id';
const syncedAt = 1_800_000_000;
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

let platform: typeof import('../../src/platform').desktop;
let ApiError: typeof import('../../../client/src/api').ApiError;

async function load(url = origin) {
  vi.resetModules();
  vi.stubEnv('VITE_API_URL', url);
  ({ desktop: platform } = await import('../../src/platform'));
  ({ ApiError } = await import('../../../client/src/api'));
}

async function restore({ route = '/projects/4/todo/5?card=6', expiresAt = future } = {}) {
  invoke.mockResolvedValueOnce({ session: { id, token, user, expiresAt }, route, syncedAt });
  await platform.restore();
}

async function signIn() {
  platform.token = token;
  invoke.mockResolvedValueOnce({ id, expiresAt: future });
  await platform.persistSession(token, user);
}

beforeEach(async () => {
  vi.restoreAllMocks();
  vi.spyOn(Date, 'now').mockReturnValue((syncedAt + 10) * 1000);
  invoke.mockReset().mockResolvedValue(true);
  history.replaceState(null, '', '/');
  await load();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('restores a persisted user, route, expiration and sync timestamp', async () => {
  const listener = vi.fn();
  const unsubscribe = platform.subscribe(listener);
  await restore();
  expect(platform.restoredUser).toEqual(user);
  expect(platform.token).toBe(token);
  expect(platform.expiresAt).toBe(future);
  expect(location.hash).toBe('#/projects/4/todo/5?card=6');
  expect(platform.getStatus()).toMatchObject({ connection: 'offline', syncedAt });
  expect(listener).toHaveBeenCalledOnce();
  unsubscribe();
  await platform.clearSession();
  expect(listener).toHaveBeenCalledOnce();
  expect(platform.restoredUser).toBeNull();
  expect(platform.expiresAt).toBeNull();
  expect(platform.getStatus().syncedAt).toBeNull();
  expect(invoke).toHaveBeenCalledWith('clear_session');
});

it('handles missing sessions, rejects unsupported routes and reports failure once', async () => {
  invoke.mockResolvedValueOnce(null);
  await platform.restore();
  expect(platform.getStatus().connection).toBe('online');
  await restore({ route: '//external.test/' });
  expect(location.hash).toBe('');
  const listener = vi.fn();
  platform.subscribe(listener);
  invoke.mockRejectedValue(new Error('disk'));
  await platform.restore();
  await platform.restorePreferences();
  expect(listener).toHaveBeenCalledOnce();
  expect(platform.getStatus().storageError).toBe(true);
});

it('does not open a session or make network requests when API address is absent', async () => {
  await load('');
  await platform.restore();
  expect(invoke).not.toHaveBeenCalled();
  const execute = vi.fn();
  await expect(platform.request('GET', path, null, execute)).rejects.toMatchObject({ status: 0 });
  await expect(platform.fetch(origin + path)).rejects.toMatchObject({ status: 0 });
  expect(execute).not.toHaveBeenCalled();
  expect(platform.getStatus().connection).toBe('unconfigured');
});

it('restores preferences and persists sequential writes, retaining the chosen value after a disk error', async () => {
  invoke.mockResolvedValueOnce({ vector_theme: 'dark' });
  await platform.restorePreferences();
  expect(platform.readPreference('missing')).toBeNull();
  expect(platform.readPreference('vector_theme')).toBe('dark');
  invoke.mockRejectedValueOnce(new Error('write failed'));
  platform.writePreference('vector_theme', 'light');
  platform.writePreference('vector_theme', 'system-dark');
  await flush();
  expect(invoke.mock.calls.slice(1)).toEqual([
    ['write_preference', { name: 'vector_theme', value: 'light' }],
    ['write_preference', { name: 'vector_theme', value: 'system-dark' }],
  ]);
  expect(platform.readPreference('vector_theme')).toBe('system-dark');
  expect(platform.getStatus().storageError).toBe(true);
});

it('reports when the OS cannot persist a login, while preserving the in-memory session expiry', async () => {
  platform.token = token;
  invoke.mockResolvedValueOnce({ id: null, expiresAt: future });
  await platform.persistSession(token, user);
  expect(platform.expiresAt).toBe(future);
  expect(platform.getStatus()).toMatchObject({ connection: 'online', storageError: true, syncedAt: null });
  invoke.mockRejectedValue(new Error('vault'));
  await platform.persistSession(token, user);
  await platform.clearSession();
  expect(platform.getStatus().storageError).toBe(true);
});

it('drops queued and in-flight writes for a superseded login', async () => {
  await platform.persistSession('old', user);
  expect(invoke).not.toHaveBeenCalled();
  platform.token = token;
  let resolveSave: ((value: { id: string; expiresAt: number }) => void) | undefined;
  invoke.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
  const save = platform.persistSession(token, user);
  await flush();
  expect(invoke).toHaveBeenCalledWith('store_session', { token, user });
  platform.token = 'new-token';
  resolveSave?.({ id, expiresAt: future });
  await save;
  expect(platform.expiresAt).toBeNull();
});

it('persists each eligible route once and ignores stale writes after logout', async () => {
  platform.rememberRoute('/profile');
  expect(invoke).not.toHaveBeenCalled();
  await signIn();
  platform.rememberRoute('/login');
  platform.rememberRoute('/projects/4/todo/5?card=6');
  platform.rememberRoute('/projects/4/todo/5?card=6');
  await flush();
  expect(invoke.mock.calls.slice(1)).toEqual([
    ['write_snapshot', { id, path: '@route', data: '/projects/4/todo/5?card=6' }],
  ]);
  platform.rememberRoute('/profile');
  await platform.clearSession();
  expect(invoke).not.toHaveBeenCalledWith('write_snapshot', { id, path: '@route', data: '/profile' });
});

describe('REST requests with offline snapshots', () => {
  it('uses the cached data offline and blocks mutations without calling the API', async () => {
    await restore();
    const execute = vi.fn();
    invoke.mockResolvedValueOnce({ data: [project], syncedAt });
    await expect(platform.request('GET', path, token, execute)).resolves.toEqual([project]);
    expect(invoke).toHaveBeenLastCalledWith('read_snapshot', { id, path });
    invoke.mockResolvedValueOnce(null);
    await expect(platform.request('GET', path, token, execute)).rejects.toMatchObject({ status: 0 });
    invoke.mockRejectedValueOnce(new Error('disk read'));
    await expect(platform.request('GET', path, token, execute)).rejects.toMatchObject({ status: 0 });
    expect(platform.getStatus().storageError).toBe(true);
    await expect(platform.request('PATCH', path, token, execute)).rejects.toMatchObject({ status: 0 });
    await expect(platform.request('GET', '/api/roles', token, execute)).rejects.toMatchObject({ status: 0 });
    expect(execute).not.toHaveBeenCalled();
  });

  it('revalidates the profile against the API, then saves data and updates the sync timestamp', async () => {
    await restore();
    const execute = vi.fn().mockResolvedValue(user);
    await expect(platform.request('GET', profile, token, execute)).resolves.toEqual(user);
    expect(execute).toHaveBeenCalledOnce();
    expect(platform.getStatus()).toMatchObject({ connection: 'online', revision: 1 });
    await platform.request('GET', path, token, async () => [project]);
    await platform.request('PATCH', '/api/auth/profile/username', token, async () => user);
    await platform.request('POST', '/api/auth/profile/avatar/upload', token, async () => user);
    await platform.request('GET', path, token, async () => null);
    await flush();
    expect(invoke.mock.calls.slice(1)).toEqual([
      ['write_snapshot', { id, path: profile, data: user }],
      ['write_snapshot', { id, path, data: [project] }],
      ['write_snapshot', { id, path: profile, data: user }],
      ['write_snapshot', { id, path: profile, data: user }],
    ]);
    expect(platform.getStatus().syncedAt).toBeGreaterThan(syncedAt);
  });

  it('falls back after an outage but never after a permission error, and drops prior pending results', async () => {
    await signIn();
    let resolveRead: ((value: unknown) => void) | undefined;
    const pending = platform.request('GET', path, token, () => new Promise(resolve => { resolveRead = resolve; }));
    await expect(platform.request('GET', path, token, async () => {
      throw new ApiError(403, 'denied');
    })).rejects.toMatchObject({ status: 403 });
    resolveRead?.([project]);
    await pending;
    await flush();
    expect(invoke.mock.calls.slice(1)).toEqual([['purge_snapshots', { id }]]);

    invoke.mockResolvedValueOnce({ data: [project], syncedAt });
    await expect(platform.request('GET', path, token, async () => {
      throw new ApiError(503, 'unavailable');
    })).resolves.toEqual([project]);
    expect(platform.getStatus().connection).toBe('offline');
    await expect(platform.request('GET', profile, token, async () => {
      throw new DOMException('timeout', 'TimeoutError');
    })).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(invoke).not.toHaveBeenCalledWith('read_snapshot', { id, path: profile });
  });

  it('does not return cached or fresh data after the token changes or the session expires', async () => {
    await restore({ expiresAt: 1 });
    const execute = vi.fn();
    await expect(platform.request('GET', path, token, execute)).rejects.toMatchObject({ status: 401 });
    expect(execute).not.toHaveBeenCalled();
    await restore();
    invoke.mockImplementationOnce(async () => {
      platform.token = 'rotated';
      return { data: [project], syncedAt };
    });
    await expect(platform.request('GET', path, token, execute)).rejects.toMatchObject({ status: 401 });
    expect(execute).not.toHaveBeenCalled();
    await signIn();
    await expect(platform.request('GET', path, token, async () => {
      platform.token = 'rotated';
      return [project];
    })).rejects.toMatchObject({ status: 401 });
  });

  it('preserves successful API results when writing a snapshot fails', async () => {
    await signIn();
    invoke.mockRejectedValueOnce(new Error('disk'));
    await expect(platform.request('GET', path, token, async () => [project])).resolves.toEqual([project]);
    await flush();
    expect(platform.getStatus().storageError).toBe(true);
  });
});

it('limits fetch to the API origin and selects timeouts for ordinary calls and files', async () => {
  const fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetch);
  const timeout = vi.spyOn(AbortSignal, 'timeout');
  for (const url of ['https://outside.test/api/projects', origin + '/not-api']) {
    await expect(platform.fetch(url)).rejects.toMatchObject({ status: 0 });
  }
  expect(fetch).not.toHaveBeenCalled();
  await platform.fetch(origin + path);
  expect(timeout).toHaveBeenLastCalledWith(8_000);
  await platform.fetch(origin + '/api/storage/files/3/download');
  expect(timeout).toHaveBeenLastCalledWith(120_000);
  await platform.fetch(origin + '/api/upload', { method: 'POST', body: new Blob(['x']) });
  expect(timeout).toHaveBeenLastCalledWith(120_000);
  expect(fetch).toHaveBeenLastCalledWith(origin + '/api/upload', expect.objectContaining({
    cache: 'no-store', credentials: 'omit', redirect: 'error', method: 'POST',
  }));
  platform.token = token;
  platform.markOffline();
  await expect(platform.fetch(origin + path, { method: 'PATCH' })).rejects.toMatchObject({ status: 0 });
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('tracks network errors and permits signed-out users to retry sign-in', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const endpoint = origin + '/api/auth/login';
  fetch.mockRejectedValueOnce(new TypeError('network'));
  await expect(platform.fetch(endpoint, { method: 'POST' })).rejects.toThrow('network');
  expect(platform.getStatus().connection).toBe('offline');
  fetch.mockResolvedValueOnce({ ok: true, status: 200 });
  await platform.fetch(endpoint, { method: 'POST' });
  expect(platform.getStatus()).toMatchObject({ connection: 'online', revision: 0 });
  fetch.mockResolvedValueOnce({ ok: false, status: 503 });
  await platform.fetch(endpoint, { method: 'POST' });
  expect(platform.getStatus().connection).toBe('offline');
});

it('passes bytes and an encoded name on Desktop, and base64 through Android IPC', async () => {
  const name = 'отчёт.txt';
  const bytes = new Uint8Array([0, 120, 255]);
  const blob = Object.assign(new Blob([bytes]), { arrayBuffer: async () => bytes.buffer });
  await platform.saveDownload(blob, name);
  if (import.meta.env.VITE_VECTOR_PLATFORM === 'android') {
    expect(invoke).toHaveBeenCalledWith('save_download', { name, encoded: 'AHj/' });
  } else {
    const [command, body, options] = invoke.mock.calls[0];
    expect(command).toBe('save_download');
    expect(new Uint8Array(body)).toEqual(bytes);
    expect(options).toEqual({ headers: { 'x-vector-file-name': encodeURIComponent(name) } });
  }
  invoke.mockRejectedValueOnce('permission denied').mockRejectedValueOnce(new Error('system'));
  await expect(platform.saveDownload(blob, name)).rejects.toThrow('permission denied');
  await expect(platform.saveDownload(blob, name)).rejects.toThrow('Не удалось сохранить файл.');
});
