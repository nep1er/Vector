import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, mock, test } from 'node:test';
import { mockServerModule } from '../helpers/http.mjs';
import { listen } from '../helpers/listen.mjs';
import { createMemoryPostgres } from '../helpers/memoryPostgres.mjs';

const db = await createMemoryPostgres(
  new URL('../fixtures/workspace.sql', import.meta.url),
  new URL('../../db/migrations/007_task_shift_history.sql', import.meta.url),
  new URL('../../db/migrations/011_extension_data.sql', import.meta.url),
);
after(() => db.close());
const temp = await fs.mkdtemp(path.join(tmpdir(), 'vector-workspace-http-'));
process.env.STORAGE_DIR = path.join(temp, 'files');
after(() => fs.rm(temp, { recursive: true, force: true }));
const avatarRoot = fileURLToPath(new URL('../../uploads/', import.meta.url));
const isolateAvatar = (file) => file.startsWith(avatarRoot) ? path.join(temp, 'avatars', path.relative(avatarRoot, file)) : file;
mock.module('fs/promises', {
  defaultExport: {
    ...fs,
    mkdir: (file, options) => fs.mkdir(isolateAvatar(file), options),
    writeFile: (file, ...args) => fs.writeFile(isolateAvatar(file), ...args),
    unlink: (file) => fs.unlink(isolateAvatar(file)),
  },
});
mockServerModule('config/db.js', { pool: db.pool });
const removeProjectDir = mock.fn(async () => {});
const fileStore = await import('../../utils/fileStore.js');
const removeFile = mock.fn(fileStore.removeFile);
mockServerModule('utils/fileStore.js', { ...fileStore, removeProjectDir, removeFile });
process.env.JWT_SECRET = 'vector-workspace-http-test';
const { default: app } = await import('../../app.js');
const http = await listen(app);
after(() => http.close());
const { generateToken } = await import('../../middleware/authMiddleware.js');
const { UserRepository: users } = await import('../../db/UserRepository.js');
const { TaskRepository: tasks } = await import('../../db/TaskRepository.js');
const { TaskVisibilityRepository: visibility } = await import('../../db/TaskVisibilityRepository.js');
const { RoleRepository: roles } = await import('../../db/RoleRepository.js');
const { ProjectRepository: projects } = await import('../../db/ProjectRepository.js');
const { StorageRepository: storage } = await import('../../db/StorageRepository.js');
const { TaskTagRepository: taskTags } = await import('../../db/TaskTagRepository.js');
const { KanbanTagRepository: kanbanTags } = await import('../../db/KanbanTagRepository.js');
const { TodoRepository } = await import('../../db/TodoRepository.js');
const { InvitationRepository } = await import('../../db/InvitationRepository.js');
const { FriendRepository } = await import('../../db/FriendRepository.js');
const { NotificationRepository } = await import('../../db/NotificationRepository.js');
const { TaskShiftRepository } = await import('../../db/TaskShiftRepository.js');
const { DashboardRepository } = await import('../../db/DashboardRepository.js');
const { MyTasksRepository } = await import('../../db/MyTasksRepository.js');
const { CommentRepository } = await import('../../db/CommentRepository.js');
const { FileRepository } = await import('../../db/FileRepository.js');
const { ExtensionRepository } = await import('../../db/ExtensionRepository.js');

async function user(name) {
  const record = await users.createUser(name, name + '@example.test', 'fixture-hash');
  return { ...record, token: generateToken(record.id, record.email) };
}

