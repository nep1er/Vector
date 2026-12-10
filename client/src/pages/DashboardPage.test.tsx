import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { DashboardData, DashTask } from '../types';
import DashboardPage from './DashboardPage';

const date = '2026-03-09T12:00:00Z';
const overdue: DashTask = { id: 12, title: 'Проверка', type: 'ROADMAP', status_id: 3, end_date: date, parent_roadmap_id: 1, days_late: 12 };
const todo: DashTask = { ...overdue, id: 13, title: 'Карточки релиза', type: 'TODO' };
const empty: DashboardData = {
  generated_at: date, tasks: { total: 0, roadmaps: 0, todos: 0, done: 0, overdue: 0, no_dates: 0, by_status: {} },
  overdue_list: [], soon_list: [], weeks: [], cards: { total: 0, done: 0, overdue: 0, unassigned: 0 },
  people: [], todo_progress: [], shifts: { count: 0, days: 0, tasks: 0, last_at: null },
};
const report: DashboardData = {
  ...empty, tasks: { total: 4, roadmaps: 3, todos: 1, done: 1, overdue: 2, no_dates: 1, by_status: { 3: 1 } },
  cards: { total: 2, done: 1, overdue: 1, unassigned: 1 },
  weeks: [2, 9, 16, 23, 30].map((day, i) => ({ start: '2026-03-' + String(day).padStart(2, '0'), done: i, open: i % 2 })),
  people: [{ id: 20, user_id: 10, username: 'Анна', avatar_url: null, assigned: 3, done: 1, overdue: 1 }],
  overdue_list: [overdue], soon_list: [todo], todo_progress: [{ ...todo, id: 14, title: 'Доска', cards_done: 1, cards_total: 4, end_date: null }],
  shifts: { count: 1, tasks: 2, days: 2, last_at: date },
};

function open() {
  return render(<MemoryRouter initialEntries={['/projects/8/dashboard']}><Routes>
    <Route path="/projects/:projectId/dashboard" element={<DashboardPage />} />
  </Routes></MemoryRouter>);
}
afterEach(() => vi.restoreAllMocks());

it('рассчитывает показатели и ссылки, обновляет данные по запросу', async () => {
  const get = vi.spyOn(api.dashboard, 'get').mockResolvedValueOnce(report).mockResolvedValue(empty);
  vi.spyOn(api.projects, 'get').mockResolvedValue({ id: 8, title: 'Vector', description: null, created_at: date, permissions: ['EXECUTE'] });
  open();
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  expect(await screen.findByText('25%', { selector: 'b' })).toBeTruthy();
  expect(screen.getByText('50%')).toBeTruthy();
  expect(screen.getByText('12 дней')).toBeTruthy();
  expect(screen.getByText('дня суммарно')).toBeTruthy();
  expect(screen.getByText('1/3')).toBeTruthy();
  expect(screen.getByText('Сейчас')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Проверка' }).getAttribute('href')).toBe('/projects/8/roadmap/12');
  expect(screen.getByRole('link', { name: 'Карточки релиза' }).getAttribute('href')).toBe('/projects/8/todo/13');
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  expect(await screen.findByText('Просроченных задач нет.')).toBeTruthy();
  expect(screen.getByText('Участников нет.')).toBeTruthy();
  expect(get.mock.calls).toEqual([[8], [8]]);
});

it('при отказе API оставляет ссылку на проект', async () => {
  vi.spyOn(api.dashboard, 'get').mockRejectedValue(new Error('Недостаточно прав'));
  vi.spyOn(api.projects, 'get').mockRejectedValue(new Error('Нет проекта'));
  open();
  expect(await screen.findByText('Недостаточно прав')).toBeTruthy();
  expect(screen.getByRole('link', { name: /К проекту/ }).getAttribute('href')).toBe('/projects/8');
});
