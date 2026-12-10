import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import express from 'express';
import { mockServerModule } from '../helpers/http.mjs';
import { listen } from '../helpers/listen.mjs';
import { createMemoryPostgres } from '../helpers/memoryPostgres.mjs';

// Контракт модуля до перехода на /api/kanban-tags. Подключается только к приложению стенда.
const db = await createMemoryPostgres(new URL('../fixtures/workspace.sql', import.meta.url));
after(() => db.close());
await db.pool.query(`
  CREATE TABLE project_tag (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    name varchar(50) NOT NULL,
    color_code varchar(7)
  );`);
await db.pool.query(`
  CREATE TABLE tags_applies (
    kanban_card_id bigint REFERENCES kanban_card(id) ON DELETE CASCADE,
    project_tag_id bigint REFERENCES project_tag(id) ON DELETE CASCADE,
    PRIMARY KEY (kanban_card_id, project_tag_id)
  );`);
process.env.JWT_SECRET = 'vector-legacy-tag-fixture';
mockServerModule('config/db.js', { pool: db.pool });
const { default: routes } = await import('../../routes/tagRoutes.js');
const { generateToken } = await import('../../middleware/authMiddleware.js');
const { ProjectRepository } = await import('../../db/ProjectRepository.js');
const { TodoRepository } = await import('../../db/TodoRepository.js');
const { UserRepository } = await import('../../db/UserRepository.js');
const { KanbanRepository } = await import('../../db/KanbanRepository.js');
const { TagRepository } = await import('../../db/TagRepository.js');
const app = express();
app.use(express.json());
app.use('/tags', routes);
const http = await listen(app);
after(() => http.close());
const creator = await UserRepository.createUser('legacy-tag-user', 'legacy-tags@example.test', 'fixture-hash');
const token = generateToken(creator.id, creator.email);
const project = await ProjectRepository.createProject('План тегов', null, creator.id);
const board = await TodoRepository.createTodoTask(project.id, 'Доска');
const [column] = await KanbanRepository.getBoardByTodoId(board.id);
const card = await KanbanRepository.createCard(column.column_id, { title: 'Проверить теги' });

async function request(method, route, status, body, authenticated = true) {
  const res = await fetch(http.url + '/tags' + route, {
    method,
    headers: {
      ...(authenticated && { Authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  assert.equal(res.status, status, JSON.stringify(data));
  return data;
}

test('прежний интерфейс тегов сохраняет порядок, изменяет запись и идемпотентно привязывает тег', async () => {
  const base = '/project/' + project.id;
  await request('GET', base, 401, undefined, false);
  assert.deepEqual(await request('GET', base, 200), []);
  await request('POST', base, 400, { name: ' ' });
  const initial = await request('POST', base, 201, { name: 'B', color: '#334455' });
  const other = await request('POST', base, 201, { name: 'A' });
  assert.deepEqual((await request('GET', base, 200)).map((item) => item.name), ['A', 'B']);
  const updated = await request('PATCH', '/' + initial.id + '/details', 200, { name: 'C', colorCode: '#112233' });
  assert.deepEqual([updated.name, updated.color_code], ['C', '#112233']);
  const binding = { cardId: card.id, tagId: initial.id };
  await request('POST', '/apply', 201, binding);
  assert.match((await request('POST', '/apply', 201, binding)).message, /уже привязан/);
  const removed = await request('DELETE', '/remove-from-card', 200, binding);
  assert.equal(removed.removed.project_tag_id, initial.id);
  await request('DELETE', '/' + initial.id, 200);
  await request('DELETE', '/' + initial.id, 404);
  await request('PATCH', '/' + initial.id + '/details', 404, { name: 'Нет тега' });
  assert.deepEqual((await request('GET', base, 200)).map((item) => item.id), [other.id]);
});

test('прежний интерфейс тегов возвращает 500 при недоступности операции БД', async (t) => {
  const base = '/project/' + project.id;
  const cases = [
    ['getProjectTags', 'GET', base],
    ['createTag', 'POST', base, { name: 'План' }],
    ['applyTagToCard', 'POST', '/apply', { cardId: card.id, tagId: 1 }],
    ['removeTagFromCard', 'DELETE', '/remove-from-card', { cardId: card.id, tagId: 1 }],
    ['updateTagDetails', 'PATCH', '/1/details', { name: 'План' }],
    ['deleteTag', 'DELETE', '/1'],
  ];
  for (const [member, method, route, body] of cases) {
    await t.test(`${method} ${route}`, async (sub) => {
      const reason = new Error('Внутренняя ошибка тестового соединения');
      sub.mock.method(TagRepository, member, async () => { throw reason; });
      const log = sub.mock.method(console, 'error', () => {});
      assert.match((await request(method, route, 500, body)).message, /^Ошибка/);
      assert.ok(log.mock.calls.some((item) => item.arguments.includes(reason)));
    });
  }
});
