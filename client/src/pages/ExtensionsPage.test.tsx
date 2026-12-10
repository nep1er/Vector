import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { catalogEntry, details, libraryEntry, manifest, version } from '../test/extension';
import { ThemeProvider } from '../theme/ThemeContext';
import ExtensionDetailPage from './ExtensionDetailPage';
import ExtensionsPage from './ExtensionsPage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const visitor = { id: 7, username: 'Читатель', email: 'reader@example.test' };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const configureUser = (id: number) => vi.mocked(useAuth).mockReturnValue({
  user: { ...visitor, id }, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateUser: vi.fn(),
});
beforeEach(() => {
  configureUser(visitor.id);
  vi.spyOn(api.extensions, 'platformMe').mockResolvedValue({ role: null, ban: null, permissions: [] });
  vi.spyOn(api.extensions, 'details').mockResolvedValue(details);
});
afterEach(() => vi.restoreAllMocks());

function open(path = '/extensions') {
  return render(<ThemeProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/extensions" element={<ExtensionsPage />} />
    <Route path="/extensions/:extensionId" element={<ExtensionDetailPage />} />
  </Routes></MemoryRouter></ThemeProvider>);
}

it('показывает каталог, фильтрует поиск и переносит расширение в библиотеку', async () => {
  let inLibrary = false;
  const search = vi.spyOn(api.extensions, 'catalog').mockImplementation(async (q) =>
    q && q !== 'План' ? [] : [{ ...catalogEntry, in_library: inLibrary, library_count: inLibrary ? 3 : 2 }]);
  const add = vi.spyOn(api.extensions, 'addToLibrary').mockImplementation(async () => { inLibrary = true; });
  const remove = vi.spyOn(api.extensions, 'removeFromLibrary').mockImplementation(async () => { inLibrary = false; });
  vi.spyOn(api.extensions, 'library').mockImplementation(async () => inLibrary ? [{ ...libraryEntry, unusable: 'BANNED' }] : []);
  open('/extensions?tab=staff');
  await screen.findByText('2 установки');
  expect(screen.queryByRole('button', { name: 'Модераторы' })).toBeNull();
  const field = screen.getByRole('searchbox');
  fireEvent.change(field, { target: { value: ' чужое ' } });
  expect(await screen.findByText('Расширения не найдены')).toBeTruthy();
  expect(search).toHaveBeenLastCalledWith('чужое');
  fireEvent.change(field, { target: { value: ' План ' } });
  fireEvent.click(await screen.findByRole('button', { name: /Добавить в библиотеку/ }));
  expect(await screen.findByText('3 установки')).toBeTruthy();
  expect(add).toHaveBeenCalledWith(10);
  click('Моя библиотека');
  expect(await screen.findByRole('heading', { name: manifest.name })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: /Убрать из библиотеки/ }));
  expect(await screen.findByText('Библиотека пуста')).toBeTruthy();
  expect(remove).toHaveBeenCalledWith(10);
});

it('показывает сообщение, если загрузка библиотеки завершилась ошибкой', async () => {
  const load = vi.spyOn(api.extensions, 'library').mockRejectedValue(new Error('Библиотека недоступна'));
  open('/extensions?tab=library');
  expect(await screen.findByText('Библиотека недоступна')).toBeTruthy();
  expect(load).toHaveBeenCalledOnce();
});

it('описание, права и история версий видны в карточке, жалоба требует текста', async () => {
  const report = vi.spyOn(api.extensions, 'report').mockResolvedValue(undefined);
  const list = vi.spyOn(api.extensions, 'addToLibrary').mockResolvedValue(undefined);
  vi.mocked(api.extensions.details).mockResolvedValueOnce(details).mockResolvedValue({ ...details, in_library: true });
  open('/extensions/10');
  expect(await screen.findByText('Подробный план поставки')).toBeTruthy();
  expect(screen.getByText('График поставки')).toBeTruthy();
  expect(screen.getByText('Детали этапа')).toBeTruthy();
  expect(screen.getByText('Правило смены статуса')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Демо' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Права/ }));
  expect(screen.getByText(/Эти права расширение запрашивает/)).toBeTruthy();
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: /Версии/ }));
  expect(screen.getByText('Проверено')).toBeTruthy();
  click('Добавить в библиотеку');
  expect(await screen.findByRole('button', { name: 'В библиотеке' })).toBeTruthy();
  expect(list).toHaveBeenCalledWith(10);
  click('Пожаловаться');
  const dialog = within(screen.getByRole('dialog'));
  const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Отправить' });
  expect(submit.disabled).toBe(true);
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: '  Ошибка в описании  ' } });
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(report).toHaveBeenCalledWith(10, 'Ошибка в описании');
});

it('автор видит предпросмотр версии и ошибку выдачи токена демо', async () => {
  configureUser(catalogEntry.author_id);
  vi.mocked(api.extensions.details).mockResolvedValue({ ...details, versions: [{ ...version, status: 'PENDING' }] });
  const token = vi.spyOn(api.extensions, 'previewToken').mockRejectedValueOnce(new Error('Предпросмотр недоступен'))
    .mockResolvedValue({ token: 'preview-fixture-token' });
  open('/extensions/10');
  fireEvent.click(await screen.findByRole('button', { name: 'Демо' }));
  expect(await screen.findByText('Предпросмотр недоступен')).toBeTruthy();
  click('Демо');
  const dialog = await screen.findByRole('dialog', { name: /Демо/ });
  expect(dialog.querySelector('iframe')?.getAttribute('src')).toContain('preview-fixture-token');
  expect(token.mock.calls).toEqual([[21], [21]]);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
