import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { extensionDate, installed, libraryEntry } from '../../test/extension';
import ExtensionsTab from './ExtensionsTab';

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
beforeEach(() => {
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([installed]);
  vi.spyOn(api.extensions, 'library').mockResolvedValue([libraryEntry]);
});
afterEach(() => vi.restoreAllMocks());

it('при подключении администратор выдаёт выбранные права и обрабатывает отказ API', async () => {
  vi.mocked(api.extensions.forProject).mockResolvedValueOnce([]);
  const install = vi.spyOn(api.extensions, 'install').mockRejectedValueOnce(new Error('Ошибка подключения'))
    .mockResolvedValue(undefined);
  const onChanged = vi.fn();
  render(<ExtensionsTab projectId={1} onChanged={onChanged} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Подключить' }));
  const [first, second] = screen.getAllByRole<HTMLInputElement>('checkbox');
  expect([first.checked, second.checked]).toEqual([false, false]);
  fireEvent.click(first);
  click('Подключить');
  expect(await screen.findByText('Ошибка подключения')).toBeTruthy();
  click('Подключить');
  await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  expect(install.mock.calls).toEqual([[1, 10, ['tasks:read']], [1, 10, ['tasks:read']]]);
});

it('сохраняет новые права, открывает журнал и отключает расширение', async () => {
  const update = vi.spyOn(api.extensions, 'updateInstall').mockResolvedValue(undefined);
  const patch = vi.spyOn(api.extensions, 'patchInstall').mockResolvedValue(undefined);
  const audit = vi.spyOn(api.extensions, 'audit').mockResolvedValue([
    { method: 'tasks.list', ok: false, created_at: extensionDate, username: 'Анна' },
  ]);
  const onChanged = vi.fn();
  render(<ExtensionsTab projectId={1} onChanged={onChanged} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Обновить' }));
  expect(screen.getByText(/запрашивает дополнительные права/)).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox'));
  click('Обновить');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(update).toHaveBeenCalledWith(1, 10, ['tasks:write']);
  click('Права');
  const [first] = screen.getAllByRole('checkbox');
  fireEvent.click(first);
  click('Сохранить');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  expect(patch).toHaveBeenCalledWith(1, 10, { permissions: [] });
  click('Журнал');
  expect(await screen.findByText('tasks.list')).toBeTruthy();
  expect(screen.getByText('отказ')).toBeTruthy();
  expect(audit).toHaveBeenCalledWith(1, 10);
  click('Назад');
  fireEvent.click(screen.getByRole('checkbox'));
  await waitFor(() => expect(patch).toHaveBeenCalledWith(1, 10, { enabled: false }));
});
