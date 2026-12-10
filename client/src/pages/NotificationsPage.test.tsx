import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { AppNotification } from '../types';
import NotificationsPage from './NotificationsPage';

const row = (id: number, type: AppNotification['type'], payload: AppNotification['payload'], options: Partial<AppNotification> = {}): AppNotification => ({
  id, type, payload, is_read: false, created_at: '2026-03-05T12:00:00Z', read_at: null,
  invitation_status: null, category: 'SYSTEM', hidden: false, friend_state: null, ...options,
});
const invitation = row(1, 'PROJECT_INVITATION', { project_title: 'План', project_id: 8, invitation_id: 25, inviter_name: 'Анна' },
  { invitation_status: 'PENDING', category: 'INVITES' });
const friend = row(2, 'FRIEND_REQUEST', { from_username: 'Олег', friend_id: 42 }, { friend_state: 'PENDING', category: 'INVITES' });
const comment = row(3, 'CARD_COMMENT', { card_title: 'Релиз', project_id: 8, todo_id: 12, card_id: 20, author_name: 'Анна' }, { category: 'CARD' });
const general = [
  row(4, 'TASK_STATUS_CHANGED', { task_title: 'Тесты', status_name: 'Готово', project_id: 8 }, { is_read: true }),
  row(5, 'FRIEND_ACCEPTED', { username: 'Анна' }, { created_at: '2026-03-04T12:00:00Z', is_read: true }),
  row(6, 'EXTENSION_DISABLED', { extension_name: 'График', project_title: 'План', project_id: 8, reason: 'Проверка' }),
  row(7, 'EXTENSION_BAN', { banned: true, reason: 'Модерация' }),
  row(8, 'EXTENSION_BAN', { banned: false }),
  ...(['SUBMITTED', 'APPROVED', 'REJECTED', 'REMOVED'] as const).map((kind, i) =>
    row(10 + i, 'EXTENSION_REVIEW', { kind, extension_name: 'Сводка', version: '1.0.0' })),
];
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const select = (value: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Показать уведомления' }), { target: { value } });
function open() {
  return render(<MemoryRouter><NotificationsPage /></MemoryRouter>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-05T17:00:00Z'));
  vi.spyOn(api.notifications, 'unreadCount').mockResolvedValue({ count: 2, hidden: 1 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('группирует уведомления, обрабатывает приглашение и заявку, показывает результат', async () => {
  const accepted = { ...invitation, invitation_status: 'ACCEPTED', is_read: true };
  const processed = { ...friend, friend_state: 'GONE' as const, is_read: true };
  vi.spyOn(api.notifications, 'list').mockResolvedValueOnce([invitation, friend, comment, ...general])
    .mockResolvedValueOnce([accepted, friend, comment]).mockResolvedValue([accepted, processed, comment]);
  const accept = vi.spyOn(api.invitations, 'accept').mockResolvedValue(undefined);
  const decline = vi.spyOn(api.friends, 'remove').mockResolvedValue(undefined);
  const read = vi.spyOn(api.notifications, 'markRead').mockResolvedValue(undefined);
  open();
  expect(screen.getByText('Загрузка уведомлений…')).toBeTruthy();
  expect(await screen.findByRole('button', { name: /Приглашение в «План»/ })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Вчера' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Публикация расширений снова доступна/ })).toBeTruthy();
  for (const action of ['На проверке', 'Одобрено', 'Отклонено', 'Удалено модератором']) {
    expect(screen.getByText('«Сводка» 1.0.0 · ' + action)).toBeTruthy();
  }
  select('action');
  expect(screen.queryByRole('button', { name: /Комментарий/ })).toBeNull();
  click(/Приглашение в «План»/);
  click('Принять');
  await waitFor(() => expect(accept).toHaveBeenCalledWith(25));
  await waitFor(() => expect(read).toHaveBeenCalledWith(1));
  click(/Заявка в друзья · Олег/);
  click('Отклонить');
  await waitFor(() => expect(decline).toHaveBeenCalledWith(42));
  expect(await screen.findByText('Всё обработано')).toBeTruthy();
  click('Показать все');
  click(/Приглашение в «План»/);
  expect(screen.getByRole('link', { name: 'Открыть' }).getAttribute('href')).toBe('/projects/8');
});

it('отмечает уведомление при переходе к карточке и переносит между фильтрами', async () => {
  const read = vi.spyOn(api.notifications, 'markRead').mockResolvedValue(undefined);
  vi.spyOn(api.notifications, 'list').mockResolvedValue([comment]);
  open();
  await screen.findByRole('button', { name: /Комментарий/ });
  click(/Комментарий/);
  const link = screen.getByRole('link', { name: 'Открыть' });
  expect(link.getAttribute('href')).toBe('/projects/8/todo/12?card=20');
  fireEvent.click(link);
  await waitFor(() => expect(read).toHaveBeenCalledWith(3));
  select('unread');
  expect(await screen.findByText('Непрочитанных нет')).toBeTruthy();
});

it('показывает сбой, повторяет загрузку и отдельно отмечает скрытые уведомления', async () => {
  const list = vi.spyOn(api.notifications, 'list').mockRejectedValueOnce(new Error('Нет сети'))
    .mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...comment, hidden: true }]).mockResolvedValue([]);
  const readAll = vi.spyOn(api.notifications, 'readAll').mockResolvedValue(undefined);
  open();
  expect((await screen.findByRole('alert')).textContent).toContain('Нет сети');
  click('Обновить');
  expect(await screen.findByText('Уведомлений пока нет')).toBeTruthy();
  click(/Скрытые/);
  await screen.findByRole('button', { name: /Комментарий/ });
  click('Отметить все прочитанными');
  await waitFor(() => expect(readAll).toHaveBeenCalledWith('hidden'));
  expect(await screen.findByText('Уведомлений пока нет')).toBeTruthy();
  expect(list.mock.calls).toEqual([['main'], ['main'], ['hidden'], ['hidden']]);
});

it('сохраняет настройку категории после повторной попытки', async () => {
  vi.spyOn(api.notifications, 'list').mockResolvedValue([]);
  vi.spyOn(api.notifications, 'settings').mockResolvedValue([{ category: 'SYSTEM', hidden: false }]);
  const save = vi.spyOn(api.notifications, 'saveSettings').mockRejectedValueOnce(new Error('Ошибка сохранения'))
    .mockResolvedValue([{ category: 'SYSTEM', hidden: true }]);
  open();
  await screen.findByText('Уведомлений пока нет');
  click('Настройки уведомлений');
  const dialog = within(screen.getByRole('dialog'));
  const category = await dialog.findByRole<HTMLInputElement>('checkbox', { name: /Расширения и модерация/ });
  expect(category.checked).toBe(true);
  fireEvent.click(category);
  expect(await dialog.findByText('Ошибка сохранения')).toBeTruthy();
  expect(category.checked).toBe(true);
  fireEvent.click(category);
  await waitFor(() => expect(category.checked).toBe(false));
  expect(save).toHaveBeenLastCalledWith({ SYSTEM: true });
  click('Готово');
  expect(screen.queryByRole('dialog')).toBeNull();
});
