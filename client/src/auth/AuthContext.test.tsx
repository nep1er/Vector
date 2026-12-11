// Система: сессия пользователя (AuthContext)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContext';
import { api, tokenStorage } from '../api';

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>();
  return {
    ...real,
    api: { ...real.api, auth: { login: vi.fn(), register: vi.fn(), me: vi.fn(), logout: vi.fn() } },
  };
});

const auth = api.auth as unknown as Record<'login' | 'register' | 'me', ReturnType<typeof vi.fn>>;
let ctx: ReturnType<typeof useAuth>;
function Probe() {
  ctx = useAuth();
  return <div data-testid="s">{ctx.loading ? 'loading' : ctx.user ? ctx.user.username : 'guest'}</div>;
}
const mount = () => render(<AuthProvider><Probe /></AuthProvider>);

beforeEach(() => {
  vi.resetAllMocks();
  auth.me.mockRejectedValue(new Error('Нет сессии'));
  vi.mocked(api.auth.logout).mockResolvedValue({ message: 'Выход выполнен' });
  tokenStorage.clear();
});

describe('AuthProvider', () => {
  it('без cookie сервер возвращает гостевой режим', async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId('s').textContent).toBe('guest'));
    expect(auth.me).toHaveBeenCalledOnce();
  });

  it('при старте узнаёт пользователя по cookie', async () => {
    auth.me.mockResolvedValue({ id: 1, username: 'anna' });
    mount();
    expect(screen.getByTestId('s').textContent).toBe('loading');
    await waitFor(() => expect(screen.getByTestId('s').textContent).toBe('anna'));
  });

  it('недействительный токен стирается', async () => {
    localStorage.setItem('vector_token', 'bad');
    auth.me.mockRejectedValue(new Error('401'));
    mount();
    await waitFor(() => expect(screen.getByTestId('s').textContent).toBe('guest'));
    expect(localStorage.getItem('vector_token')).toBeNull();
  });

  it('login принимает профиль из ответа', async () => {
    auth.login.mockResolvedValue({ user: { id: 2, username: 'boris' } });
    mount();
    await waitFor(() => expect(screen.getByTestId('s').textContent).toBe('guest'));
    await act(() => ctx.login('b@b.b', 'pw'));
    expect(localStorage.getItem('vector_token')).toBeNull();
    expect(screen.getByTestId('s').textContent).toBe('boris');
  });

  it('register открывает сессию, logout завершает её на сервере', async () => {
    auth.register.mockResolvedValue({ user: { id: 3, username: 'vera' } });
    mount();
    await waitFor(() => expect(screen.getByTestId('s').textContent).toBe('guest'));
    await act(() => ctx.register('vera', 'v@v.v', 'secret1'));
    expect(screen.getByTestId('s').textContent).toBe('vera');
    act(() => ctx.updateUser({ username: 'vera2' }));
    expect(screen.getByTestId('s').textContent).toBe('vera2');
    await act(() => ctx.logout());
    expect(api.auth.logout).toHaveBeenCalledOnce();
    expect(screen.getByTestId('s').textContent).toBe('guest');
    expect(tokenStorage.get()).toBeNull();
  });
});
