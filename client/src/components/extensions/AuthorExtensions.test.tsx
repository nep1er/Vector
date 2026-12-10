import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { catalogEntry, details, extensionDate, manifest, version } from '../../test/extension';
import type { MyExtension, PackageReport, StaffRow } from '../../types';
import ExtensionDetailsModal from './ExtensionDetailsModal';
import MineTab from './MineTab';
import StaffTab from './StaffTab';

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const findButton = (name: string) => screen.findByRole('button', { name });
const modal = () => within(screen.getByRole('dialog'));
const me = { role: null, ban: null, permissions: [] };
const packageReport: PackageReport = {
  ok: true, errors: [], warnings: ['Требуется ручная проверка'], manifest, size: 64,
  files: [{ path: 'index.html', size: 64 }],
};
const mine: MyExtension = {
  ...catalogEntry, status: 'ACTIVE', removed_reason: null, versions: [version],
};
afterEach(() => vi.restoreAllMocks());

it('проверяет выбранный архив, показывает результаты и публикует только валидный пакет', async () => {
  vi.spyOn(api.extensions, 'mine').mockResolvedValue([]);
  const validate = vi.spyOn(api.extensions, 'validate')
    .mockRejectedValueOnce(new Error('Связь прервана'))
    .mockResolvedValueOnce({ ...packageReport, ok: false, manifest: null, errors: ['Нет manifest.json'] })
    .mockResolvedValue(packageReport);
  const upload = vi.spyOn(api.extensions, 'upload').mockResolvedValue(packageReport);
  const onChanged = vi.fn();
  render(<MineTab me={me} onOpen={vi.fn()} refreshKey={1} onChanged={onChanged} />);
  expect(await screen.findByText('Вы ещё ничего не публиковали')).toBeTruthy();
  click('Загрузить .zip');
  const input = screen.getByRole('dialog').querySelector('input[type=file]')!;
  const archive = new File(['archive'], 'план.zip', { type: 'application/zip' });
  const select = () => fireEvent.change(input, { target: { files: [archive] } });
  expect((button('Отправить на проверку') as HTMLButtonElement).disabled).toBe(true);
  select();
  expect(await modal().findByText('Связь прервана')).toBeTruthy();
  select();
  expect(await modal().findByText('Нет manifest.json')).toBeTruthy();
  expect((button('Отправить на проверку') as HTMLButtonElement).disabled).toBe(true);
  select();
  expect(await modal().findByText('Требуется ручная проверка')).toBeTruthy();
  expect(modal().getByText(manifest.description)).toBeTruthy();
  click('Отправить на проверку');
  expect(await modal().findByText(/Версия отправлена на проверку/)).toBeTruthy();
  expect(validate).toHaveBeenLastCalledWith(archive);
  expect(upload).toHaveBeenCalledWith(archive);
  expect(onChanged).toHaveBeenCalledOnce();
});

it('показывает статус модерации и удаляет авторскую запись после подтверждения', async () => {
  const removed: MyExtension = { ...mine, status: 'REMOVED', removed_reason: 'Нужны изменения' };
  vi.spyOn(api.extensions, 'mine').mockResolvedValueOnce([removed]).mockResolvedValue([]);
  const erase = vi.spyOn(api.extensions, 'removeOwn').mockRejectedValueOnce(new Error('Удаление недоступно'))
    .mockResolvedValue(undefined);
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const onOpen = vi.fn();
  const onChanged = vi.fn();
  render(<MineTab me={{ ...me, ban: { reason: 'Решение модератора', user_id: 3, banned_at: extensionDate,
    banned_by_name: 'Проверяющий' } }} onOpen={onOpen} refreshKey={1} onChanged={onChanged} />);
  expect(await screen.findByText(/Нужны изменения/)).toBeTruthy();
  expect((button('Загрузить .zip') as HTMLButtonElement).disabled).toBe(true);
  click(manifest.name);
  expect(onOpen).toHaveBeenCalledWith(catalogEntry.id);
  click('Удалить');
  expect(erase).not.toHaveBeenCalled();
  click('Удалить');
  expect(await screen.findByText('Удаление недоступно')).toBeTruthy();
  click('Удалить');
  expect(await screen.findByText('Вы ещё ничего не публиковали')).toBeTruthy();
  expect(erase).toHaveBeenLastCalledWith(catalogEntry.id);
  expect(onChanged).toHaveBeenCalledOnce();
});

