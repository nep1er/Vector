import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, tokenStorage } from '../api';
import { AuthProvider } from '../auth/AuthContext';
import { ThemeProvider } from '../theme/ThemeContext';
import { card, columns, createdAt, members, root, tag } from '../test/kanban';
import type { CardComment, CardFile, ProjectDetails } from '../types';
import TodoPage from './TodoPage';

const project: ProjectDetails = { id: 1, title: 'Vector', description: 'План', created_at: createdAt, permissions: ['ADMIN'] };
const comment: CardComment = {
  id: 17, kanban_card_id: card.id, content: 'Проверка началась', created_at: createdAt, updated_at: null,
  author_id: 3, author_name: 'Анна', author_avatar_url: null,
};
const file: CardFile = {
  id: 15, kanban_card_id: card.id, name: 'план.pdf', kind: 'upload', uploaded_at: createdAt, url: null, size: 1024,
};
beforeEach(() => {
  tokenStorage.set('board-test-token');
  vi.spyOn(api.auth, 'me').mockResolvedValue({ id: 3, username: 'Анна', email: 'anna@example.test' });
  vi.spyOn(api.projects, 'get').mockResolvedValue(project);
  vi.spyOn(api.tasks, 'tree').mockResolvedValue([root]);
  vi.spyOn(api.projects, 'participants').mockResolvedValue(members);
  vi.spyOn(api.kanban, 'getBoard').mockResolvedValue(columns);
  vi.spyOn(api.kanbanTags, 'listByProject').mockResolvedValue([tag]);
  vi.spyOn(api.extensions, 'forProject').mockResolvedValue([]);
  vi.spyOn(api.kanban, 'comments').mockResolvedValue([comment]);
  vi.spyOn(api.kanban, 'cardFiles').mockResolvedValue([file]);
});
afterEach(() => vi.restoreAllMocks());

function open(path = '/projects/1/todo/6?card=31') {
  return render(<MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><Routes>
    <Route path="/projects/:projectId/todo/:todoId" element={<TodoPage />} />
  </Routes></AuthProvider></ThemeProvider></MemoryRouter>);
}
const panel = () => within(screen.getByRole('complementary', { name: 'Карточка' }));
const button = (name: string) => panel().getByRole('button', { name });
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

it('открывает карточку из URL, валидирует и сохраняет изменения', async () => {
  const update = vi.spyOn(api.kanban, 'updateCardDetails').mockResolvedValue({ ...card, title: 'Новый заголовок' });
  open();
  await screen.findByRole('complementary', { name: 'Карточка' }, { timeout: 3000 });
  const name = panel().getByLabelText('Название', { exact: true });
  change(name, ' ');
  fireEvent.click(button('Сохранить'));
  expect(screen.getByText('Введите название карточки')).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  change(name, ' Новый заголовок ');
  change(panel().getByPlaceholderText('Добавьте описание…'), '  Текст ');
  change(panel().getByLabelText('Срок'), '2026-03-12');
  fireEvent.click(button('Сохранить'));
  await waitFor(() => expect(update).toHaveBeenCalledWith(31, {
    title: 'Новый заголовок', description: 'Текст', workDate: '2026-03-12T00:00:00.000Z',
  }));
  fireEvent.click(button('Отменить'));
  expect((name as HTMLInputElement).value).toBe(card.title);
  fireEvent.keyDown(panel().getByPlaceholderText('Написать комментарий…'), { key: 'Escape' });
  expect(screen.getByRole('complementary', { name: 'Карточка' })).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('complementary', { name: 'Карточка' })).toBeNull();
});

it('добавляет, меняет и удаляет собственный комментарий', async () => {
  const add = vi.spyOn(api.kanban, 'addComment').mockResolvedValue(comment);
  const update = vi.spyOn(api.kanban, 'updateComment').mockResolvedValue(comment);
  const remove = vi.spyOn(api.kanban, 'deleteComment').mockResolvedValue({ message: 'ok' });
  open();
  await screen.findByText('Проверка началась');
  const textarea = panel().getByPlaceholderText('Написать комментарий…');
  change(textarea, '  Готово  ');
  fireEvent.click(button('Отправить'));
  await waitFor(() => expect((textarea as HTMLTextAreaElement).value).toBe(''));
  expect(add).toHaveBeenCalledWith(31, 'Готово');
  fireEvent.click(button('Изменить'));
  const editor = panel().getByDisplayValue('Проверка началась');
  change(editor, 'Обновлённый комментарий');
  fireEvent.click(button('Сохранить'));
  await waitFor(() => expect(update).toHaveBeenCalledWith(17, 'Обновлённый комментарий'));
  await screen.findByText('Проверка началась');
  fireEvent.click(button('Удалить'));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(17));
});

it('скачивает и добавляет вложения, подтверждает удаление карточки', async () => {
  const download = vi.spyOn(api.kanban, 'downloadCardFile').mockResolvedValue(undefined);
  const link = vi.spyOn(api.kanban, 'addCardLink').mockResolvedValue(file);
  const upload = vi.spyOn(api.kanban, 'uploadCardFile').mockResolvedValue(file);
  const remove = vi.spyOn(api.kanban, 'deleteCard').mockResolvedValue({ message: 'ok' });
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  const { container } = open();
  await screen.findByText('Проверка началась');
  fireEvent.click(panel().getByRole('tab', { name: /Вложения/ }));
  fireEvent.click(button('Скачать'));
  await waitFor(() => expect(download).toHaveBeenCalledWith(15, 'план.pdf'));
  const attachment = new File(['text'], 'документ.txt', { type: 'text/plain' });
  const fileInput = container.querySelector<HTMLInputElement>('.cp input[type=file]')!;
  fireEvent.change(fileInput, { target: { files: [attachment] } });
  await waitFor(() => expect(upload).toHaveBeenCalledWith(31, attachment));
  await waitFor(() => expect(button('Скачать').hasAttribute('disabled')).toBe(false));
  fireEvent.click(button('+ Добавить ссылку'));
  change(panel().getByPlaceholderText('https://…'), 'https://example.test/plan');
  fireEvent.click(button('Добавить'));
  await waitFor(() => expect(link).toHaveBeenCalledWith(31, 'https://example.test/plan'));
  await waitFor(() => expect(button('Удалить карточку').hasAttribute('disabled')).toBe(false));
  fireEvent.click(button('Удалить карточку'));
  expect(confirm).toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(button('Удалить карточку'));
  await waitFor(() => expect(remove).toHaveBeenCalledWith(31));
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Карточка' })).toBeNull());
});

it('показывает карточку наблюдателю без действий управления и сообщает об отсутствующей доске', async () => {
  vi.mocked(api.projects.get).mockResolvedValue({ ...project, permissions: ['READ'] });
  const { unmount } = open();
  await screen.findByText('Проверка началась');
  expect(panel().queryByRole('button', { name: 'Удалить карточку' })).toBeNull();
  expect(panel().queryByRole('button', { name: 'Отправить' })).toBeNull();
  expect(panel().getByLabelText<HTMLSelectElement>('Колонка').disabled).toBe(true);
  unmount();
  open('/projects/1/todo/999');
  expect(await screen.findByText(/Доска не найдена/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'К RoadMap проекта' }).getAttribute('href')).toBe('/projects/1');
});
