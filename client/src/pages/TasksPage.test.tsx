import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { MyTasksProject } from '../types';
import TasksPage from './TasksPage';

const data: MyTasksProject[] = [{
  project: { id: 8, title: 'Документация' },
  items: [{
    id: 41, task_id: 41, kind: 'task', type: 'ROADMAP', title: 'План релиза',
    due_date: '2026-04-04T20:00:00Z', bucket: 'overdue', status_id: 3, mine: false, targeted: false,
  }, {
    id: 42, task_id: 42, kind: 'task', type: 'TODO', title: 'Доска тестов',
    due_date: null, bucket: 'current', status_id: null, mine: false, targeted: true,
  }, {
    id: 9, task_id: 42, kind: 'card', type: 'CARD', title: 'Написать тесты',
    parent_title: 'Доска тестов', column_title: 'В работе',
    due_date: '2026-04-05T20:00:00Z', bucket: 'soon', status_id: null, mine: true, targeted: false,
  }],
}];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-05T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function open() {
  render(<MemoryRouter><TasksPage /></MemoryRouter>);
}

it('показывает загрузку, затем пустую группу', async () => {
  vi.spyOn(api.myTasks, 'list').mockResolvedValue([]);
  open();
  expect(screen.getByRole('status').textContent).toBe('Загрузка задач…');
  expect(await screen.findByText('Здесь пока нет задач')).toBeTruthy();
});

it.each([
  [new Error('Нет сети'), 'Нет сети'],
  [null, 'Не удалось загрузить задачи'],
])('показывает отказ загрузки', async (error, message) => {
  vi.spyOn(api.myTasks, 'list').mockRejectedValue(error);
  open();
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(screen.queryByRole('group', { name: 'Группы по срокам' })).toBeNull();
});

it('группирует по срокам и строит ссылки на этапы, доски и карточки', async () => {
  vi.spyOn(api.myTasks, 'list').mockResolvedValue(data);
  open();
  const roadmap = await screen.findByRole('link', { name: /План релиза/ });
  expect(roadmap.getAttribute('href')).toBe('/projects/8/roadmap/41');
  expect(roadmap.textContent).toContain('Просрочено');
  expect(screen.queryByText('Написать тесты')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /Ближайшие 3 дня/ }));
  const card = screen.getByRole('link', { name: /Написать тесты/ });
  expect(card.getAttribute('href')).toBe('/projects/8/todo/42?card=9');
  expect(card.textContent).toContain('Сегодня');
  expect(card.textContent).toContain('Вы исполнитель');

  fireEvent.click(screen.getByRole('button', { name: /Позже и без срока/ }));
  const board = screen.getByRole('link', { name: /Доска тестов/ });
  expect(board.getAttribute('href')).toBe('/projects/8/todo/42');
  expect(board.textContent).toContain('Без срока');
  expect(board.textContent).toContain('Для вашей роли');
});

it('ищет по названию колонки и сбрасывает поиск и фильтр роли', async () => {
  vi.spyOn(api.myTasks, 'list').mockResolvedValue(data);
  open();
  await screen.findByText('План релиза');
  const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Найти задачу' });
  const mine = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Мои и для моей роли' });
  fireEvent.change(search, { target: { value: ' В РАБОТЕ ' } });
  expect(screen.getByText('Написать тесты')).toBeTruthy();
  expect(screen.queryByText('План релиза')).toBeNull();
  fireEvent.change(search, { target: { value: 'релиза' } });
  fireEvent.click(mine);
  expect(screen.getByText('Задачи не найдены')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
  expect(search.value).toBe('');
  expect(mine.checked).toBe(false);
  expect(screen.getByText('План релиза')).toBeTruthy();
});
