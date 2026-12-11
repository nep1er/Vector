import { act, cleanup, render, screen } from '@testing-library/react';
import type { ComponentType, PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootstrap } from '../../src/bootstrap';
import { ApiError } from '../../../client/src/api';

const state = vi.hoisted(() => {
  const user = { id: 8, username: 'Tester', email: 'tester@example.test' };
  const auth = { user: null as typeof user | null, updateUser: vi.fn(), logout: vi.fn() };
  const status = { connection: 'online', syncedAt: null as number | null, storageError: false, revision: 0 };
  return {
    user, auth, status,
    install: vi.fn(),
    me: vi.fn(),
    location: { pathname: '/projects/4/todo/5', search: '?card=6' },
    desktop: {
      expiresAt: null as number | null,
      getStatus: () => status,
      subscribe: vi.fn(() => () => {}),
      rememberRoute: vi.fn(),
      markOffline: vi.fn(),
      restore: vi.fn(),
      restorePreferences: vi.fn(),
    },
  };
});

vi.mock('../../src/platform', () => ({ desktop: state.desktop }));
vi.mock('react-router-dom', () => ({ useLocation: () => state.location }));
vi.mock('../../../client/src/auth/AuthContext', () => ({ useAuth: () => state.auth }));
vi.mock('../../../client/src/platform/runtime', () => ({ installDesktopPlatform: state.install }));
vi.mock('../../../client/src/api', async importOriginal => {
  const { ApiError } = await importOriginal<typeof import('../../../client/src/api')>();
  return { ApiError, api: { auth: { me: state.me } } };
});

let Shell: ComponentType<PropsWithChildren>;
let onContextMenu: EventListener;

const dispatch = (name: string) => act(async () => { window.dispatchEvent(new Event(name)); });

beforeEach(async () => {
  vi.resetAllMocks();
  state.auth.user = null;
  state.desktop.expiresAt = null;
  Object.assign(state.status, { connection: 'online', syncedAt: null, storageError: false, revision: 0 });
  state.desktop.subscribe.mockImplementation(() => () => {});
  const listen = vi.spyOn(document, 'addEventListener');
  await bootstrap(Component => { Shell = Component!; });
  const registration = listen.mock.calls.find(([type]) => type === 'contextmenu');
  expect(registration).toBeDefined();
  onContextMenu = registration![1] as EventListener;
  listen.mockRestore();
});

afterEach(() => {
  cleanup();
  document.removeEventListener('contextmenu', onContextMenu);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('waits for session and preferences to load before rendering the shell', async () => {
  let releasePreferences!: () => void;
  state.desktop.restorePreferences.mockImplementationOnce(() => new Promise<void>(resolve => {
    releasePreferences = resolve;
  }));
  const mount = vi.fn();
  const listen = vi.spyOn(document, 'addEventListener');
  const started = bootstrap(mount);
  expect(state.install).toHaveBeenLastCalledWith(state.desktop);
  expect(state.desktop.restore).toHaveBeenCalled();
  expect(mount).not.toHaveBeenCalled();
  releasePreferences();
  await started;
  expect(mount).toHaveBeenCalledWith(Shell);
  for (const [type, listener] of listen.mock.calls) {
    if (type === 'contextmenu') document.removeEventListener(type, listener);
  }
});

it('allows the context menu on editable fields and selected text', () => {
  const view = render(<div><input aria-label="name" /><button>Open</button></div>);
  const input = view.getByRole('textbox');
  const button = view.getByRole('button');
  const menu = () => new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
  expect(input.dispatchEvent(menu())).toBe(true);
  expect(button.dispatchEvent(menu())).toBe(false);
  const selection = window.getSelection()!;
  vi.spyOn(selection, 'toString').mockReturnValue('Selected text');
  expect(button.dispatchEvent(menu())).toBe(true);
});

it('renders distinct messages for misconfiguration, outages and a failed local store', () => {
  state.status.connection = 'unconfigured';
  const view = render(<Shell><main>Vector</main></Shell>);
  expect(screen.getByText('Адрес API Vector не задан в этой сборке.')).toBeTruthy();
  state.status.connection = 'offline';
  state.status.storageError = true;
  view.rerender(<Shell><main>Vector</main></Shell>);
  expect(screen.getByText('Сервер Vector недоступен. Для входа требуется подключение.')).toBeTruthy();
  expect(screen.getByText('Локальное хранилище Vector недоступно.')).toBeTruthy();
  expect(screen.getByRole('main').textContent).toBe('Vector');
});

it('restores a signed-in user after a network interruption and detaches listeners on unmount', async () => {
  state.auth.user = state.user;
  state.status.connection = 'offline';
  state.status.syncedAt = 1_800_000_000;
  state.me.mockResolvedValue(state.user);
  const view = render(<Shell><main>Vector</main></Shell>);
  await act(async () => {});
  expect(screen.getByText(/Офлайн-просмотр · Последняя синхронизация/)).toBeTruthy();
  expect(state.desktop.rememberRoute).toHaveBeenCalledWith('/projects/4/todo/5?card=6');
  expect(state.auth.updateUser).toHaveBeenCalledWith(state.user);
  await dispatch('offline');
  expect(state.desktop.markOffline).toHaveBeenCalledOnce();
  view.unmount();
  await dispatch('focus');
  expect(state.me).toHaveBeenCalledOnce();
});

it('deduplicates concurrent revalidation and logs out on account mismatch or denial', async () => {
  state.auth.user = state.user;
  state.status.connection = 'offline';
  let release!: (user: typeof state.user) => void;
  state.me.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  render(<Shell />);
  await dispatch('online');
  expect(state.me).toHaveBeenCalledOnce();
  await act(async () => { release({ ...state.user, id: 9 }); });
  expect(state.auth.logout).toHaveBeenCalledOnce();
  state.me.mockRejectedValueOnce(new ApiError(403, 'denied'));
  await dispatch('focus');
  expect(state.auth.logout).toHaveBeenCalledTimes(2);
  state.me.mockRejectedValueOnce(new ApiError(503, 'unavailable'));
  await dispatch('focus');
  expect(state.auth.logout).toHaveBeenCalledTimes(2);
});

it('logs out when the offline token expires while the window remains open', async () => {
  state.auth.user = state.user;
  vi.useFakeTimers();
  const deadline = Math.floor(Date.now() / 1000) + 2;
  state.desktop.expiresAt = deadline;
  render(<Shell />);
  await act(async () => { await vi.advanceTimersByTimeAsync(deadline * 1000 - Date.now()); });
  expect(state.auth.logout).toHaveBeenCalledOnce();
  expect(state.me).not.toHaveBeenCalled();
});
