import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ThemeProvider } from '../theme/ThemeContext';
import type { ProjectDetails, TaskNode } from '../types';
import ProjectPage from './ProjectPage';

const project: ProjectDetails = {
  id: 8, title: 'Vector', description: null, created_at: '2026-03-01T10:00:00Z', permissions: ['ADMIN'],
};
const root: TaskNode = {
  id: 14, project_id: 8, type: 'ROADMAP', title: 'Главный план', start_date: '2026-03-01T00:00:00Z',
  end_date: '2026-03-31T23:59:59Z', parent_roadmap_id: null, status_id: 3, tags: [], visible_roles: [], children: [],
};
const stage: TaskNode = {
  ...root, id: 15, title: 'Этап проверки', start_date: '2026-03-03T00:00:00Z',
  end_date: '2026-03-05T23:59:59Z', parent_roadmap_id: 14,
};
const board: TaskNode = { ...stage, id: 16, type: 'TODO', title: 'Канбан' };
const tree = [{ ...root, children: [{ ...stage, children: [board] }, { ...board, id: 17, title: 'Доска команды' }] }];

beforeEach(() => {
  vi.spyOn(api.projects, 'get').mockResolvedValue(project);
  vi.spyOn(api.tasks, 'tree').mockResolvedValue(tree);
  vi.spyOn(api.projects, 'participants').mockResolvedValue([]);
  vi.spyOn(api.taskTags, 'listByProject').mockResolvedValue([]);
  vi.spyOn(api.roles, 'listByProject').mockResolvedValue([]);
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([]);
  vi.spyOn(api.storage, 'list').mockResolvedValue([]);
});
afterEach(() => vi.restoreAllMocks());

function open(path = '/projects/8') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <Routes>
          <Route path="/projects/:projectId" element={<ProjectPage />} />
          <Route path="/projects/:projectId/roadmap/:roadmapId" element={<ProjectPage />} />
          <Route path="/projects/:projectId/todo/:todoId" element={<h1>Доска ToDo</h1>} />
        </Routes>
      </ThemeProvider>
    </MemoryRouter>,
  );
}

it('администратор видит действия для управления и может открыть окно создания задачи', async () => {
  open();
  expect(screen.getByText('Загрузка…')).toBeTruthy();
  const create = await screen.findByRole('button', { name: 'Добавить задачу' });
  expect(screen.getByRole('button', { name: 'Добавить участника' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Дашборд' })).toBeTruthy();
  fireEvent.click(create);
  expect(screen.getByRole('dialog', { name: 'Новая задача' })).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('участник с READ видит план и может перейти к вложенному этапу и доске', async () => {
  vi.mocked(api.projects.get).mockResolvedValue({ ...project, permissions: ['READ'] });
  open();
  const clip = await screen.findByRole('button', { name: /Этап проверки/ });
  expect(screen.queryByRole('button', { name: 'Добавить задачу' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Добавить участника' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Дашборд' })).toBeNull();
  fireEvent.doubleClick(clip);
  expect(screen.getByRole('link', { name: 'Vector' }).getAttribute('href')).toBe('/projects/8');
  fireEvent.doubleClick(screen.getByRole('button', { name: /Канбан/ }));
  expect(screen.getByRole('heading', { name: 'Доска ToDo' })).toBeTruthy();
});

it('запрос недоступного этапа показывает возврат к главному плану', async () => {
  open('/projects/8/roadmap/99');
  expect(await screen.findByText(/Этап не найден/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'К главной RoadMap' }).getAttribute('href')).toBe('/projects/8');
});

it('отказ API отображается на странице проекта', async () => {
  vi.mocked(api.projects.get).mockRejectedValue(new Error('Нет доступа'));
  open();
  expect(await screen.findByText(/Нет доступа/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'К проектам' }).getAttribute('href')).toBe('/');
  expect(screen.queryByRole('button', { name: 'Добавить задачу' })).toBeNull();
});

it('при отказе сервера после перетаскивания показывает ошибку и восстанавливает прежнее положение этапа', async () => {
  const update = vi.spyOn(api.tasks, 'updateDates').mockRejectedValue(new Error('Сроки недоступны'));
  const { container } = open();
  const clip = await screen.findByRole<HTMLButtonElement>('button', { name: /Этап проверки/ });
  const track = container.querySelector('.timeline-scroll')!;
  vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 300));
  const originalLeft = clip.style.left;
  const pointer = (type: string, x: number) => new MouseEvent(type, { bubbles: true, clientX: x, button: 0 });
  fireEvent(clip, pointer('pointerdown', 120));
  fireEvent(window, pointer('pointermove', 168));
  expect(clip.style.left).not.toBe(originalLeft);
  fireEvent(window, pointer('pointerup', 168));
  expect((await screen.findByRole('alert')).textContent).toBe('Сроки недоступны');
  expect(update).toHaveBeenCalledWith(15, '2026-03-04T00:00:00.000Z', '2026-03-06T23:59:59.000Z', true);
  await waitFor(() => expect(clip.style.left).toBe(originalLeft));
  fireEvent.click(screen.getByRole('alert'));
  expect(screen.queryByRole('alert')).toBeNull();
});
