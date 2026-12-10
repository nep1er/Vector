import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { mockServerModule } from '../helpers/http.mjs';

const query = mock.fn();
mockServerModule('config/db.js', { pool: { query } });
const { TaskRepository } = await import('../../db/TaskRepository.js');

const role = (id) => ({ id, name: 'Роль ' + id });
const node = (id, parent_roadmap_id, visible_roles = []) => ({ id, parent_roadmap_id, visible_roles });
const root = node(1, null);
const hidden = node(2, 1, [role('9')]);
const underHidden = node(3, 2);
const accessible = node(4, 1, [role(5)]);
const seen = node(5, 1);
const rows = [underHidden, seen, accessible, hidden, root];

test('дерево сохраняет вложенность, когда дочерняя строка приходит раньше родительской', async () => {
  query.mock.mockImplementation(() => ({ rows }));
  const tree = await TaskRepository.getProjectTree(18);
  assert.deepEqual(tree, [{
    ...root, children: [
      { ...seen, children: [] },
      { ...accessible, children: [] },
      { ...hidden, children: [{ ...underHidden, children: [] }] },
    ],
  }]);
  assert.equal(query.mock.callCount(), 1);
  assert.deepEqual(query.mock.calls[0].arguments[1], [18]);
});

test('обычный участник видит этапы своей роли и общие этапы, скрытая ветвь удаляется целиком', async () => {
  query.mock.resetCalls();
  query.mock.mockImplementation((sql) => ({ rows: sql.includes('FROM task t') ? rows : [{ id: '5' }] }));
  const tree = await TaskRepository.getProjectTree(18, { userId: 7, seeAll: false });
  assert.deepEqual(tree, [{ ...root, children: [{ ...seen, children: [] }, { ...accessible, children: [] }] }]);
  assert.deepEqual(query.mock.calls[1].arguments[1], [7, 18]);
});

test('проект без задач возвращает пустое дерево', async () => {
  query.mock.mockImplementation(() => ({ rows: [] }));
  assert.deepEqual(await TaskRepository.getProjectTree(18), []);
});
