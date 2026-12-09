import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';
import { api, tokenStorage } from './api';
import { AuthProvider } from './auth/AuthContext';
import { ThemeProvider } from './theme/ThemeContext';

const user = { id: 17, email: 'tester@example.test', username: 'Tester' };
afterEach(() => vi.restoreAllMocks());

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider>
    </MemoryRouter>,
  );
}

it('перенаправляет гостя с закрытого маршрута на вход', async () => {
  const list = vi.spyOn(api.projects, 'list').mockResolvedValue([]);
  open('/projects/19');
  expect(await screen.findByRole('heading', { name: 'Вход в Vector' })).toBeTruthy();
  expect(list).not.toHaveBeenCalled();
});

it('показывает загрузку во время проверки сессии, затем открывает список проектов и позволяет выйти', async () => {
  tokenStorage.set('remembered');
  vi.spyOn(api.auth, 'me').mockResolvedValue(user);
  vi.spyOn(api.projects, 'list').mockResolvedValue([]);
  vi.spyOn(api.notifications, 'unreadCount').mockResolvedValue({ count: 2, hidden: 0 });
  open('/login');
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  expect(await screen.findByText('Проектов пока нет')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Tester/ }));
  expect(screen.getByRole('menu')).toBeTruthy();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Tester/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Выйти' }));
  expect(await screen.findByRole('heading', { name: 'Вход в Vector' })).toBeTruthy();
  expect(tokenStorage.get()).toBeNull();
});

it('сбрасывает просроченную сессию на закрытой странице', async () => {
  tokenStorage.set('expired');
  vi.spyOn(api.auth, 'me').mockRejectedValue(new Error('Сессия истекла'));
  open('/profile');
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  expect(await screen.findByRole('heading', { name: 'Вход в Vector' })).toBeTruthy();
  expect(tokenStorage.get()).toBeNull();
});
