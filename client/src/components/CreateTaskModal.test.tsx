import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { TaskNode } from '../types';
import CreateTaskModal from './CreateTaskModal';

const parent: TaskNode = {
  id: 8, project_id: 3, type: 'ROADMAP', title: 'План', start_date: '2026-03-02T00:00:00Z',
  end_date: '2026-03-08T23:59:59Z', parent_roadmap_id: null, status_id: 3, tags: [], visible_roles: [], children: [],
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function open(canRoadmap = true, canTodo = true) {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(<CreateTaskModal projectId={3} parent={parent} canRoadmap={canRoadmap} canTodo={canTodo} onClose={onClose} onCreated={onCreated} />);
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Создать' });
  const title = screen.getByLabelText<HTMLInputElement>('Название');
  const start = screen.getByLabelText<HTMLInputElement>('Начало');
  const end = screen.getByLabelText<HTMLInputElement>('Окончание');
  return { onClose, onCreated, submit, title, start, end };
}

it('ограничивает период датами родителя и создаёт RoadMap с датами в UTC', async () => {
  const create = vi.spyOn(api.tasks, 'createRoadmapStage').mockResolvedValue(parent);
  const { onCreated, submit, title, start, end } = open(true, false);
  expect(start.value).toBe('2026-03-02');
  expect(end.value).toBe('2026-03-08');
  expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'ToDo' }).disabled).toBe(true);
  fireEvent.change(title, { target: { value: ' Этап ' } });
  fireEvent.click(submit);
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledWith(3, {
    title: 'Этап', startDate: '2026-03-02T00:00:00.000Z',
    endDate: '2026-03-08T23:59:59.000Z', parentRoadmapId: 8,
  });
});

it('для пользователя с правом WRITE выбирает ToDo и блокирует выбор RoadMap', async () => {
  const create = vi.spyOn(api.tasks, 'createTodo').mockResolvedValue({ ...parent, type: 'TODO' });
  const { onCreated, submit, title } = open(false, true);
  expect(screen.getByRole<HTMLButtonElement>('radio', { name: 'RoadMap' }).disabled).toBe(true);
  expect(screen.getByRole('radio', { name: 'ToDo' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.change(title, { target: { value: 'Доска' } });
  fireEvent.click(submit);
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledWith(3, 'Доска', 8, '2026-03-02T00:00:00.000Z', '2026-03-08T23:59:59.000Z');
});

it('можно сменить тип и повторить запрос после отказа API', async () => {
  const create = vi.spyOn(api.tasks, 'createTodo')
    .mockRejectedValueOnce(new Error('Укажите другой срок'))
    .mockResolvedValue({ ...parent, type: 'TODO' });
  const { onCreated, title, submit } = open();
  fireEvent.click(screen.getByRole('radio', { name: 'ToDo' }));
  expect(screen.getByRole('radio', { name: 'RoadMap' }).getAttribute('aria-checked')).toBe('false');
  fireEvent.click(screen.getByRole('radio', { name: 'RoadMap' }));
  fireEvent.click(screen.getByRole('radio', { name: 'ToDo' }));
  fireEvent.change(title, { target: { value: 'Доска' } });
  fireEvent.click(submit);
  expect(submit.disabled).toBe(true);
  expect(await screen.findByText('Укажите другой срок')).toBeTruthy();
  expect(onCreated).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
  expect(create).toHaveBeenCalledTimes(2);
});

it.each([
  [' ', '2026-03-02', '2026-03-08', 'Введите название'],
  ['Этап', '', '2026-03-08', 'Укажите даты начала и окончания'],
  ['Этап', '2026-03-08', '2026-03-03', 'Дата начала позже даты окончания'],
])('блокирует отправку при неверных данных формы', (name, from, to, message) => {
  const create = vi.spyOn(api.tasks, 'createRoadmapStage').mockResolvedValue(parent);
  const { title, start, end, submit } = open();
  fireEvent.change(title, { target: { value: name } });
  fireEvent.change(start, { target: { value: from } });
  fireEvent.change(end, { target: { value: to } });
  fireEvent.click(submit);
  expect(screen.getByText(message)).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
});

it('обрабатывает Escape одним вызовом onClose', () => {
  const { onClose } = open();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});
