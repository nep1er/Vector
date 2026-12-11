import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { useAuth } from '../auth/AuthContext';
import { members, tag } from '../test/kanban';
import type { Invitation, ProjectDetails, ProjectRole } from '../types';
import AddMemberModal from './AddMemberModal';
import ProjectSettingsModal from './ProjectSettingsModal';
import type { SettingsTab } from './ProjectSettingsModal';

vi.mock('../auth/AuthContext', () => ({ useAuth: vi.fn() }));
const project: ProjectDetails = { id: 1, title: 'Vector', description: 'План', created_at: '2026-03-08T12:00:00Z', permissions: ['ADMIN'] };
const reader: ProjectRole = { id: 2, project_id: 1, name: 'Читатель', rights: ['READ'] };
const writer: ProjectRole = { id: 3, project_id: 1, name: 'Участник', rights: ['WRITE'] };
const people = [{ ...members[0], roles: [reader] }, { ...members[1], roles: [reader, writer] }];
const invite: Invitation = {
  id: 91,
  created_at: '2026-03-08T12:00:00Z',
  invitee: 'Новый участник',
  invitee_email: 'new@example.test',
  invitee_avatar_url: null,
  inviter_name: 'Анна',
};
const modal = () => within(screen.getByRole('dialog'));
const click = (name: string | RegExp) => fireEvent.click(modal().getByRole('button', { name }));
const change = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 3, username: 'Анна', email: 'anna@example.test' },
    loading: false, login: vi.fn(), register: vi.fn(), updateUser: vi.fn(), logout: vi.fn() });
  vi.spyOn(api.roles, 'listByProject').mockResolvedValue([reader, writer]);
  vi.spyOn(api.roles, 'accessRights').mockResolvedValue([{ id: 5, name: 'READ' }, { id: 6, name: 'WRITE' }]);
  vi.spyOn(api.projects, 'participants').mockResolvedValue(people);
  vi.spyOn(api.projects, 'invitations').mockResolvedValue([invite]);
  vi.spyOn(api.taskTags, 'listByProject').mockResolvedValue([{ ...tag, tasks_count: 2 }]);
});
afterEach(() => vi.restoreAllMocks());

function open(initialTab: SettingsTab = 'general', canManage = true) {
  const onSaved = vi.fn(async () => {});
  const onClose = vi.fn();
  const app = render(<MemoryRouter initialEntries={['/settings']}><Routes>
    <Route path="/settings" element={<ProjectSettingsModal project={project} initialTab={initialTab}
      canManage={canManage} onClose={onClose} onSaved={onSaved} />} />
    <Route path="/" element={<h1>Список проектов</h1>} />
  </Routes></MemoryRouter>);
  return { ...app, onSaved, onClose };
}

it('проверяет название и сохраняет нормализованные общие настройки', async () => {
  const update = vi.spyOn(api.projects, 'update').mockRejectedValueOnce(new Error('Конфликт'))
    .mockResolvedValue(project);
  const { onSaved } = open();
  change(modal().getByLabelText('Название'), ' ');
  click('Сохранить');
  expect(modal().getByText('Введите название проекта')).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
  change(modal().getByLabelText('Название'), ' Новый Vector ');
  change(modal().getByLabelText('Описание'), ' Подготовка ');
  click('Сохранить');
  expect(await modal().findByText('Конфликт')).toBeTruthy();
  click('Сохранить');
  expect(await modal().findByText('Сохранено')).toBeTruthy();
  expect(update).toHaveBeenLastCalledWith(1, { title: 'Новый Vector', description: 'Подготовка' });
  expect(onSaved).toHaveBeenCalledOnce();
});

it('валидирует файл аватара, загружает его и возвращает заглушку при удалении', async () => {
  const upload = vi.spyOn(api.projects, 'uploadAvatar').mockResolvedValue({ ...project, avatar_url: '/uploads/project-avatars/test.png' });
  const remove = vi.spyOn(api.projects, 'removeAvatar').mockResolvedValue(project);
  const { container } = open();
  const input = container.querySelector<HTMLInputElement>('input[type=file]')!;
  fireEvent.change(input, { target: { files: [new File(['bad'], 'avatar.txt', { type: 'text/plain' })] } });
  expect(modal().getByText(/Нужна картинка/)).toBeTruthy();
  expect(upload).not.toHaveBeenCalled();
  const png = new File(['image'], 'avatar.png', { type: 'image/png' });
  fireEvent.change(input, { target: { files: [png] } });
  expect(await modal().findByRole('button', { name: 'Заменить' })).toBeTruthy();
  click('Убрать');
  expect(await modal().findByRole('button', { name: 'Загрузить' })).toBeTruthy();
  expect(upload).toHaveBeenCalledWith(1, png);
  expect(remove).toHaveBeenCalledWith(1);
});

it('требует название перед удалением проекта и обрабатывает отказ', async () => {
  const remove = vi.spyOn(api.projects, 'remove').mockRejectedValueOnce(new Error('Нет доступа'))
    .mockResolvedValue({ message: 'ok', id: '1' });
  open();
  const deleteButton = modal().getByRole<HTMLButtonElement>('button', { name: 'Удалить проект' });
  expect(deleteButton.disabled).toBe(true);
  change(modal().getByPlaceholderText('Vector'), 'Vector');
  fireEvent.click(deleteButton);
  expect(await modal().findByText('Нет доступа')).toBeTruthy();
  fireEvent.click(deleteButton);
  expect(await screen.findByRole('heading', { name: 'Список проектов' })).toBeTruthy();
  expect(remove.mock.calls).toEqual([[1], [1]]);
});

