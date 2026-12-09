import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { Project } from '../types';
import ProjectsPage from './ProjectsPage';

const project: Project = { id: 17, title: 'Vector', description: 'Годовой план', created_at: '2026-01-01T12:00:00Z' };
const other: Project = { ...project, id: 23, title: 'Поддержка', avatar_url: '/uploads/project-avatars/test.png', description: null };

afterEach(() => vi.restoreAllMocks());

function open() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route index element={<ProjectsPage />} />
        <Route path="projects/17" element={<h1>План проекта</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

it('показывает загрузку и пустой список', async () => {
  vi.spyOn(api.projects, 'list').mockResolvedValue([]);
  open();
  expect(screen.getByRole('list', { busy: true })).toBeTruthy();
  expect(await screen.findByRole('heading', { name: 'Проектов пока нет' })).toBeTruthy();
  expect(screen.queryByRole('textbox', { name: 'Найти проект' })).toBeNull();
});

it('фильтрует проекты по названию и описанию без учёта регистра', async () => {
  vi.spyOn(api.projects, 'list').mockResolvedValue([project, other]);
  const { container } = open();
  expect(await screen.findByText('Всего проектов: 2')).toBeTruthy();
  expect(screen.getByText('Без описания')).toBeTruthy();
  expect(container.querySelector('.tile-img')?.getAttribute('src')).toContain(other.avatar_url);
  const search = screen.getByRole('textbox', { name: 'Найти проект' });
  for (const value of [' VeCtOr ', 'ГОДОВОЙ']) {
    fireEvent.change(search, { target: { value } });
    expect(screen.getByRole('link').getAttribute('href')).toBe('/projects/17');
    expect(screen.queryByText('Поддержка')).toBeNull();
  }
  fireEvent.change(search, { target: { value: 'другое' } });
  expect(screen.getByText('Ничего не найдено.')).toBeTruthy();
});

it.each([
  [new Error('Ошибка сети'), 'Ошибка сети'],
  [null, 'Не удалось загрузить проекты'],
])('после ошибки загрузки позволяет получить список повторно', async (error, message) => {
  const list = vi.spyOn(api.projects, 'list').mockRejectedValueOnce(error).mockResolvedValue([project]);
  open();
  expect(await screen.findByText(message)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText(project.title)).toBeTruthy();
  expect(screen.queryByText(message)).toBeNull();
  expect(list).toHaveBeenCalledTimes(2);
});

it('открывает главную RoadMap после создания проекта', async () => {
  vi.spyOn(api.projects, 'list').mockResolvedValue([]);
  vi.spyOn(api.projects, 'create').mockResolvedValue(project);
  open();
  await screen.findByText('Проектов пока нет');
  fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));
  let dialog = screen.getByRole('dialog', { name: 'Новый проект' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Создать проект' }));
  dialog = screen.getByRole('dialog', { name: 'Новый проект' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Название' }), { target: { value: 'Vector' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Создать проект' }));
  expect(await screen.findByRole('heading', { name: 'План проекта' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});
