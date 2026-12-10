import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { FriendRow } from '../types';
import FriendsPage from './FriendsPage';

const person: FriendRow = {
  id: 1, user_id: 11, status: 'ACCEPTED', direction: 'OUTGOING', username: 'Анна',
  email: 'anna@example.test', avatar_url: null, created_at: '2026-03-04', accepted_at: '2026-03-05',
};
const incoming: FriendRow = { ...person, id: 2, status: 'PENDING', direction: 'INCOMING', username: 'Олег' };
const outgoing: FriendRow = { ...person, id: 3, status: 'PENDING', username: 'Ирина' };
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
afterEach(() => vi.restoreAllMocks());

it('показывает группы, фильтрует друзей и принимает входящую заявку', async () => {
  const list = vi.spyOn(api.friends, 'list').mockResolvedValueOnce([person, incoming, outgoing])
    .mockResolvedValue([{ ...incoming, status: 'ACCEPTED' }, person, outgoing]);
  const accept = vi.spyOn(api.friends, 'accept').mockResolvedValue(undefined);
  render(<FriendsPage />);
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  await screen.findByText('Анна');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'нет совпадения' } });
  expect(screen.getByText('Никого не найдено')).toBeTruthy();
  click('Сбросить поиск');
  expect(screen.getByText('Анна')).toBeTruthy();
  click(/Входящие/);
  expect(screen.getByText('Олег')).toBeTruthy();
  click('Принять');
  expect(await screen.findByText('Заявка принята')).toBeTruthy();
  expect(await screen.findByText('Новых заявок нет')).toBeTruthy();
  expect(list).toHaveBeenCalledTimes(2);
  expect(accept).toHaveBeenCalledWith(2);
});

it('после ошибки отправки сохраняет форму, затем переходит к отправленным заявкам', async () => {
  vi.spyOn(api.friends, 'list').mockResolvedValueOnce([]).mockResolvedValue([outgoing]);
  const send = vi.spyOn(api.friends, 'sendRequest').mockRejectedValueOnce(new Error('Заявка уже есть'))
    .mockResolvedValue(outgoing);
  render(<FriendsPage />);
  await screen.findByText('Друзей пока нет');
  click('Добавить');
  const dialog = within(screen.getByRole('dialog'));
  const submit = dialog.getByRole<HTMLButtonElement>('button', { name: 'Отправить заявку' });
  expect(submit.disabled).toBe(true);
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: '  irina@example.test ' } });
  fireEvent.click(submit);
  expect((await dialog.findByRole('alert')).textContent).toBe('Заявка уже есть');
  fireEvent.click(submit);
  expect(await screen.findByText('Ирина')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(send).toHaveBeenLastCalledWith('irina@example.test');
});

it('удаляет друга после подтверждения и отменяет отправленную заявку', async () => {
  vi.spyOn(api.friends, 'list').mockResolvedValueOnce([person, outgoing]).mockResolvedValueOnce([outgoing])
    .mockResolvedValue([]);
  const remove = vi.spyOn(api.friends, 'remove').mockResolvedValue(undefined);
  render(<FriendsPage />);
  await screen.findByText('Анна');
  click('Удалить из друзей: Анна');
  click('Отмена');
  expect(remove).not.toHaveBeenCalled();
  click('Удалить из друзей: Анна');
  click('Удалить');
  expect(await screen.findByText('Друзей пока нет')).toBeTruthy();
  click(/Отправленные/);
  click('Отменить заявку');
  expect(await screen.findByText('Нет заявок, ожидающих ответа')).toBeTruthy();
  await waitFor(() => expect(remove.mock.calls).toEqual([[1], [3]]));
});

it('показывает сбой при загрузке списка', async () => {
  vi.spyOn(api.friends, 'list').mockRejectedValue(null);
  render(<FriendsPage />);
  expect((await screen.findByRole('alert')).textContent).toBe('Не удалось загрузить список');
});