it('назначает и снимает модератора, сохраняя роль администратора', async () => {
  const admin: StaffRow = { id: 1, username: 'Анна', email: 'admin@example.test', avatar_url: null, role: 'ADMIN', granted_by_name: null };
  const moderator: StaffRow = { ...admin, id: 2, username: 'Олег', email: 'oleg@example.test', role: 'MODERATOR' };
  vi.spyOn(api.platform, 'staff').mockResolvedValueOnce([admin]).mockResolvedValueOnce([admin, moderator])
    .mockResolvedValue([admin]);
  const add = vi.spyOn(api.platform, 'addModerator').mockRejectedValueOnce(new Error('Пользователь не найден')).mockResolvedValue(undefined);
  const remove = vi.spyOn(api.platform, 'removeModerator').mockResolvedValue(undefined);
  render(<StaffTab />);
  expect(await screen.findByText('Администратор')).toBeTruthy();
  const form = screen.getByPlaceholderText('E-mail или имя пользователя');
  click('Назначить модератором');
  expect(add).not.toHaveBeenCalled();
  fireEvent.change(form, { target: { value: '  oleg@example.test  ' } });
  click('Назначить модератором');
  expect(await screen.findByText('Пользователь не найден')).toBeTruthy();
  click('Назначить модератором');
  expect(await screen.findByText('Модератор')).toBeTruthy();
  expect(add).toHaveBeenLastCalledWith('oleg@example.test');
  fireEvent.click(await findButton('Снять'));
  await waitFor(() => expect(screen.queryByText('Модератор')).toBeNull());
  expect(remove).toHaveBeenCalledWith(moderator.id);
  expect(screen.getByText('Администратор')).toBeTruthy();
});

it('в диалоге расширения показывает права и историю, сохраняет библиотеку и жалобу', async () => {
  const load = vi.spyOn(api.extensions, 'details').mockResolvedValueOnce(details)
    .mockResolvedValueOnce({ ...details, in_library: true }).mockResolvedValue(details);
  const add = vi.spyOn(api.extensions, 'addToLibrary').mockRejectedValueOnce(new Error('Библиотека недоступна'))
    .mockResolvedValue(undefined);
  const remove = vi.spyOn(api.extensions, 'removeFromLibrary').mockResolvedValue(undefined);
  const report = vi.spyOn(api.extensions, 'report').mockResolvedValue(undefined);
  const onChanged = vi.fn();
  render(<ExtensionDetailsModal extensionId={10} me={{ id: 42, role: null }} onClose={vi.fn()} onChanged={onChanged} />);
  expect(await screen.findByText(/Что потребуется расширению/)).toBeTruthy();
  expect(screen.getByText(/Проверено/)).toBeTruthy();
  click('Добавить в библиотеку');
  expect(await screen.findByText('Библиотека недоступна')).toBeTruthy();
  click('Добавить в библиотеку');
  fireEvent.click(await findButton('Убрать из библиотеки'));
  await findButton('Добавить в библиотеку');
  click('Пожаловаться');
  expect((button('Отправить') as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(modal().getByRole('textbox'), { target: { value: '  Нужно уточнить описание  ' } });
  click('Отправить');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
  expect(add).toHaveBeenLastCalledWith(10);
  expect(remove).toHaveBeenCalledWith(10);
  expect(report).toHaveBeenCalledWith(10, 'Нужно уточнить описание');
  expect(load).toHaveBeenLastCalledWith(10);
});
