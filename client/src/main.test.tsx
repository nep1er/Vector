import { act, screen } from '@testing-library/react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

vi.mock('react-dom/client', { spy: true });

it('веб-точка входа монтирует приложение и перенаправляет гостя к форме входа', { timeout: 20_000 }, async () => {
  const container = document.createElement('div');
  container.id = 'root';
  document.body.appendChild(container);
  window.history.replaceState(null, '', '/projects/71');
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', fetchMock);
  const root = vi.mocked(createRoot);
  try {
    await act(async () => { await import('./main'); });
    expect(root).toHaveBeenCalledWith(container);
    expect(await screen.findByRole('button', { name: 'Войти' })).toBeTruthy();
    expect(window.location.pathname).toBe('/login');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({ credentials: 'include' }));
  } finally {
    act(() => root.mock.results[0]?.value.unmount());
    container.remove();
    window.history.replaceState(null, '', '/');
    vi.unstubAllGlobals();
  }
});
