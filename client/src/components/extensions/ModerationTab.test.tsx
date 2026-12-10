import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { catalogEntry, extensionDate, manifest, version } from '../../test/extension';
import type { ExtBan, ExtReport, ModExtensionRow, ModQueueItem } from '../../types';
import ModerationTab from './ModerationTab';

const pending: ModQueueItem = {
  ...version, extension_id: catalogEntry.id, name: manifest.name, slug: manifest.id,
  author_id: catalogEntry.author_id, author_name: 'Анна', author_banned: false,
  warnings: ['Требуется ручная проверка'],
};
const listed: ModExtensionRow = {
  ...catalogEntry, status: 'ACTIVE', removed_reason: null, author_banned: false, projects_count: 2,
};
const banned: ExtBan = {
  user_id: 3, username: 'Анна', reason: 'Повторное нарушение', banned_at: extensionDate,
  banned_by_name: 'Модератор', extensions_count: 1,
};
const report: ExtReport = {
  id: 8, extension_id: listed.id, extension_name: listed.name, reason: 'Проверить сборку',
  created_at: extensionDate, reporter_name: 'Читатель',
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const findButton = (name: string) => screen.findByRole('button', { name });
const dialog = () => within(screen.getByRole('dialog'));

beforeEach(() => {
  vi.spyOn(api.moderation, 'queue').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

it('проверяет пакет, показывает файл и повторяет отклонение после ошибки API', async () => {
  vi.mocked(api.moderation.queue).mockResolvedValueOnce([pending]).mockResolvedValue([]);
  vi.spyOn(api.moderation, 'files').mockResolvedValue({ files: [{ path: 'index.html', size: 12 }, { path: 'icon.png', size: 64 }] });
  const text = vi.spyOn(api.moderation, 'fileText')
    .mockResolvedValueOnce({ path: 'index.html', text: '<p>Заметки</p>' })
    .mockRejectedValueOnce(new Error('Файл недоступен'));
  const reject = vi.spyOn(api.moderation, 'reject').mockRejectedValueOnce(new Error('Решение не сохранено'))
    .mockResolvedValue(undefined);
  render(<ModerationTab onOpen={vi.fn()} />);
  fireEvent.click(await findButton('Проверить'));
  expect(dialog().getByText(pending.warnings[0])).toBeTruthy();
  fireEvent.click(await dialog().findByRole('button', { name: 'index.html' }));
  expect(await dialog().findByText('<p>Заметки</p>')).toBeTruthy();
  click('icon.png');
  expect(await dialog().findByText(/Нельзя показать как текст/)).toBeTruthy();
  expect(text.mock.calls).toEqual([[version.id, 'index.html'], [version.id, 'icon.png']]);
  const reason = dialog().getByRole('textbox');
  expect((button('Отклонить') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(reason, { target: { value: '  Исправить описание  ' } });
  click('Отклонить');
  expect(await dialog().findByText('Решение не сохранено')).toBeTruthy();
  click('Отклонить');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(await screen.findByText('Очередь пуста')).toBeTruthy();
  expect(reject).toHaveBeenLastCalledWith(version.id, 'Исправить описание');
});

it('сообщает об ошибке загрузки списка файлов и одобряет версию без комментария', async () => {
  vi.mocked(api.moderation.queue).mockResolvedValueOnce([pending]).mockResolvedValue([]);
  vi.spyOn(api.moderation, 'files').mockRejectedValue(new Error('Список файлов недоступен'));
  const approve = vi.spyOn(api.moderation, 'approve').mockResolvedValue(undefined);
  render(<ModerationTab onOpen={vi.fn()} />);
  fireEvent.click(await findButton('Проверить'));
  expect(await dialog().findByText('Список файлов недоступен')).toBeTruthy();
  click('Одобрить');
  await waitFor(() => expect(approve).toHaveBeenCalledWith(version.id, undefined));
  expect(await screen.findByText('Очередь пуста')).toBeTruthy();
});

it('фильтрует реестр, удаляет с причиной и восстанавливает расширение', async () => {
  const removed: ModExtensionRow = { ...listed, status: 'REMOVED', removed_reason: 'По итогам проверки' };
  const list = vi.spyOn(api.moderation, 'extensions').mockResolvedValueOnce([listed]).mockResolvedValueOnce([listed])
    .mockResolvedValueOnce([removed]).mockResolvedValue([listed]);
  const remove = vi.spyOn(api.moderation, 'removeExtension').mockRejectedValueOnce(new Error('Операция недоступна'))
    .mockResolvedValue(undefined);
  const restore = vi.spyOn(api.moderation, 'restoreExtension').mockResolvedValue(undefined);
  const open = vi.fn();
  render(<ModerationTab onOpen={open} />);
  click('Все расширения');
  fireEvent.click(await findButton(manifest.name));
  expect(open).toHaveBeenCalledWith(listed.id);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'релиз' } });
  await waitFor(() => expect(list).toHaveBeenLastCalledWith('релиз'));
  click('Удалить');
  expect((button('Подтвердить') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(dialog().getByRole('textbox'), { target: { value: '  По итогам проверки ' } });
  click('Подтвердить');
  expect(await dialog().findByText('Операция недоступна')).toBeTruthy();
  click('Подтвердить');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByTitle('По итогам проверки')).toBeTruthy();
  expect(remove).toHaveBeenLastCalledWith(listed.id, 'По итогам проверки');
  click('Восстановить');
  await waitFor(() => expect(restore).toHaveBeenCalledWith(listed.id));
  expect(await findButton('Удалить')).toBeTruthy();
});

it('показывает жалобы, закрывает выбранную и загружает журнал', async () => {
  vi.spyOn(api.moderation, 'reports').mockResolvedValueOnce([report]).mockResolvedValue([]);
  const resolve = vi.spyOn(api.moderation, 'resolveReport').mockResolvedValue(undefined);
  const log = vi.spyOn(api.moderation, 'log').mockResolvedValue([
    { id: 1, actor_name: 'Контролёр', action: 'REPORT_RESOLVE', target_type: 'extension', target_name: listed.name,
      reason: 'Обращение обработано', created_at: extensionDate },
  ]);
  const open = vi.fn();
  render(<ModerationTab onOpen={open} />);
  click('Жалобы');
  expect(await screen.findByText(report.reason)).toBeTruthy();
  click(manifest.name);
  expect(open).toHaveBeenCalledWith(listed.id);
  click('Закрыть жалобу');
  expect(await screen.findByText('Открытых жалоб нет')).toBeTruthy();
  expect(resolve).toHaveBeenCalledWith(report.id);
  click('Журнал');
  expect(await screen.findByText('Обращение обработано')).toBeTruthy();
  expect(log).toHaveBeenCalledOnce();
});

it('блокирует автора из списка расширений и снимает блокировку из реестра', async () => {
  vi.spyOn(api.moderation, 'extensions').mockResolvedValueOnce([listed])
    .mockResolvedValue([{ ...listed, author_banned: true }]);
  const ban = vi.spyOn(api.moderation, 'ban').mockResolvedValue(undefined);
  vi.spyOn(api.moderation, 'bans').mockResolvedValueOnce([banned]).mockResolvedValueOnce([]).mockResolvedValue([banned]);
  const unban = vi.spyOn(api.moderation, 'unban').mockResolvedValue(undefined);
  render(<ModerationTab onOpen={vi.fn()} />);
  click('Все расширения');
  fireEvent.click(await findButton('Бан автора'));
  fireEvent.change(dialog().getByRole('textbox'), { target: { value: 'Повторное нарушение' } });
  click('Подтвердить');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(ban).toHaveBeenCalledWith(banned.username, banned.reason);
  expect(screen.queryByRole('button', { name: 'Бан автора' })).toBeNull();
  click('Баны авторов');
  fireEvent.click(await findButton('Снять бан'));
  expect(await screen.findByText('Банов нет')).toBeTruthy();
  expect(unban).toHaveBeenCalledWith(banned.user_id);
  fireEvent.change(screen.getByPlaceholderText('Имя или e-mail автора'), { target: { value: '  anna@example.test  ' } });
  click('Забанить');
  fireEvent.change(dialog().getByRole('textbox'), { target: { value: banned.reason } });
  click('Подтвердить');
  await waitFor(() => expect(ban).toHaveBeenLastCalledWith('anna@example.test', banned.reason));
  expect(await screen.findByText(banned.reason)).toBeTruthy();
});
