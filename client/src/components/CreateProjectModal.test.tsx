import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { Project } from '../types';
import CreateProjectModal from './CreateProjectModal';

const project: Project = {
  id: 11,
  title: 'Vector',
  description: null,
  created_at: '2026-01-01T12:00:00Z',
};

afterEach(() => vi.restoreAllMocks());

function open() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(<CreateProjectModal onClose={onClose} onCreated={onCreated} />);
  const submit = screen.getByRole('button', { name: 'Создать проект' });
  const title = screen.getByRole('textbox', { name: 'Название' });
  const description = screen.getByRole('textbox', { name: 'Описание (необязательно)' });
  return { onClose, onCreated, submit, title, description };
}

it.each([
  ['   ', 'Введите название проекта'],
  ['x'.repeat(151), 'Название не должно быть длиннее 150 символов'],
])('проверяет название до отправки запроса', (value, message) => {
  const create = vi.spyOn(api.projects, 'create').mockResolvedValue(project);
  const { onCreated, submit, title } = open();
  fireEvent.change(title, { target: { value } });
  fireEvent.click(submit);
  expect(screen.getByText(message)).toBeTruthy();
  expect(create).not.toHaveBeenCalled();
  expect(onCreated).not.toHaveBeenCalled();
});

it('передаёт обрезанные поля и возвращает созданный проект', async () => {
  const create = vi.spyOn(api.projects, 'create').mockResolvedValue(project);
  const { onCreated, submit, title, description } = open();
  fireEvent.change(title, { target: { value: '  Vector  ' } });
  fireEvent.change(description, { target: { value: '   ' } });
  fireEvent.click(submit);
  expect(create).toHaveBeenCalledWith('Vector', undefined);
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith(project));
});

it.each([
  [new Error('Сервер недоступен'), 'Сервер недоступен'],
  [null, 'Не удалось создать проект'],
])('показывает ошибку создания и разрешает повторить запрос', async (error, message) => {
  const create = vi.spyOn(api.projects, 'create').mockRejectedValueOnce(error).mockResolvedValue(project);
  const { onCreated, submit, title, description } = open();
  fireEvent.change(title, { target: { value: 'Vector' } });
  fireEvent.change(description, { target: { value: '  План  ' } });
  fireEvent.click(submit);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Создаём…' }).disabled).toBe(true);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(onCreated).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(create).toHaveBeenLastCalledWith('Vector', 'План');
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledExactlyOnceWith(project));
});

it('закрывает окно по Escape ровно один раз', () => {
  const { onClose } = open();
  fireEvent.keyDown(window, { key: 'Enter' });
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('закрывает окно по кнопке «Отмена»', () => {
  const { onClose } = open();
  fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
