import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { prepareAvatar } from '../utils/image';
import ProfilePage from './ProfilePage';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../utils/image', () => ({ prepareAvatar: vi.fn() }));

const user = { id: 7, username: 'Анна', email: 'anna@example.test', avatar_url: '/uploads/avatars/7.png' };
const updateUser = vi.fn();
const logout = vi.fn();

beforeEach(() => {
  updateUser.mockClear();
  logout.mockClear();
  vi.mocked(useAuth).mockReturnValue({ user, updateUser, logout, loading: false, login: vi.fn(), register: vi.fn() });
});
afterEach(() => vi.restoreAllMocks());

function open() {
  return render(<MemoryRouter initialEntries={['/profile']}><Routes>
    <Route path="/profile" element={<ProfilePage />} />
    <Route path="/login" element={<h1>Вход</h1>} />
  </Routes></MemoryRouter>);
}
function openRow(label: string) {
  const row = screen.getByText(label).closest('.row') as HTMLElement;
  fireEvent.click(within(row).getByRole('button'));
  return within(row);
}
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

it('проверяет имя и сохраняет нормализованное значение', async () => {
  const updated = { ...user, username: 'Новое имя' };
  const save = vi.spyOn(api.auth, 'updateUsername').mockResolvedValue(updated);
  open();
  const row = openRow('Имя пользователя');
  change(row.getByRole('textbox'), '  ');
  fireEvent.click(row.getByRole('button', { name: 'Сохранить' }));
  expect(row.getByText('Имя не может быть пустым')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  change(row.getByRole('textbox'), '  Новое имя  ');
  fireEvent.click(row.getByRole('button', { name: 'Сохранить' }));
  expect(await screen.findByText('Имя пользователя сохранено')).toBeTruthy();
  expect(save).toHaveBeenCalledWith('Новое имя');
  expect(updateUser).toHaveBeenCalledWith(updated);
});

it('проверяет email и оставляет форму открытой после конфликта', async () => {
  const updated = { ...user, email: 'other@example.test' };
  const save = vi.spyOn(api.auth, 'updateEmail').mockRejectedValueOnce(new Error('Email уже используется'))
    .mockResolvedValue(updated);
  open();
  const row = openRow('Email');
  const input = row.getByRole('textbox');
  const form = input.closest('form')!;
  change(input, 'некорректно');
  fireEvent.submit(form);
  expect(row.getByText('Введите корректный email')).toBeTruthy();
  change(input, updated.email);
  fireEvent.submit(form);
  expect(await row.findByText('Email уже используется')).toBeTruthy();
  fireEvent.submit(form);
  expect(await screen.findByText('Email сохранён')).toBeTruthy();
  expect(save.mock.calls).toEqual([[updated.email], [updated.email]]);
  expect(updateUser).toHaveBeenCalledWith(updated);
});

it('меняет пароль только после заполнения и совпадения полей', async () => {
  const save = vi.spyOn(api.auth, 'updatePassword').mockResolvedValue({ message: 'ok' });
  open();
  const row = openRow('Пароль');
  const submit = row.getByRole('button', { name: 'Изменить пароль' });
  fireEvent.click(submit);
  expect(row.getByText('Заполните все поля')).toBeTruthy();
  change(row.getByLabelText('Текущий пароль'), 'current');
  change(row.getByLabelText('Новый пароль', { exact: true }), '12345');
  fireEvent.click(submit);
  expect(row.getByText('Новый пароль — не короче 6 символов')).toBeTruthy();
  change(row.getByLabelText('Новый пароль', { exact: true }), '123456');
  fireEvent.click(submit);
  expect(row.getByText('Новые пароли не совпадают')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  change(row.getByLabelText('Повторите новый пароль'), '123456');
  fireEvent.click(submit);
  expect(await screen.findByText('Пароль изменён')).toBeTruthy();
  expect(save).toHaveBeenCalledExactlyOnceWith('current', '123456');
});

it('загружает обработанное изображение и удаляет фотографию', async () => {
  const upload = vi.spyOn(api.auth, 'uploadAvatar').mockResolvedValue(user);
  const remove = vi.spyOn(api.auth, 'updateAvatar').mockResolvedValue({ ...user, avatar_url: null });
  const file = new File(['image'], 'avatar.webp', { type: 'image/webp' });
  vi.mocked(prepareAvatar).mockResolvedValue(file);
  const { container } = open();
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  const picker = vi.spyOn(input, 'click');
  fireEvent.click(screen.getByRole('button', { name: 'Изменить фото профиля' }));
  expect(picker).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { files: [file] } });
  expect(await screen.findByText('Фото обновлено')).toBeTruthy();
  expect(upload).toHaveBeenCalledWith(file);
  fireEvent.click(screen.getByRole('button', { name: 'Удалить фото' }));
  expect(await screen.findByText('Фото удалено')).toBeTruthy();
  expect(remove).toHaveBeenCalledWith('');
});

it('требует текстовое подтверждение и переводит на вход после удаления', async () => {
  const remove = vi.spyOn(api.auth, 'deleteAccount').mockResolvedValue({ message: 'ok' });
  open();
  const row = openRow('Удалить аккаунт');
  const submit = row.getByRole<HTMLButtonElement>('button', { name: 'Удалить навсегда' });
  expect(submit.disabled).toBe(true);
  change(row.getByRole('textbox'), ' УДАЛИТЬ ');
  fireEvent.click(submit);
  await waitFor(() => expect(logout).toHaveBeenCalledOnce());
  expect(await screen.findByRole('heading', { name: 'Вход' })).toBeTruthy();
  expect(remove).toHaveBeenCalledOnce();
});
