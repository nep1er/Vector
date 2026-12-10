import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { ProjectRole, StorageFile, StorageFolder } from '../types';
import StoragesSection from './StoragesSection';

const created = '2026-03-07T12:00:00Z';
const manager: ProjectRole = { id: 7, project_id: 3, name: 'Руководитель', rights: ['EXECUTE'] };
const file: StorageFile = { id: 10, name: 'План.pdf', resource_type: 'FILE', uploaded_by: 3, uploader_name: 'Анна', size: 640, created_at: created };
const link: StorageFile = { id: 11, name: 'Репозиторий', resource_type: 'LINK', resource_path: 'https://example.test/vector', uploaded_by: 3, created_at: created };
const folder: StorageFolder = {
  id: 13, project_id: 3, name: 'Документы', description: 'Документы проекта', created_at: created, visible_roles: [manager], files: [file, link],
};
const modal = () => within(screen.getByRole('dialog'));
const click = (name: string | RegExp) => fireEvent.click(modal().getByRole('button', { name }));
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
beforeEach(() => {
  vi.spyOn(api.storage, 'list').mockResolvedValue([folder]);
  vi.spyOn(api.roles, 'listByProject').mockResolvedValue([manager]);
});
afterEach(() => vi.restoreAllMocks());

async function open(canManage = true) {
  const app = render(<StoragesSection projectId={3} canManage={canManage} />);
  fireEvent.click(await screen.findByRole('button', { name: /Документы/ }));
  return app;
}

it('валидирует название нового хранилища и открывает его после создания', async () => {
  vi.mocked(api.storage.list).mockResolvedValueOnce([]);
  const create = vi.spyOn(api.storage, 'createFolder').mockRejectedValueOnce(new Error('Дубликат'))
    .mockResolvedValue(folder);
  render(<StoragesSection projectId={3} canManage />);
  await screen.findByText('Хранилищ пока нет');
  fireEvent.click(screen.getByRole('button', { name: 'Создать хранилище' }));
  const field = screen.getByPlaceholderText('Название хранилища');
  fireEvent.submit(field.closest('form')!);
  expect(create).not.toHaveBeenCalled();
  change(field, ' Документы ');
  fireEvent.submit(field.closest('form')!);
  expect(await screen.findByText('Дубликат')).toBeTruthy();
  fireEvent.submit(field.closest('form')!);
  expect(await screen.findByRole('dialog', { name: 'Документы' })).toBeTruthy();
  expect(create).toHaveBeenLastCalledWith(3, 'Документы');
});

it('редактирует свойства хранилища и задаёт список видимых ролей', async () => {
  const update = vi.spyOn(api.storage, 'updateFolder').mockResolvedValue(folder);
  const visibility = vi.spyOn(api.storage, 'setVisibility').mockResolvedValue([]);
  await open();
  click('Изменить');
  change(modal().getByLabelText('Название'), ' ');
  click('Сохранить');
  expect(modal().getByText('Введите название')).toBeTruthy();
  change(modal().getByLabelText('Название'), ' Новый раздел ');
  change(modal().getByLabelText('Описание'), ' План ');
  click('Сохранить');
  await waitFor(() => expect(update).toHaveBeenCalledWith(13, { name: 'Новый раздел', description: 'План' }));
  await modal().findByRole('button', { name: 'Изменить' });
  click('Выбрать роли');
  click('Все участники проекта');
  await waitFor(() => expect(visibility).toHaveBeenCalledWith(13, []));
});

it('загружает файл, добавляет ссылку, переименовывает и удаляет вложение', async () => {
  const upload = vi.spyOn(api.storage, 'uploadFile').mockResolvedValue(file);
  const addLink = vi.spyOn(api.storage, 'addLink').mockResolvedValue(link);
  const rename = vi.spyOn(api.storage, 'updateFile').mockResolvedValue(file);
  const remove = vi.spyOn(api.storage, 'deleteFile').mockResolvedValue({ message: 'ok' });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const { container } = await open();
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  const oversize = new File(['x'], 'большой.txt');
  Object.defineProperty(oversize, 'size', { value: 26 * 1024 * 1024 });
  fireEvent.change(input, { target: { files: [oversize] } });
  expect(modal().getByText(/больше 25 МБ/)).toBeTruthy();
  expect(upload).not.toHaveBeenCalled();
  const report = new File(['text'], 'документ.txt');
  fireEvent.change(input, { target: { files: [report] } });
  await waitFor(() => expect(upload).toHaveBeenCalledWith(13, report));
  click(/Добавить ссылку/);
  change(modal().getByPlaceholderText(/Адрес:/), ' https://example.test/tracker ');
  click('Добавить');
  await waitFor(() => expect(addLink).toHaveBeenCalledWith(13, 'https://example.test/tracker', 'https://example.test/tracker'));
  await modal().findByRole('button', { name: /Добавить ссылку/ });
  click('Действия: План.pdf');
  click('Переименовать');
  change(modal().getByLabelText('Новое название'), ' Следующий план.pdf ');
  click('Сохранить');
  await waitFor(() => expect(rename).toHaveBeenCalledWith(10, { name: 'Следующий план.pdf' }));
  await modal().findByRole('button', { name: 'Действия: План.pdf' });
  click('Действия: План.pdf');
  click('Удалить');
  await waitFor(() => expect(remove).toHaveBeenCalledWith(10));
});

it('даёт наблюдателю открыть ссылку и скачать файл без действий управления', async () => {
  const download = vi.spyOn(api.storage, 'download').mockResolvedValue(undefined);
  await open(false);
  expect(modal().getByText(/Доступно ролям: Руководитель/)).toBeTruthy();
  expect(modal().getByRole('link', { name: 'Репозиторий' }).getAttribute('href')).toBe(link.resource_path);
  expect(modal().queryByRole('button', { name: 'Удалить хранилище' })).toBeNull();
  click('Скачать');
  await waitFor(() => expect(download).toHaveBeenCalledWith(10, 'План.pdf'));
});

it('закрывает окно после подтверждённого удаления хранилища', async () => {
  const remove = vi.spyOn(api.storage, 'deleteFolder').mockResolvedValue({ message: 'ok' });
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  await open();
  click('Удалить хранилище');
  expect(remove).not.toHaveBeenCalled();
  click('Удалить хранилище');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(remove).toHaveBeenCalledExactlyOnceWith(13);
});
