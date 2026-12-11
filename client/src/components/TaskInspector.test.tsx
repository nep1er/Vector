import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { root, tag, todo } from '../test/kanban';
import type { TaskNode } from '../types';
import TaskInspector from './TaskInspector';

const manager = { id: 21, project_id: 1, name: 'Руководитель', rights: ['EXECUTE'] };
const observer = { id: 22, project_id: 1, name: 'Наблюдатель', rights: ['READ'] };
const task = { ...root, tags: [tag], visible_roles: [manager], start_date: '2026-03-01T00:00:00Z', end_date: '2026-03-15T23:59:59Z' };
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
beforeEach(() => {
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

function open(canEdit = true, selected: TaskNode = task) {
  const onChanged = vi.fn(async () => {});
  const onClose = vi.fn();
  const onOpen = vi.fn();
  render(<TaskInspector task={selected} canEdit={canEdit} projectTags={[tag, { ...tag, id: 19, name: 'Проверка' }]}
    projectRoles={[manager, observer]} onChanged={onChanged} onClose={onClose} onOpen={onOpen} />);
  return { onChanged, onClose, onOpen };
}

it('проверяет обязательные поля, порядок дат и отправляет изменённые значения', async () => {
  const updateTitle = vi.spyOn(api.tasks, 'updateTitle').mockResolvedValue(task);
  const updateDates = vi.spyOn(api.tasks, 'updateDates').mockResolvedValue(task);
  const { onChanged } = open();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Сохранить' }).disabled).toBe(true);
  change('Название', ' ');
  click('Сохранить');
  expect(screen.getByText('Название не может быть пустым')).toBeTruthy();
  change('Название', ' План поставки ');
  change('Начало', '');
  click('Сохранить');
  expect(screen.getByText('Укажите даты начала и окончания')).toBeTruthy();
  change('Начало', '2026-03-17');
  click('Сохранить');
  expect(screen.getByText('Дата начала позже даты окончания')).toBeTruthy();
  expect(updateTitle).not.toHaveBeenCalled();
  change('Окончание', '2026-03-20');
  click('Сохранить');
  await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
  expect(updateTitle).toHaveBeenCalledWith(5, 'План поставки');
  expect(updateDates).toHaveBeenCalledWith(5, '2026-03-17T00:00:00.000Z', '2026-03-20T23:59:59.000Z');
});

it('показывает отказ смены статуса и применяет изменения тегов и видимости', async () => {
  const status = vi.spyOn(api.tasks, 'setStatus').mockRejectedValueOnce(new Error('Статус запрещён')).mockResolvedValue(task);
  const tags = vi.spyOn(api.taskTags, 'setForTask').mockResolvedValue([]);
  const visibility = vi.spyOn(api.tasks, 'setVisibility').mockResolvedValue([]);
  const { onChanged } = open();
  change('Статус', '1');
  expect(await screen.findByText('Статус запрещён')).toBeTruthy();
  change('Статус', '2');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(status.mock.calls).toEqual([[5, 1], [5, 2]]);
  click('Убрать тег Релиз');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  expect(tags).toHaveBeenLastCalledWith(5, []);
  click('Добавить тег');
  click('Проверка');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(3));
  expect(tags).toHaveBeenLastCalledWith(5, [8, 19]);
  fireEvent.keyDown(document, { key: 'Escape' });
  click('Убрать роль Руководитель');
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(4));
  expect(visibility).toHaveBeenLastCalledWith(5, []);
  click('Выбрать, кто видит задачу');
  click('Наблюдатель');
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith(5, [21, 22]));
});

it('предупреждает об удалении вложенных задач и обрабатывает отказ', async () => {
  const remove = vi.spyOn(api.tasks, 'remove').mockRejectedValueOnce(new Error('Не удалось удалить'))
    .mockResolvedValue({ message: 'ok' });
  const { onChanged, onClose } = open();
  click('Удалить');
  expect(screen.getByText(/Вложенные задачи тоже будут удалены/)).toBeTruthy();
  click('Отмена');
  expect(remove).not.toHaveBeenCalled();
  click('Удалить');
  click('Удалить');
  expect(await screen.findByText('Не удалось удалить')).toBeTruthy();
  click('Удалить');
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(onChanged).toHaveBeenCalledOnce();
});

it('наблюдатель может открыть доску, но поля и действия редактирования закрыты', () => {
  const { onOpen } = open(false, { ...todo, visible_roles: [], tags: [] });
  expect(screen.getByLabelText<HTMLInputElement>('Название').disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Удалить' })).toBeNull();
  expect(screen.getByText('Все')).toBeTruthy();
  click('Открыть доску');
  expect(onOpen).toHaveBeenCalledWith(todo);
});