async function call(actor, method, path, status = 200, payload) {
  const response = await fetch(http.url + '/api' + path, {
    method,
    headers: {
      ...(actor && { Authorization: 'Bearer ' + actor.token }),
      ...(payload !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(payload),
  });
  const data = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(data)}`);
  return data;
}

function project(owner, title) {
  return call(owner, 'POST', '/projects', 201, { title });
}

async function binary(actor, method, route, status, body, type = 'application/octet-stream') {
  const response = await fetch(http.url + '/api' + route, {
    method,
    headers: {
      Authorization: 'Bearer ' + actor.token,
      ...(body !== undefined && { 'Content-Type': type, 'X-File-Name': encodeURIComponent('Сводка.txt') }),
    },
    body,
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, status, `${method} ${route} — ${bytes.toString()}`);
  return response.headers.get('content-type')?.includes('application/json') ? JSON.parse(bytes.toString()) : bytes;
}

test('проекты и роли через HTTP соблюдают границы доступа и защищают последнего администратора', async () => {
  const owner = await user('workspace-owner');
  const observer = await user('workspace-observer');
  await call(null, 'GET', '/projects', 401);
  await call(owner, 'POST', '/projects', 400, { title: '' });
  await call(owner, 'POST', '/projects', 400, { title: 'x'.repeat(151) });
  const created = await project(owner, 'Рабочий проект');
  const base = '/projects/' + created.id;
  assert.deepEqual((await call(owner, 'GET', '/projects')).map((p) => p.id), [created.id]);
  await call(observer, 'GET', base, 403);
  await call(owner, 'PATCH', base, 400, { title: '  ' });
  assert.equal((await call(owner, 'PATCH', base, 200, { title: ' Годовой план ' })).title, 'Годовой план');
  await call(owner, 'POST', base + '/participants', 201, { userId: observer.id });
  const participants = await call(owner, 'GET', base + '/participants');
  const participant = participants.find((p) => p.user_id === observer.id);
  assert.equal(participant.roles[0].name, 'Наблюдатель');
  assert.deepEqual((await call(observer, 'GET', base)).permissions, ['READ']);
  await call(observer, 'PATCH', base, 403, { title: 'Недоступно' });
  const roleEndpoint = '/roles/project/' + created.id;
  const administrator = (await call(owner, 'GET', roleEndpoint)).find((p) => p.name === 'Администратор');
  await call(owner, 'DELETE', '/roles/' + administrator.id, 400);
  const editor = await call(owner, 'POST', roleEndpoint, 201, { name: ' Редактор ' });
  const write = (await call(owner, 'GET', '/roles/access-rights')).find((p) => p.name === 'WRITE');
  await call(owner, 'POST', '/roles/' + editor.id + '/rights', 201, { accessRightId: write.id });
  await call(owner, 'PATCH', '/roles/' + editor.id + '/name', 200, { name: 'Редактор плана' });
  const member = base + '/participants/' + observer.id;
  await call(owner, 'POST', member + '/roles', 201, { roleId: editor.id });
  assert.deepEqual(new Set((await call(observer, 'GET', base)).permissions), new Set(['READ', 'WRITE']));
  await call(owner, 'DELETE', member + '/roles/' + editor.id);
  await call(owner, 'PATCH', member + '/role', 400, { roleId: 'нет' });
  await call(owner, 'PATCH', member + '/role', 200, { roleId: editor.id });
  assert.deepEqual(await roles.getUserPermissionsInProject(observer.id, created.id), ['WRITE']);
  await call(owner, 'DELETE', member);
  await call(observer, 'GET', base, 403);
  await call(owner, 'DELETE', '/roles/' + editor.id);
  await call(owner, 'DELETE', base);
  assert.equal(await projects.findById(created.id), undefined);
  assert.ok(removeProjectDir.mock.calls.some((entry) => Number(entry.arguments[0]) === created.id));
});

test('RoadMap проверяет подтип родителя, изменяет даты и статус, фильтрует теги и видимость', async () => {
  const owner = await user('roadmap-manager');
  const observer = await user('roadmap-observer');
  const created = await project(owner, 'Работа с RoadMap');
  const other = await project(owner, 'Другой рабочий проект');
  await projects.addParticipantWithRole(created.id, observer.id);
  const prefix = '/tasks/projects/' + created.id;
  const root = (await call(owner, 'GET', prefix + '/tree'))[0];
  const date = (d) => '2026-03-' + String(d).padStart(2, '0') + 'T12:00:00Z';
  const stage = await call(owner, 'POST', prefix + '/roadmap', 201, { title: 'Этап', startDate: date(4), endDate: date(19) });
  const child = await call(owner, 'POST', prefix + '/roadmap', 201, { title: 'Вложенный', parentRoadmapId: stage.id, startDate: date(6), endDate: date(8) });
  const todo = await call(owner, 'POST', prefix + '/todo', 201, { title: 'Канбан', parentRoadmapId: stage.id });
  await call(owner, 'POST', prefix + '/roadmap', 400, { title: 'Неверный родитель', parentRoadmapId: todo.id });
  await call(owner, 'POST', '/tasks/projects/' + other.id + '/roadmap', 400, { title: 'Чужой родитель', parentRoadmapId: stage.id });
  await assert.rejects(tasks.validateNoCyclicDependency(stage.id, child.id), /Обнаружен цикл/);
  await call(observer, 'PATCH', '/tasks/' + child.id + '/title', 403, { title: 'Недоступно' });
  assert.equal((await call(owner, 'PATCH', '/tasks/' + child.id + '/title', 200, { title: ' Исправлено ' })).title, 'Исправлено');
  await call(owner, 'PATCH', '/tasks/' + child.id + '/subtype-title', 200, { type: 'ROADMAP', title: 'Подтип' });
  await call(owner, 'PATCH', '/tasks/' + stage.id + '/dates', 400, { startDate: date(10), endDate: date(19) });
  await call(owner, 'PATCH', '/tasks/' + stage.id + '/dates', 200, { startDate: date(5), endDate: date(20), shiftChildren: true });
  assert.equal(new Date((await tasks.findById(child.id)).start_date).getUTCDate(), 7);
  await call(owner, 'PATCH', '/tasks/' + child.id + '/status', 400, { statusId: 99 });
  await call(owner, 'PATCH', '/tasks/' + child.id + '/status', 200, { statusId: 1 });
  assert.ok((await call(owner, 'GET', '/tasks/statuses')).some((s) => s.code === 'DONE'));
  const tagBase = '/task-tags/project/' + created.id;
  const first = await call(owner, 'POST', tagBase, 201, { name: 'Срок', colorCode: '#102030' });
  const second = await call(owner, 'POST', tagBase, 201, { name: 'Релиз' });
  const tagPath = '/task-tags/tasks/' + child.id;
  await call(owner, 'PUT', tagPath, 200, { tagIds: [first.id, second.id, first.id] });
  assert.equal((await call(owner, 'GET', tagPath)).length, 2);
  const found = await call(owner, 'GET', prefix + '/search?tagIds=' + first.id + ',' + second.id + '&tagMode=all&statusIds=1');
  assert.deepEqual(found.map((task) => task.id), [child.id]);
  await call(owner, 'DELETE', tagPath + '/tags/' + first.id);
  assert.deepEqual((await call(owner, 'GET', tagPath)).map((tag) => tag.id), [second.id]);
  await call(owner, 'PATCH', '/task-tags/' + second.id, 200, { name: 'Релиз 2' });
  await call(owner, 'DELETE', '/task-tags/' + second.id);
  const adminRole = (await roles.getProjectRoles(created.id)).find((r) => r.name === 'Администратор');
  await call(owner, 'PUT', '/tasks/' + stage.id + '/visibility', 200, { roleIds: [adminRole.id] });
  assert.equal(await visibility.canSee(child.id, observer.id), false);
  assert.deepEqual((await call(observer, 'GET', prefix + '/tree'))[0].children, []);
  await call(owner, 'GET', prefix + '/search?tagIds=abc', 400);
  assert.deepEqual(await call(observer, 'GET', prefix + '/search?statusIds=1'), []);
  await call(owner, 'GET', '/tasks/' + stage.id + '/visibility');
  await call(owner, 'PUT', '/tasks/' + stage.id + '/visibility', 200, { roleIds: [] });
  assert.equal(await visibility.canSee(child.id, observer.id), true);
  await call(owner, 'DELETE', '/tasks/' + root.id, 400);
  await call(owner, 'DELETE', '/tasks/' + stage.id);
  assert.equal(await tasks.findById(child.id), undefined);
});

test('ограничения ролей сохраняют назначения при отказе и принимают передачу прав', async () => {
  const owner = await user('roles-transfer');
  const member = await user('roles-successor');
  const created = await project(owner, 'Права проекта');
  const assignment = await projects.addParticipantWithRole(created.id, member.id);
  const ownerId = await roles.participantIdByUser(created.id, owner.id);
  const base = '/roles/project/' + created.id;
  await call(owner, 'POST', base, 400, { name: ' ' });
  await call(owner, 'POST', base, 400, { name: 'x'.repeat(51) });
  const allRoles = await roles.getProjectRoles(created.id);
  const adminRole = allRoles.find((role) => role.name === 'Администратор');
  const viewerRole = allRoles.find((role) => role.name === 'Наблюдатель');
  const adminRight = (await roles.getAccessRights()).find((right) => right.name === 'ADMIN');
  await call(owner, 'DELETE', '/roles/' + adminRole.id + '/rights', 400, { accessRightId: adminRight.id });
  const ownerPath = '/projects/' + created.id + '/participants/' + owner.id;
  await call(owner, 'PATCH', ownerPath + '/role', 400, { roleId: viewerRole.id });
  assert.ok((await roles.getUserPermissionsInProject(owner.id, created.id)).includes('ADMIN'));
  await assert.rejects(roles.removeRoleFromParticipant(created.id, assignment.id, viewerRole.id), /хотя бы одна роль/);
  await assert.rejects(roles.removeRoleFromParticipant(created.id, assignment.id, adminRole.id), /нет такой роли/);
  await assert.rejects(roles.addRoleToParticipant(created.id, assignment.id, -1), /Роль не найдена/);
  await assert.rejects(roles.addRoleToParticipant(created.id, -1, viewerRole.id), /Участник не найден/);
  await assert.rejects(roles.setParticipantRole(created.id, assignment.id, -1), /Роль не найдена/);
  await assert.rejects(roles.setParticipantRole(created.id, -1, viewerRole.id), /Участник не найден/);
  await roles.setParticipantRole(created.id, assignment.id, adminRole.id);
  await roles.setParticipantRole(created.id, ownerId, viewerRole.id);
  assert.deepEqual(await roles.getUserPermissionsInProject(owner.id, created.id), ['READ']);
  assert.ok((await roles.getUserPermissionsInProject(member.id, created.id)).includes('ADMIN'));
});

test('проектное хранилище ограничивает доступ, валидирует ссылки и удаляет записи', async () => {
  const owner = await user('storage-manager');
  const observer = await user('storage-observer');
  const created = await project(owner, 'Хранилище');
  await projects.addParticipantWithRole(created.id, observer.id);
  const admin = (await roles.getProjectRoles(created.id)).find((r) => r.name === 'Администратор');
  const base = '/storage/project/' + created.id;
  const folder = await call(owner, 'POST', base, 201, { name: ' Документы ', roleIds: [admin.id] });
  assert.deepEqual(await call(observer, 'GET', base), []);
  assert.equal((await call(owner, 'GET', base))[0].name, 'Документы');
  const path = '/storage/' + folder.id;
  await call(observer, 'GET', path + '/visibility', 404);
  await call(owner, 'PUT', path + '/visibility', 200, { roleIds: [] });
  assert.equal((await call(observer, 'GET', base)).length, 1);
  await call(owner, 'PATCH', path, 200, { name: 'План' });
  await call(owner, 'POST', path + '/files', 400, { resourceType: 'LINK', name: 'Архив', resourcePath: 'ftp://example.test' });
  const file = await call(owner, 'POST', path + '/files', 201, { resourceType: 'LINK', name: 'План', resourcePath: 'https://example.test/plan' });
  await call(owner, 'PATCH', '/storage/files/' + file.id, 200, { name: 'Новый план' });
  assert.equal((await call(owner, 'GET', base))[0].files[0].name, 'Новый план');
  await call(owner, 'DELETE', '/storage/files/' + file.id);
  await call(owner, 'DELETE', path);
  assert.deepEqual(await call(owner, 'GET', base), []);
});

test('отклонённые изменения хранилища сохраняют роли и содержимое', async () => {
  const owner = await user('storage-validation');
  const created = await project(owner, 'Проверка хранилища');
  const other = await project(owner, 'Хранилище другого проекта');
  const foreign = (await roles.getProjectRoles(other.id))[0];
  const base = '/storage/project/' + created.id;
  await call(owner, 'POST', base, 400, { name: ' ' });
  await call(owner, 'POST', base, 400, { name: 'x'.repeat(101) });
  await call(owner, 'POST', base, 400, { name: 'Чужая роль', roleIds: [foreign.id] });
  assert.deepEqual(await call(owner, 'GET', base), []);
  const folder = await call(owner, 'POST', base, 201, { name: 'Документы', description: ' План ' });
  assert.equal(folder.description, 'План');
  const path = '/storage/' + folder.id;
  for (const roleIds of [null, ['incorrect'], [foreign.id]]) {
    await call(owner, 'PUT', path + '/visibility', 400, { roleIds });
  }
  assert.deepEqual(await call(owner, 'GET', path + '/visibility'), []);
  await call(owner, 'PATCH', path, 200, { description: ' Новое описание ' });
  await call(owner, 'PATCH', path, 400, { name: '' });
  await call(owner, 'POST', path + '/files', 400, { resourceType: 'FILE', name: 'Данные' });
  const link = await call(owner, 'POST', path + '/files', 201, {
    resourceType: 'LINK', name: 'План', resourcePath: 'https://example.test/plan',
  });
  const filePath = '/storage/files/' + link.id;
  await call(owner, 'PATCH', filePath, 400, { resourcePath: 'нет адреса' });
  const changed = await call(owner, 'PATCH', filePath, 200, { resourcePath: 'https://example.test/updated' });
  assert.equal(changed.resource_path, 'https://example.test/updated');
  const file = await storage.addUploadedFile(folder.id, 'Сводка', 'fixture-review.txt', owner.id);
  await call(owner, 'PATCH', '/storage/files/' + file.id, 400, { resourcePath: 'https://example.test/' });
  const renamed = await call(owner, 'PATCH', '/storage/files/' + file.id, 200, { name: 'Новая сводка' });
  assert.equal(renamed.resource_path, undefined);
  assert.equal(renamed.name, 'Новая сводка');
  await call(owner, 'DELETE', path);
  await call(owner, 'PATCH', filePath, 404, { name: 'План' });
  assert.equal(await storage.findFile(file.id), undefined);
  assert.ok(removeFile.mock.calls.some((entry) => entry.arguments[0] === 'fixture-review.txt'));
});

test('Канбан хранит порядок карточек, каскадные связи и разграничивает права на комментарии', async () => {
  const owner = await user('kanban-manager');
  const member = await user('kanban-member');
  const created = await project(owner, 'Канбан в работе');
  const participant = await projects.addParticipantWithRole(created.id, member.id, 'Участник');
  const todo = await call(owner, 'POST', '/tasks/projects/' + created.id + '/todo', 201, { title: 'Доска' });
  const other = await call(owner, 'POST', '/tasks/projects/' + created.id + '/todo', 201, { title: 'Другая доска' });
  const board = '/kanban/todo/' + todo.id + '/board';
  const [first, second, third] = await call(member, 'GET', board);
  assert.deepEqual([first, second, third].map((c) => c.column_title), ['К выполнению', 'В работе', 'Готово']);
  const column = await call(owner, 'POST', '/kanban/columns', 201, { todoTaskId: todo.id, title: ' Проверка ', position: 2 });
  assert.equal(column.position, 2);
  const columnPath = '/kanban/columns/' + column.id;
  await call(owner, 'PATCH', columnPath, 400, { color: 'white' });
  await call(owner, 'PATCH', columnPath, 200, { color: '#113355', position: 1, title: 'Ревью' });
  const tagBase = '/kanban-tags/project/' + created.id;
  const tag = await call(owner, 'POST', tagBase, 201, { name: 'Регрессия', colorCode: '#336699' });
  const createCard = (title, extra = {}) => call(owner, 'POST', '/kanban/cards', 201, { columnId: first.column_id, title, ...extra });
  const card = await createCard('Первый', { tagIds: [tag.id], participantIds: [participant.id], workDate: '2001-01-03T00:00:00Z' });
  const later = await createCard('Следующий');
  const last = await createCard('Последний');
  const cardPath = '/kanban/cards/' + card.id;
  const foreign = (await call(owner, 'GET', '/kanban/todo/' + other.id + '/board'))[0];
  await call(member, 'PATCH', cardPath + '/move', 400, { targetColumnId: foreign.column_id });
  await call(member, 'PATCH', cardPath + '/move', 200, { targetColumnId: column.id, index: 0 });
  const moved = await call(owner, 'GET', board);
  assert.deepEqual(moved[0].cards.map((entry) => entry.id), [card.id]);
  assert.deepEqual(moved.find((c) => c.column_id === first.column_id).cards.map((entry) => [entry.id, entry.position]), [[later.id, 1], [last.id, 2]]);
  await call(member, 'PATCH', cardPath + '/details', 403, { title: 'Изменение без прав' });
  await call(owner, 'PATCH', cardPath + '/details', 200, { title: ' Изменено ', description: ' План ' });
  await call(owner, 'PATCH', cardPath + '/details', 400, {});
  await call(owner, 'DELETE', cardPath + '/tags/' + tag.id);
  await call(owner, 'POST', cardPath + '/tags/' + tag.id, 201);
  await call(owner, 'DELETE', cardPath + '/participants', 200, { projectParticipantId: participant.id });
  await call(owner, 'POST', cardPath + '/participants', 201, { projectParticipantId: participant.id });
  const notification = await call(member, 'GET', '/my-tasks');
  assert.ok(notification.some((p) => p.items.some((x) => x.id === card.id && x.kind === 'card' && x.mine)));
  const comment = await call(member, 'POST', cardPath + '/comments', 201, { content: ' Готово ' });
  assert.equal(comment.content, 'Готово');
  const comments = '/kanban/comments/' + comment.id;
  await call(owner, 'PATCH', comments, 403, { content: 'Чужой текст' });
  assert.equal((await call(member, 'PATCH', comments, 200, { content: 'Исправлено' })).content, 'Исправлено');
  assert.equal((await call(owner, 'GET', cardPath + '/comments')).length, 1);
  await call(owner, 'DELETE', comments);
  await call(owner, 'POST', cardPath + '/files', 400, { url: 'пример' });
  const link = await call(owner, 'POST', cardPath + '/files', 201, { url: 'https://example.test/vector' });
  assert.equal((await call(owner, 'GET', cardPath + '/files'))[0].url, 'https://example.test/vector');
  await call(owner, 'DELETE', '/kanban/files/' + link.id);
  await call(owner, 'PATCH', cardPath + '/status', 200, { cardStatusId: 1 });
  const dashboard = await call(owner, 'GET', '/dashboard/projects/' + created.id);
  assert.equal(dashboard.cards.done, 1);
  await call(owner, 'DELETE', columnPath, 409);
  assert.equal((await call(owner, 'DELETE', columnPath + '?moveTo=' + second.column_id)).movedCards, 1);
  assert.equal((await call(owner, 'GET', board)).find((c) => c.column_id === second.column_id).cards[0].id, card.id);
  await call(owner, 'DELETE', cardPath);
  await call(owner, 'DELETE', '/kanban/columns/' + third.column_id);
});

test('Канбан откатывает карточки с чужими связями и сохраняет порядок после отказов', async () => {
  const owner = await user('kanban-validators');
  const member = await user('kanban-foreign-member');
  const created = await project(owner, 'Проверка карточек');
  const foreign = await project(owner, 'Чужие данные карточки');
  const participant = await projects.addParticipantWithRole(foreign.id, member.id);
  const tag = await call(owner, 'POST', '/kanban-tags/project/' + foreign.id, 201, { name: 'Другой проект' });
  const taskBase = '/tasks/projects/' + created.id;
  const [root] = await call(owner, 'GET', taskBase + '/tree');
  const todo = await call(owner, 'POST', taskBase + '/todo', 201, { title: 'План' });
  const board = '/kanban/todo/' + todo.id + '/board';
  await call(owner, 'GET', '/kanban/todo/' + root.id + '/board', 400);
  const columns = '/kanban/columns';
  await call(owner, 'POST', columns, 400, { todoTaskId: root.id, title: 'План' });
  await call(owner, 'POST', columns, 400, { todoTaskId: todo.id, title: ' ' });
  const first = await call(owner, 'POST', columns, 201, { todoTaskId: todo.id, title: 'Подготовка' });
  assert.equal(first.position, 4);
  const column = columns + '/' + first.id;
  await call(owner, 'PATCH', column, 200, { color: null });
  const cards = '/kanban/cards';
  const base = { columnId: first.id, title: 'Подготовить план' };
  await call(owner, 'POST', cards, 400, { ...base, title: 'x'.repeat(201) });
  await call(owner, 'POST', cards, 400, { ...base, tagIds: [tag.id] });
  await call(owner, 'POST', cards, 400, { ...base, participantIds: [participant.id] });
  assert.deepEqual((await call(owner, 'GET', board)).find((item) => item.column_id === first.id).cards, []);
  const firstCard = await call(owner, 'POST', cards, 201, { ...base, description: ' Описание ' });
  const secondCard = await call(owner, 'POST', cards, 201, { ...base, title: 'Проверить план' });
  const card = cards + '/' + firstCard.id;
  await call(owner, 'PATCH', card + '/move', 400, {});
  await call(owner, 'PATCH', card + '/move', 404, { targetColumnId: -1 });
  await call(owner, 'PATCH', card + '/move', 200, { targetColumnId: first.id, newStatusId: 1 });
  await call(owner, 'PATCH', card + '/details', 200, { description: null, workDate: null });
  await call(owner, 'POST', card + '/files', 400, {});
  await call(owner, 'POST', card + '/files', 400, { url: 'https://example.test/' + 'a'.repeat(512) });
  await call(owner, 'DELETE', column + '?moveTo=abc', 400);
  await call(owner, 'DELETE', column + '?moveTo=' + first.id, 400);
  assert.deepEqual((await call(owner, 'GET', board)).find((item) => item.column_id === first.id).cards.map((item) => item.id),
    [secondCard.id, firstCard.id]);
  await call(owner, 'DELETE', column + '?withCards=true');
  await call(owner, 'GET', card + '/files', 404);
});

test('заявки и приглашения меняют состояние только для надлежащего адресата', async () => {
  const owner = await user('social-owner');
  const recipient = await user('social-recipient');
  const third = await user('unrelated-user');
  await call(owner, 'POST', '/friends/requests', 400, { userId: owner.id });
  const sent = await call(owner, 'POST', '/friends/requests', 201, { identifier: recipient.email });
  await call(owner, 'POST', '/friends/requests', 409, { userId: recipient.id });
  assert.equal((await call(owner, 'GET', '/friends'))[0].direction, 'OUTGOING');
  assert.equal((await call(recipient, 'GET', '/friends'))[0].direction, 'INCOMING');
  await call(third, 'POST', '/friends/' + sent.id + '/accept', 404);
  await call(recipient, 'POST', '/friends/' + sent.id + '/accept');
  assert.equal((await call(owner, 'GET', '/friends'))[0].status, 'ACCEPTED');
  const created = await project(owner, 'Совместный проект');
  const invitations = '/projects/' + created.id + '/invitations';
  await call(owner, 'POST', invitations, 400, { identifier: '' });
  await call(owner, 'POST', invitations, 404, { identifier: 'никого' });
  const first = await call(owner, 'POST', invitations, 201, { identifier: recipient.email });
  await call(owner, 'POST', invitations, 409, { userId: recipient.id });
  assert.ok((await call(recipient, 'GET', '/invitations')).some((inv) => inv.id === first.id));
  assert.ok((await call(owner, 'GET', invitations)).some((inv) => inv.id === first.id));
  await call(third, 'POST', '/invitations/' + first.id + '/accept', 404);
  await call(recipient, 'POST', '/invitations/' + first.id + '/accept');
  assert.deepEqual((await call(recipient, 'GET', '/projects/' + created.id)).permissions, ['READ']);
  const second = await call(owner, 'POST', invitations, 201, { userId: third.id });
  await call(third, 'POST', '/invitations/' + second.id + '/decline');
  await call(third, 'GET', '/projects/' + created.id, 403);
  const queued = await call(owner, 'POST', invitations, 201, { identifier: 'future@example.test' });
  await call(owner, 'DELETE', invitations + '/' + queued.id);
  assert.equal((await call(owner, 'GET', invitations)).length, 0);
  await call(third, 'DELETE', '/friends/' + sent.id, 404);
  await call(owner, 'DELETE', '/friends/' + sent.id);
  assert.deepEqual(await call(recipient, 'GET', '/friends'), []);
});

test('настройки уведомлений разделяют папки и ограничивают операции владельцем', async () => {
  const owner = await user('notification-owner');
  const recipient = await user('notification-recipient');
  const sent = await call(owner, 'POST', '/friends/requests', 201, { userId: recipient.id });
  const main = '/notifications';
  const list = await call(recipient, 'GET', main);
  assert.equal(list.length, 1);
  assert.equal(list[0].payload.friend_id, sent.id);
  assert.deepEqual(await call(recipient, 'GET', main + '/unread-count'), { count: 1, hidden: 0 });
  await call(recipient, 'PUT', main + '/settings', 400, { irrelevant: true });
  await call(recipient, 'PUT', main + '/settings', 200, { INVITES: true });
  const preferences = await call(recipient, 'GET', main + '/settings');
  assert.equal(preferences.find((row) => row.category === 'INVITES').hidden, true);
  assert.deepEqual(await call(recipient, 'GET', main), []);
  assert.equal((await call(recipient, 'GET', main + '?folder=hidden&unread=true'))[0].id, list[0].id);
  await call(owner, 'PATCH', main + '/' + list[0].id + '/read', 404);
  await call(recipient, 'POST', main + '/read-all?folder=hidden');
  assert.deepEqual(await call(recipient, 'GET', main + '/unread-count'), { count: 0, hidden: 0 });
  await call(recipient, 'PATCH', main + '/' + list[0].id + '/read');
  await call(recipient, 'DELETE', main + '/' + list[0].id);
  assert.deepEqual(await call(recipient, 'GET', main + '?folder=hidden'), []);
});

test('предпросмотр переноса отклоняет несуществующую дату до расчёта', async () => {
  const owner = await user('shift-calendar');
  const created = await project(owner, 'Проверка календаря');
  const roadmap = await call(owner, 'POST', '/tasks/projects/' + created.id + '/roadmap', 201, {
    title: 'Весенний этап', startDate: '2026-02-01T12:00:00Z', endDate: '2026-03-20T12:00:00Z',
  });
  const preview = '/task-shifts/projects/' + created.id + '/preview';
  const payload = { roadmapId: roadmap.id, days: 2 };
  await call(owner, 'POST', preview, 200, { ...payload, fromDate: '2026-02-28' });
  await call(owner, 'POST', preview, 400, { ...payload, fromDate: '2026-02-31' });
});

test('загрузка, скачивание и удаление вложений согласуют базу и диск', async () => {
  const owner = await user('fixture-attachments');
  const reader = await user('fixture-attachments-reader');
  const outsider = await user('fixture-attachments-outsider');
  const created = await project(owner, 'Вложения');
  await projects.addParticipantWithRole(created.id, reader.id);
  const payload = Buffer.from('Байты контрольного вложения', 'utf8');
  const folder = await call(owner, 'POST', '/storage/project/' + created.id, 201, { name: 'Файлы для проверки' });
  const upload = '/storage/' + folder.id + '/upload';
  await binary(owner, 'POST', upload, 400, Buffer.alloc(0));
  await binary(reader, 'POST', upload, 403, payload);
  const file = await binary(owner, 'POST', upload, 201, payload);
  assert.equal(file.name, 'Сводка.txt');
  assert.equal(file.resource_path, undefined);
  const diskFile = await storage.findFile(file.id);
  const download = '/storage/files/' + file.id + '/download';
  assert.deepEqual(await binary(reader, 'GET', download, 200), payload);
  await binary(outsider, 'GET', download, 403);
  const link = await call(owner, 'POST', '/storage/' + folder.id + '/files', 201,
    { resourceType: 'LINK', name: 'Ссылка', resourcePath: 'https://example.test/plan' });
  await binary(reader, 'GET', '/storage/files/' + link.id + '/download', 400);
  await fs.unlink(fileStore.resolveKey(diskFile.resource_path));
  await binary(reader, 'GET', download, 404);
  await call(owner, 'DELETE', '/storage/files/' + file.id);
  assert.equal(await storage.findFile(file.id), undefined);

  const todo = await call(owner, 'POST', '/tasks/projects/' + created.id + '/todo', 201, { title: 'Доска с файлами' });
  const [col] = await call(owner, 'GET', '/kanban/todo/' + todo.id + '/board');
  const card = await call(owner, 'POST', '/kanban/cards', 201, { columnId: col.column_id, title: 'Изучить сводку' });
  const files = '/kanban/cards/' + card.id + '/files';
  await binary(owner, 'POST', files + '/upload', 400, Buffer.alloc(0));
  const attached = await binary(owner, 'POST', files + '/upload', 201, payload);
  assert.equal(attached.size, payload.length);
  const routes = '/kanban/files/' + attached.id;
  assert.deepEqual(await binary(reader, 'GET', routes + '/download', 200), payload);
  const publicLink = await call(owner, 'POST', files, 201, { filePath: 'https://example.test/plan' });
  await binary(reader, 'GET', '/kanban/files/' + publicLink.id + '/download', 400);
  const record = (await db.pool.query('SELECT file_path FROM kanban_card_files WHERE id = $1', [attached.id])).rows[0];
  const key = record.file_path.split('|')[0].slice('upload:'.length);
  await fs.unlink(fileStore.resolveKey(key));
  await binary(reader, 'GET', routes + '/download', 404);
  await call(owner, 'DELETE', routes);
  await binary(reader, 'GET', routes + '/download', 404);
  assert.deepEqual((await call(owner, 'GET', files)).map((item) => item.id), [publicLink.id]);
});

test('проект и профиль сохраняют аватар и удаляют старый файл при сбросе', async () => {
  const owner = await user('fixture-avatars');
  const created = await project(owner, 'Аватар проекта');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==', 'base64');
  const type = 'image/png';
  const profile = '/auth/profile/avatar';
  const projectAvatar = '/projects/' + created.id + '/avatar';
  await binary(owner, 'POST', profile + '/upload', 400, Buffer.from('text'), type);
  await binary(owner, 'POST', projectAvatar, 400, Buffer.from('text'), type);
  const personal = await binary(owner, 'POST', profile + '/upload', 200, png, type);
  const avatar = await binary(owner, 'POST', projectAvatar, 200, png, type);
  const onDisk = (url) => path.join(temp, 'avatars', url.replace(/^\/uploads\//, ''));
  assert.deepEqual(await fs.readFile(onDisk(personal.avatar_url)), png);
  assert.deepEqual(await fs.readFile(onDisk(avatar.avatar_url)), png);
  await call(owner, 'PATCH', profile, 200, { avatarUrl: null });
  await call(owner, 'DELETE', projectAvatar);
  await assert.rejects(fs.stat(onDisk(personal.avatar_url)), { code: 'ENOENT' });
  await assert.rejects(fs.stat(onDisk(avatar.avatar_url)), { code: 'ENOENT' });
  assert.equal((await call(owner, 'GET', '/auth/me')).avatar_url, null);
  assert.equal((await projects.findById(created.id)).avatar_url, null);
});

test('изменение профиля сохраняется в базе, а удалённый аккаунт перестаёт открываться', async () => {
  const person = await user('profile-operations');
  const oldPass = 'first-password';
  const nextPass = 'new-password';
  const { default: bcrypt } = await import('bcrypt');
  await users.updatePassword(person.id, await bcrypt.hash(oldPass, 4));
  const paths = '/auth/profile';
  await call(person, 'PATCH', paths + '/username', 200, { username: ' Исполнитель ' });
  await call(person, 'PATCH', paths + '/email', 200, { email: ' New@Example.Test ' });
  assert.equal((await users.findByEmail('new@example.test')).username, 'Исполнитель');
  await call(person, 'PATCH', paths + '/password', 200, { oldPassword: oldPass, newPassword: nextPass });
  const login = { email: 'new@example.test', password: nextPass };
  await call(null, 'POST', '/auth/login', 400, { ...login, password: oldPass });
  assert.equal((await call(null, 'POST', '/auth/login', 200, login)).user.id, person.id);
  await call(person, 'DELETE', '/auth/account');
  assert.equal(await users.findById(person.id), undefined);
  await call(person, 'GET', '/auth/me', 401);
});

test('теги задач и Канбана меняются независимо и соблюдают границы проекта', async () => {
  const owner = await user('fixture-project-tags');
  const reader = await user('fixture-tags-reader');
  const current = await project(owner, 'Теги проекта');
  const other = await project(owner, 'Другие теги');
  await projects.addParticipantWithRole(current.id, reader.id);
  const stage = await call(owner, 'POST', '/tasks/projects/' + current.id + '/roadmap', 201, { title: 'План' });
  const todo = await call(owner, 'POST', '/tasks/projects/' + current.id + '/todo', 201, { title: 'Доска' });
  const [col] = await call(owner, 'GET', '/kanban/todo/' + todo.id + '/board');
  const card = await call(owner, 'POST', '/kanban/cards', 201, { columnId: col.column_id, title: 'Карточка' });
  const stageTags = '/task-tags/project/' + current.id;
  const boardTags = '/kanban-tags/project/' + current.id;
  await call(owner, 'POST', stageTags, 400, { name: 'Этап', color: 'серый' });
  await call(owner, 'POST', boardTags, 400, { name: ' ' });
  const taskTag = await call(owner, 'POST', stageTags, 201, { name: 'Важное', color: '#334455' });
  const cardTag = await call(owner, 'POST', boardTags, 201, { name: 'Важное', color: '#224466' });
  const foreign = await call(owner, 'POST', '/task-tags/project/' + other.id, 201, { name: 'Чужой тег' });
  assert.deepEqual((await call(reader, 'GET', stageTags)).map((row) => row.id), [taskTag.id]);
  assert.deepEqual((await call(reader, 'GET', boardTags)).map((row) => row.id), [cardTag.id]);
  await call(owner, 'PATCH', '/kanban-tags/' + cardTag.id + '/details', 200, { name: 'Канбан', colorCode: '#ABCDEF' });
  await call(owner, 'PATCH', '/task-tags/' + taskTag.id, 200, { colorCode: '#112233' });
  const taskRoute = '/task-tags/tasks/' + stage.id;
  const tagRoute = taskRoute + '/tags/' + taskTag.id;
  await call(owner, 'POST', tagRoute);
  await call(owner, 'POST', tagRoute);
  for (const tagIds of ['нет списка', ['нет номера'], [foreign.id]]) {
    await call(owner, 'PUT', taskRoute, 400, { tagIds });
  }
  assert.deepEqual((await call(reader, 'GET', taskRoute)).map((row) => row.id), [taskTag.id]);
  const binding = { cardId: card.id, tagId: cardTag.id };
  await call(reader, 'POST', '/kanban-tags/apply', 403, binding);
  await call(owner, 'POST', '/kanban-tags/apply', 201, binding);
  await call(owner, 'POST', '/kanban-tags/apply', 201, binding);
  assert.equal((await call(owner, 'GET', '/kanban/todo/' + todo.id + '/board'))[0].cards[0].tags[0].name, 'Канбан');
  await call(owner, 'DELETE', '/kanban-tags/remove-from-card', 200, binding);
  const missing = await call(owner, 'DELETE', '/kanban-tags/remove-from-card', 200, binding);
  assert.equal(missing.removed, undefined);
  await call(owner, 'DELETE', '/kanban-tags/' + cardTag.id);
  assert.equal((await call(owner, 'GET', boardTags)).length, 0);
  await call(owner, 'PUT', taskRoute, 200, { tagIds: [] });
  assert.deepEqual(await call(owner, 'GET', taskRoute), []);
});

test('отказ от участия и назначение прав сохраняют последнего администратора', async () => {
  const owner = await user('fixture-leave');
  const reader = await user('fixture-leave-reader');
  const other = await user('fixture-leave-other');
  const current = await project(owner, 'Состав проекта');
  const foreign = await project(other, 'Соседний проект');
  await call(owner, 'POST', '/projects/' + current.id + '/leave', 400);
  await assert.rejects(projects.leave(current.id, reader.id), /не участвуете/);
  assert.ok(await projects.isParticipant(current.id, owner.id));
  const part = await projects.addParticipantWithRole(current.id, reader.id, 'Согласующий');
  const role = (await roles.getProjectRoles(current.id)).find((row) => row.name === 'Согласующий');
  assert.equal(await projects.ensureRole(current.id, 'Согласующий'), role.id);
  assert.deepEqual(await roles.getUserPermissionsInProject(reader.id, current.id), ['READ']);
  const ownerPart = await roles.participantIdByUser(current.id, owner.id);
  const adminRole = (await roles.getProjectRoles(current.id)).find((row) => row.name === 'Администратор');
  const adminRight = (await roles.getAccessRights()).find((right) => right.name === 'ADMIN');
  const otherPart = await roles.participantIdByUser(foreign.id, other.id);
  const assignment = '/roles/assign-to-participant';
  await call(owner, 'POST', assignment, 400, { participantId: otherPart, roleId: adminRole.id });
  await call(owner, 'POST', assignment, 201, { participantId: ownerPart, roleId: role.id });
  await assert.rejects(roles.removeRoleFromParticipant(current.id, ownerPart, adminRole.id), /один администратор/);
  await call(owner, 'POST', '/roles/' + role.id + '/rights', 201, { accessRightId: adminRight.id });
  await call(owner, 'DELETE', '/roles/' + role.id + '/rights', 200, { accessRightId: adminRight.id });
  await roles.revokeRoleFromParticipant(ownerPart, role.id);
  assert.deepEqual(await roles.getParticipantRoles(ownerPart), [{ id: adminRole.id, name: adminRole.name }]);
  assert.equal((await roles.getParticipantRoles(part.id))[0].id, role.id);
  await call(reader, 'POST', '/projects/' + current.id + '/leave');
  assert.equal(await projects.isParticipant(current.id, reader.id), false);
});

test('правило расширения блокирует зависимые задачи и карточки до завершения предшественников', async () => {
  const owner = await user('fixture-task-dependency');
  const created = await project(owner, 'План с зависимостями');
  const prefix = '/tasks/projects/' + created.id;
  const prerequisites = [
    await call(owner, 'POST', prefix + '/roadmap', 201, { title: 'Собрать пакет' }),
    await call(owner, 'POST', prefix + '/roadmap', 201, { title: 'Проверить сборку' }),
  ];
  const todo = await call(owner, 'POST', prefix + '/todo', 201, { title: 'Публикация' });
  const [initial, working] = await call(owner, 'GET', '/kanban/todo/' + todo.id + '/board');
  const card = await call(owner, 'POST', '/kanban/cards', 201, { columnId: initial.column_id, title: 'Выпустить' });
  const permissions = ['guard:task-status', 'data:write'];
  const release = await ExtensionRepository.publish(owner.id, {
    manifest: { id: 'release-guard', name: 'Зависимости релиза', description: 'Порядок работ',
      version: '1.0.0', permissions, guards: [{ type: 'task-blocked-by', collection: 'notes', field: 'before', statuses: [1, 2], cards: true }] },
    warnings: [], size: 12, sha256: 'a'.repeat(64), files: [], contents: new Map(),
  }, { autoApprove: true });
  await ExtensionRepository.addToLibrary(owner.id, release.extension_id);
  await ExtensionRepository.install(created.id, owner.id, release.extension_id, permissions);
  const data = '/extensions/projects/' + created.id + '/' + release.extension_id + '/data/notes/' + todo.id;
  await ExtensionRepository.dataSet(created.id, release.extension_id, owner.id, 'notes', String(todo.id),
    { before: [...prerequisites.map((task) => task.id), todo.id, 'нет'] });
  const status = '/tasks/' + todo.id + '/status';
  const move = '/kanban/cards/' + card.id + '/move';
  const blocked = await call(owner, 'PATCH', status, 409, { statusId: 1 });
  assert.match(blocked.message, /Собрать пакет.*ещё 1.*Зависимости релиза/);
  assert.match((await call(owner, 'PATCH', move, 409, { targetColumnId: working.column_id })).message, /Нельзя начать работу/);
  for (const task of prerequisites) await call(owner, 'PATCH', '/tasks/' + task.id + '/status', 200, { statusId: 1 });
  await call(owner, 'PATCH', move, 200, { targetColumnId: working.column_id });
  assert.equal((await call(owner, 'PATCH', status, 200, { statusId: 1 })).status_id, 1);
  assert.equal((await fetch(http.url + '/api' + data, { method: 'DELETE', headers: { Authorization: 'Bearer ' + owner.token } })).status, 204);
});

test('отказ в замене ролей видимости сохраняет действующие правила и результаты аналитики', async () => {
  const owner = await user('fixture-visibility');
  const observer = await user('fixture-visibility-reader');
  const current = await project(owner, 'Проверка видимости');
  const other = await project(owner, 'Чужие роли');
  await projects.addParticipantWithRole(current.id, observer.id);
  const allowed = (await roles.getProjectRoles(current.id)).find((r) => r.name === 'Наблюдатель');
  const foreign = (await roles.getProjectRoles(other.id))[0];
  const task = await call(owner, 'POST', '/tasks/projects/' + current.id + '/roadmap', 201, { title: 'План' });
  const endpoint = '/tasks/' + task.id + '/visibility';
  await call(owner, 'PUT', endpoint, 200, { roleIds: [allowed.id, allowed.id] });
  for (const roleIds of [null, ['ошибка'], [foreign.id]]) {
    await call(owner, 'PUT', endpoint, 400, { roleIds });
  }
  assert.deepEqual((await call(observer, 'GET', endpoint)).map((r) => r.id), [allowed.id]);
  assert.deepEqual(await visibility.userRoleIds(observer.id, current.id), [allowed.id]);
  await assert.rejects(visibility.setRoles(-1, [allowed.id]), /Задача не найдена/);
  const analytics = await call(owner, 'GET', '/dashboard/projects/' + current.id);
  assert.deepEqual(analytics.cards, { total: 0, done: 0, overdue: 0, unassigned: 0 });
  assert.equal(analytics.people.find((r) => r.user_id === observer.id).assigned, 0);
});

test('превышение лимита размера изображения возвращает JSON с HTTP 413', async () => {
  const owner = await user('fixture-avatar-limit');
  const result = await binary(owner, 'POST', '/auth/profile/avatar/upload', 413, Buffer.alloc(2 * 1024 * 1024 + 1), 'image/png');
  assert.match(result.message, /Файл слишком большой/);
  assert.equal((await users.findById(owner.id)).avatar_url, null);
});

test('HTTP скрывает внутренние сообщения БД и возвращает ошибку для конкретной операции', async (t) => {
  const owner = await user('fixture-repository-outage');
  const member = await user('fixture-outage-member');
  const current = await project(owner, 'Проверка отказов');
  const participant = await projects.addParticipantWithRole(current.id, member.id);
  const p = '/projects/' + current.id;
  const tp = '/tasks' + p;
  const child = await call(owner, 'POST', tp + '/todo', 201, { title: 'План' });
  const task = '/tasks/' + child.id;
  const [col] = await call(owner, 'GET', '/kanban/todo/' + child.id + '/board');
  const card = await call(owner, 'POST', '/kanban/cards', 201, { title: 'Проверить ошибки', columnId: col.column_id });
  const cardPath = '/kanban/cards/' + card.id;
  const comment = await call(owner, 'POST', cardPath + '/comments', 201, { content: 'Заметка' });
  const commentPath = '/kanban/comments/' + comment.id;
  const file = await call(owner, 'POST', cardPath + '/files', 201, { url: 'https://example.test/plan' });
  const f = '/kanban/files/' + file.id;
  const role = (await roles.getProjectRoles(current.id)).find((item) => item.name === 'Наблюдатель');
  const tag = await call(owner, 'POST', '/task-tags/project/' + current.id, 201, { name: 'Этап' });
  const boardTag = await call(owner, 'POST', '/kanban-tags/project/' + current.id, 201, { name: 'Карточка' });
  const folder = await call(owner, 'POST', '/storage/project/' + current.id, 201, { name: 'Папка' });
  const folderPath = '/storage/' + folder.id;
  const link = await call(owner, 'POST', folderPath + '/files', 201, { resourceType: 'LINK', name: 'План', resourcePath: 'https://example.test/plan' });
  const invitation = await call(owner, 'POST', p + '/invitations', 201, { identifier: 'later@example.test' });
  const commentData = { content: 'Текст' };
  const tagData = { tagId: boardTag.id, cardId: card.id };

  const cases = [
    [projects, 'getUserProjects', 'GET', '/projects'],
    [projects, 'createProject', 'POST', '/projects', { title: 'План' }],
    [projects, 'findById', 'GET', p],
    [projects, 'updateProjectDetails', 'PATCH', p, { title: 'План' }],
    [projects, 'deleteProject', 'DELETE', p],
    [projects, 'addParticipantWithRole', 'POST', p + '/participants', { userId: member.id }],
    [projects, 'getParticipants', 'GET', p + '/participants'],
    [projects, 'removeParticipant', 'DELETE', p + '/participants/' + member.id],
    [roles, 'setParticipantRole', 'PATCH', p + '/participants/' + member.id + '/role', { roleId: role.id }],
    [roles, 'addRoleToParticipant', 'POST', p + '/participants/' + member.id + '/roles', { roleId: role.id }],
    [roles, 'removeRoleFromParticipant', 'DELETE', p + '/participants/' + member.id + '/roles/' + role.id],
    [roles, 'getProjectRoles', 'GET', '/roles/project/' + current.id],
    [roles, 'addRightToRole', 'POST', '/roles/' + role.id + '/rights', { accessRightId: 1 }],
    [roles, 'updateRoleName', 'PATCH', '/roles/' + role.id + '/name', { name: 'Роль' }],
    [roles, 'getAccessRights', 'GET', '/roles/access-rights'],
    [roles, 'deleteRole', 'DELETE', '/roles/' + role.id],
    [roles, 'assignRoleToParticipant', 'POST', '/roles/assign-to-participant', { participantId: participant.id, roleId: role.id }],
    [TodoRepository, 'createTodoTask', 'POST', tp + '/todo', { title: 'План' }],
    [tasks, 'getProjectTree', 'GET', tp + '/tree'],
    [tasks, 'deleteTask', 'DELETE', task],
    [tasks, 'updateTaskTitle', 'PATCH', task + '/title', { title: 'План' }],
    [tasks, 'updateSubtypeTitle', 'PATCH', task + '/subtype-title', { type: 'TODO', title: 'План' }],
    [tasks, 'updateTaskDates', 'PATCH', task + '/dates', { startDate: '2026-03-05' }],
    [tasks, 'getStatuses', 'GET', '/tasks/statuses'],
    [tasks, 'updateStatus', 'PATCH', task + '/status', { statusId: 1 }],
    [visibility, 'getRoles', 'GET', task + '/visibility'],
    [visibility, 'setRoles', 'PUT', task + '/visibility', { roleIds: [] }],
    [taskTags, 'listByProject', 'GET', '/task-tags/project/' + current.id],
    [taskTags, 'create', 'POST', '/task-tags/project/' + current.id, { name: 'Тег' }],
    [taskTags, 'getTaskTags', 'GET', '/task-tags/tasks/' + child.id],
    [taskTags, 'applyToTask', 'POST', '/task-tags/tasks/' + child.id + '/tags/' + tag.id],
    [taskTags, 'removeFromTask', 'DELETE', '/task-tags/tasks/' + child.id + '/tags/' + tag.id],
    [taskTags, 'update', 'PATCH', '/task-tags/' + tag.id, { name: 'Тег' }],
    [taskTags, 'remove', 'DELETE', '/task-tags/' + tag.id],
    [kanbanTags, 'getProjectTags', 'GET', '/kanban-tags/project/' + current.id],
    [kanbanTags, 'createTag', 'POST', '/kanban-tags/project/' + current.id, { name: 'Тег' }],
    [kanbanTags, 'removeTagFromCard', 'DELETE', '/kanban-tags/remove-from-card', tagData],
    [kanbanTags, 'updateTagDetails', 'PATCH', '/kanban-tags/' + boardTag.id + '/details', { name: 'Тег' }],
    [kanbanTags, 'deleteTag', 'DELETE', '/kanban-tags/' + boardTag.id],
    [CommentRepository, 'listByCard', 'GET', cardPath + '/comments'],
    [CommentRepository, 'create', 'POST', cardPath + '/comments', commentData],
    [CommentRepository, 'update', 'PATCH', commentPath, commentData],
    [CommentRepository, 'remove', 'DELETE', commentPath],
    [FileRepository, 'findById', 'GET', f + '/download'],
    [FileRepository, 'deleteFile', 'DELETE', f],
    [storage, 'listByProject', 'GET', '/storage/project/' + current.id],
    [storage, 'getRoles', 'GET', folderPath + '/visibility'],
    [storage, 'deleteFolder', 'DELETE', folderPath],
    [storage, 'deleteFile', 'DELETE', '/storage/files/' + link.id],
    [InvitationRepository, 'listPendingForProject', 'GET', p + '/invitations'],
    [InvitationRepository, 'cancel', 'DELETE', p + '/invitations/' + invitation.id],
    [InvitationRepository, 'listPendingForUser', 'GET', '/invitations'],
    [InvitationRepository, 'respond', 'POST', '/invitations/' + invitation.id + '/decline'],
    [FriendRepository, 'listForUser', 'GET', '/friends'],
    [FriendRepository, 'accept', 'POST', '/friends/1/accept'],
    [FriendRepository, 'remove', 'DELETE', '/friends/1'],
    [NotificationRepository, 'listForUser', 'GET', '/notifications'],
    [NotificationRepository, 'countUnread', 'GET', '/notifications/unread-count'],
    [NotificationRepository, 'getSettings', 'GET', '/notifications/settings'],
    [NotificationRepository, 'markAllReadIn', 'POST', '/notifications/read-all'],
    [NotificationRepository, 'markRead', 'PATCH', '/notifications/1/read'],
    [NotificationRepository, 'remove', 'DELETE', '/notifications/1'],
    [TaskShiftRepository, 'history', 'GET', '/task-shifts' + p],
    [DashboardRepository, 'forProject', 'GET', '/dashboard' + p],
    [MyTasksRepository, 'forUser', 'GET', '/my-tasks'],
    [users, 'findByEmail', 'POST', '/auth/login', { email: owner.email, password: 'fixture' }],
    [users, 'createUser', 'POST', '/auth/register', { username: 'Новый', email: 'newcomer@example.test', password: 'fixture' }],
    [users, 'findById', 'GET', '/auth/me'],
    [users, 'updateEmail', 'PATCH', '/auth/profile/email', { email: 'other@example.test' }],
    [users, 'updateAvatar', 'PATCH', '/auth/profile/avatar', { avatarUrl: null }],
    [users, 'deleteUser', 'DELETE', '/auth/account'],
  ];
  for (const [repository, member, method, url, body] of cases) {
    await t.test(`${method} ${url}`, async (sub) => {
      const error = new Error('Внутренняя ошибка тестового соединения');
      const failed = sub.mock.method(repository, member, async () => { throw error; });
      const log = sub.mock.method(console, 'error', () => {});
      const payload = await call(owner, method, url, 500, body);
      assert.match(payload.message, /^Ошибка/);
      assert.doesNotMatch(JSON.stringify(payload), /тестового соединения/);
      assert.equal(failed.mock.callCount(), 1);
      assert.ok(log.mock.calls.some((item) => item.arguments.includes(error)));
    });
  }
});

test('переносит этапы и отменяет только даты, которые пользователь после этого не редактировал', async () => {
  const owner = await user('shift-owner');
  const observer = await user('shift-observer');
  const created = await project(owner, 'Смещение графика');
  await projects.addParticipantWithRole(created.id, observer.id);
  const path = '/tasks/projects/' + created.id;
  const stage = (title, start, end, parentRoadmapId) => call(owner, 'POST', path + '/roadmap', 201, {
    title, startDate: '2026-03-' + start + 'T12:00:00Z', endDate: '2026-03-' + end + 'T12:00:00Z', parentRoadmapId,
  });
  const outer = await stage('Основной этап', '01', '15');
  const a = await stage('Первый запуск', '04', '14', outer.id);
  const b = await stage('Второй запуск', '03', '11', outer.id);
  const params = { roadmapId: outer.id, fromDate: '2026-03-10', days: 3 };
  const shiftBase = '/task-shifts/projects/' + created.id;
  await call(owner, 'POST', shiftBase + '/preview', 400, { ...params, days: 0 });
  await call(owner, 'POST', shiftBase + '/apply', 400, { ...params, fromDate: '2026-04-04' });
  await call(observer, 'POST', shiftBase + '/preview', 403, params);
  const preview = await call(owner, 'POST', shiftBase + '/preview', 200, params);
  assert.deepEqual(new Set(preview.items.map((row) => row.id)), new Set([a.id, b.id]));
  assert.equal(preview.containers[0].id, outer.id);
  const shift = await call(owner, 'POST', shiftBase + '/apply', 201, { ...params, comment: 'Сроки изменены' });
  assert.equal(shift.tasks_count, 2);
  assert.equal(shift.containers_extended, 1);
  const history = await call(owner, 'GET', shiftBase);
  assert.equal(history[0].comment, 'Сроки изменены');
  assert.equal((await call(observer, 'GET', '/task-shifts/' + shift.id)).items.length, 3);
  await call(owner, 'PATCH', '/tasks/' + b.id + '/dates', 200, { endDate: '2026-03-13T12:00:00Z' });
  const result = await call(owner, 'POST', '/task-shifts/' + shift.id + '/undo');
  assert.deepEqual(result, { id: shift.id, restored: 1, skipped: 1 });
  assert.equal(new Date((await tasks.findById(b.id)).end_date).getUTCDate(), 13);
  await call(owner, 'POST', '/task-shifts/' + shift.id + '/undo', 409);
});
