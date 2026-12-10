import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { mockServerModule } from '../helpers/http.mjs';

const query = mock.fn();
const release = mock.fn();
mockServerModule('config/db.js', { pool: { connect: async () => ({ query, release }) } });
const { ProjectRepository } = await import('../../db/ProjectRepository.js');

test('новый проект и роли сохраняются в одной транзакции', async () => {
  const project = { id: 13, title: 'Vector', description: 'План' };
  let nextRole = 90;
  query.mock.mockImplementation((sql) => {
    if (sql.includes('INSERT INTO project (')) return { rows: [project] };
    if (sql.includes('INSERT INTO project_participants')) return { rows: [{ id: 51 }] };
    if (sql.includes('INSERT INTO task (')) return { rows: [{ id: 61 }] };
    if (sql.includes('INSERT INTO project_roles')) return { rows: [{ id: nextRole++ }] };
    return { rows: [] };
  });
  const created = await ProjectRepository.createProject('Vector', 'План', 27);
  assert.deepEqual(created, { ...project, participant_id: 51 });
  const queries = query.mock.calls.map((call) => call.arguments);
  assert.deepEqual(queries[0], ['BEGIN']);
  assert.deepEqual(queries[1][1], ['Vector', 'План']);
  assert.deepEqual(queries[2][1], [13, 27]);
  assert.deepEqual(queries[4][1], [61, 'ROADMAP', 'Главный план: Vector']);
  const grants = queries.filter(([sql]) => sql.includes('INSERT INTO role_access_rights'));
  assert.deepEqual(grants.map(([, params]) => params), [
    [90, ['READ', 'WRITE', 'EXECUTE', 'ADMIN']],
    [91, ['READ', 'WRITE', 'EXECUTE']],
    [92, ['READ', 'WRITE']],
    [93, ['READ']],
  ]);
  const assignments = queries.filter(([sql]) => sql.includes('INSERT INTO assigned_roles'));
  assert.deepEqual(assignments.map(([, params]) => params), [[51, 90]]);
  assert.deepEqual(queries.at(-1), ['COMMIT']);
  assert.equal(release.mock.callCount(), 1);
});

test('ошибка создания участника приводит к откату и освобождению соединения', async () => {
  query.mock.resetCalls();
  release.mock.resetCalls();
  const databaseError = new Error('Вставка участника не удалась');
  query.mock.mockImplementation(async (sql) => {
    if (sql.includes('INSERT INTO project (')) return { rows: [{ id: 13 }] };
    if (sql.includes('INSERT INTO project_participants')) throw databaseError;
  });
  await assert.rejects(ProjectRepository.createProject('Vector', null, 27), databaseError);
  const commands = query.mock.calls.map((call) => call.arguments[0]);
  assert.equal(commands[0], 'BEGIN');
  assert.equal(commands.at(-1), 'ROLLBACK');
  assert.ok(!commands.includes('COMMIT'));
  assert.equal(release.mock.callCount(), 1);
});