it('для наблюдателя открывает общую вкладку и требует подтверждения выхода', async () => {
  const leave = vi.spyOn(api.projects, 'leave').mockRejectedValueOnce(new Error('Выход отклонён'))
    .mockResolvedValue({ message: 'ok' });
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  open('roles', false);
  expect(screen.getByRole('dialog', { name: 'О проекте' })).toBeTruthy();
  expect(modal().getAllByRole('tab').length).toBe(2);
  expect(modal().queryByRole('button', { name: 'Сохранить' })).toBeNull();
  click('Покинуть проект');
  expect(leave).not.toHaveBeenCalled();
  click('Покинуть проект');
  expect(await modal().findByText('Выход отклонён')).toBeTruthy();
  click('Покинуть проект');
  expect(await screen.findByRole('heading', { name: 'Список проектов' })).toBeTruthy();
});

it('создаёт, переименовывает и удаляет роль, изменяет права', async () => {
  const add = vi.spyOn(api.roles, 'create').mockResolvedValue(writer);
  const rename = vi.spyOn(api.roles, 'rename').mockResolvedValue(reader);
  const grant = vi.spyOn(api.roles, 'addRight').mockResolvedValue(undefined);
  const revoke = vi.spyOn(api.roles, 'removeRight').mockResolvedValue(undefined);
  const remove = vi.spyOn(api.roles, 'remove').mockResolvedValue({ message: 'ok' });
  const { onSaved } = open('roles');
  const currentName = await modal().findByDisplayValue('Читатель');
  change(currentName, ' Новое имя ');
  fireEvent.blur(currentName);
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(rename).toHaveBeenCalledWith(2, 'Новое имя');
  fireEvent.click(modal().getByRole('checkbox', { name: 'Читатель: Запись' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(grant).toHaveBeenCalledWith(2, 6);
  fireEvent.click(modal().getByRole('checkbox', { name: 'Читатель: Просмотр' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(3));
  expect(revoke).toHaveBeenCalledWith(2, 5);
  change(modal().getByLabelText('Название новой роли'), ' Редактор ');
  click('Добавить роль');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(4));
  expect(add).toHaveBeenCalledWith(1, 'Редактор');
  click('Удалить роль Читатель');
  await waitFor(() => expect(remove).toHaveBeenCalledWith(2));
});

it('управляет приглашениями и ролями участников, последнюю роль снять нельзя', async () => {
  const send = vi.spyOn(api.projects, 'invite').mockResolvedValue(invite);
  const revokeInvite = vi.spyOn(api.projects, 'cancelInvitation').mockResolvedValue({ message: 'ok' });
  const addRole = vi.spyOn(api.projects, 'addParticipantRole').mockResolvedValue([reader, writer]);
  const removeRole = vi.spyOn(api.projects, 'removeParticipantRole').mockResolvedValue([reader]);
  const removeUser = vi.spyOn(api.projects, 'removeParticipant').mockResolvedValue({ message: 'ok' });
  const { onSaved } = open('members');
  expect((await modal().findByRole<HTMLButtonElement>('button', { name: 'Снять роль «Читатель» с Анна' })).disabled).toBe(true);
  click('Добавить роль: Анна');
  click('Участник');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(addRole).toHaveBeenCalledWith(1, 3, 3);
  fireEvent.keyDown(document, { key: 'Escape' });
  click('Снять роль «Участник» с Олег');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(removeRole).toHaveBeenCalledWith(1, 4, 3);
  change(modal().getByPlaceholderText('E-mail или имя пользователя'), ' new@example.test ');
  click('Пригласить');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(3));
  expect(send).toHaveBeenCalledWith(1, 'new@example.test');
  click('Отозвать');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(4));
  expect(revokeInvite).toHaveBeenCalledWith(1, 91);
  click('Удалить участника Олег');
  await waitFor(() => expect(removeUser).toHaveBeenCalledWith(1, 4));
});

it('добавляет, обновляет и удаляет теги задач', async () => {
  const create = vi.spyOn(api.taskTags, 'create').mockResolvedValue(tag);
  const save = vi.spyOn(api.taskTags, 'update').mockResolvedValue(tag);
  const remove = vi.spyOn(api.taskTags, 'remove').mockResolvedValue({ message: 'ok' });
  const { onSaved } = open('tags');
  const name = await modal().findByLabelText('Название тега');
  change(name, ' Новый тег ');
  change(modal().getByLabelText('Цвет тега Релиз'), '#112233');
  click('Сохранить');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(save).toHaveBeenCalledWith(8, { name: 'Новый тег', colorCode: '#112233' });
  change(modal().getByPlaceholderText('Название нового тега'), ' Проверка ');
  click('Создать');
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(create).toHaveBeenCalledWith(1, 'Проверка', expect.stringMatching(/^#/));
  click('Удалить тег Релиз');
  await waitFor(() => expect(remove).toHaveBeenCalledWith(8));
});

it('валидирует приглашение и сообщает о результате в отдельной форме', async () => {
  const send = vi.spyOn(api.projects, 'invite').mockRejectedValueOnce(new Error('Не найден'))
    .mockResolvedValue(invite);
  const onInvited = vi.fn();
  const onClose = vi.fn();
  render(<AddMemberModal projectId={1} onInvited={onInvited} onClose={onClose} />);
  click('Пригласить');
  expect(modal().getByText('Введите e-mail или имя пользователя')).toBeTruthy();
  change(modal().getByRole('textbox'), ' Анна ');
  click('Пригласить');
  expect(await modal().findByText('Не найден')).toBeTruthy();
  click('Пригласить');
  expect(await modal().findByText('Приглашение отправлено: Анна')).toBeTruthy();
  expect(send).toHaveBeenLastCalledWith(1, 'Анна');
  expect(onInvited).toHaveBeenCalledOnce();
});
