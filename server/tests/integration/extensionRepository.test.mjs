import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import { mockServerModule } from '../helpers/http.mjs';
import { createMemoryPostgres } from '../helpers/memoryPostgres.mjs';

const db = await createMemoryPostgres(new URL('../../db/migrations/011_extension_data.sql', import.meta.url));
after(() => db.close());
mockServerModule('config/db.js', { pool: db.pool });
const saveVersionFiles = mock.fn(async () => {});
const removeVersionFiles = mock.fn(async () => {});
mockServerModule('utils/extensionStore.js', { saveVersionFiles, removeVersionFiles });
const { ExtensionRepository: extensions } = await import('../../db/ExtensionRepository.js');
const { PlatformRepository: platform } = await import('../../db/PlatformRepository.js');
const { UserRepository: users } = await import('../../db/UserRepository.js');
const { ProjectRepository: projects } = await import('../../db/ProjectRepository.js');

const user = (name) => users.createUser(name, name + '@example.test', 'fixture-hash');
const fixture = (slug, version, permissions = []) => ({
  manifest: { id: slug, version, name: 'План', description: 'Расширение для проверки каталога', permissions },
  warnings: [], sha256: 'a'.repeat(64), size: 12, files: ['index.html'], contents: new Map(),
});

test('публикация, модерация и поиск показывают гостям только одобренные версии', async () => {
  const author = await user('publisher');
  const reviewer = await user('reviewer');
  const visitor = await user('visitor');
  const d = fixture('fixture-publish', '1.0.0');
  const pending = await extensions.publish(author.id, d);
  assert.equal(pending.status, 'PENDING');
  assert.ok(saveVersionFiles.mock.calls.some((call) => call.arguments[0] === pending.id));
  assert.equal(await extensions.details(pending.extension_id, visitor.id, null), null);
  assert.equal((await extensions.details(pending.extension_id, author.id, null)).versions[0].status, 'PENDING');
  assert.ok((await extensions.queue()).some((row) => row.id === pending.id));
  await assert.rejects(extensions.review(pending.id, reviewer.id, false, 'нет'), /укажите причину/);
  await extensions.review(pending.id, reviewer.id, true);
  await assert.rejects(extensions.review(pending.id, reviewer.id, true), /уже рассмотрена/);
  assert.equal((await extensions.getVersion(pending.id)).status, 'APPROVED');
  assert.equal(await extensions.servableVersion(pending.id), true);
  assert.deepEqual((await extensions.catalog(visitor.id, ' FIXTURE-PUBLISH ')).map((row) => row.id), [pending.extension_id]);
  assert.deepEqual(await extensions.catalog(visitor.id, '%'), []);
  await assert.rejects(extensions.publish(author.id, d), /должна быть выше/);
  await assert.rejects(extensions.publish(visitor.id, fixture('fixture-publish', '2.0.0')), /другим автором/);
  const next = await extensions.publish(author.id, fixture('fixture-publish', '1.1.0'));
  await extensions.review(next.id, reviewer.id, false, 'Нужна корректировка');
  assert.deepEqual((await extensions.details(pending.extension_id, visitor.id, null)).versions.map((v) => v.version), ['1.0.0']);
  assert.equal((await extensions.mine(author.id))[0].versions.length, 2);
  await assert.rejects(extensions.deleteOwn(pending.extension_id, visitor.id), /не найдено/);
  await extensions.deleteOwn(pending.extension_id, author.id);
  assert.equal(await extensions.details(pending.extension_id, author.id, null), null);
  assert.ok(removeVersionFiles.mock.calls.some((call) => call.arguments[0] === next.id));
});

test('неудачная запись пакета откатывает сохранение версии', async () => {
  const author = await user('publish-error');
  saveVersionFiles.mock.mockImplementationOnce(async () => { throw new Error('Сбой хранилища'); });
  await assert.rejects(extensions.publish(author.id, fixture('fixture-error', '1.0.0'), { autoApprove: true }), /Сбой хранилища/);
  assert.deepEqual((await extensions.mine(author.id))[0].versions, []);
  assert.equal((await extensions.catalog(author.id, 'fixture-error')).length, 0);
});

test('установка и обновление проверяют выданные права и изолируют данные по проекту', async () => {
  const author = await user('installer');
  const project = await projects.createProject('План расширений', null, author.id);
  const other = await projects.createProject('Другой проект', null, author.id);
  const original = await extensions.publish(author.id, fixture('fixture-installed', '1.0.0', ['data:read']), { autoApprove: true });
  const id = original.extension_id;
  await assert.rejects(extensions.install(project.id, author.id, id, []), /свою библиотеку/);
  await extensions.addToLibrary(author.id, id);
  assert.equal((await extensions.library(author.id))[0].unusable, null);
  await assert.rejects(extensions.install(project.id, author.id, id, ['data:write']), /не запрашивало/);
  await extensions.install(project.id, author.id, id, ['data:read', 'data:read']);
  await assert.rejects(extensions.install(project.id, author.id, id, []), /уже установлено/);
  await assert.rejects(extensions.updateInstall(project.id, id), /Обновлений нет/);
  await assert.rejects(extensions.dataSet(project.id, id, author.id, 'notes', 'x', 1), /не выдал/);
  const update = await extensions.publish(author.id, fixture('fixture-installed', '2.0.0', ['data:read', 'data:write']), { autoApprove: true });
  assert.deepEqual((await extensions.forProject(project.id))[0].update, { version: '2.0.0', new_permissions: ['data:write'] });
  await assert.rejects(extensions.updateInstall(project.id, id, []), /Подтвердите их явно/);
  await extensions.updateInstall(project.id, id, ['data:write']);
  assert.equal((await extensions.forProject(project.id))[0].version_id, update.id);
  await extensions.install(other.id, author.id, id, ['data:read']);
  await assert.rejects(extensions.dataSet(project.id, id, author.id, 'Bad name', 'x', 1), /имя коллекции/);
  await assert.rejects(extensions.dataSet(project.id, id, author.id, 'notes', 'bad key', 1), /Некорректный ключ/);
  await assert.rejects(extensions.dataSet(project.id, id, author.id, 'notes', 'x', 'a'.repeat(17_000)), /16 КБ/);
  await extensions.dataSet(project.id, id, author.id, 'notes', 'x', { line: 1 });
  await extensions.dataSet(project.id, id, author.id, 'notes', 'x', { line: 2 });
  assert.deepEqual(await extensions.dataList(project.id, id, 'notes'), [{ key: 'x', value: { line: 2 } }]);
  assert.deepEqual(await extensions.dataList(other.id, id, 'notes'), []);
  await extensions.recordAudit(project.id, id, author.id, [{ method: 'data.read' }, { method: 'data.write', ok: false }, { method: 5 }]);
  assert.deepEqual((await extensions.auditList(project.id, id)).map((row) => [row.method, row.ok]), [['data.write', false], ['data.read', true]]);
  await extensions.dataRemove(project.id, id, 'notes', 'x');
  assert.deepEqual(await extensions.dataList(project.id, id, 'notes'), []);
  await extensions.patchInstall(project.id, id, { enabled: false, permissions: ['data:read'] });
  await assert.rejects(extensions.dataList(project.id, id, 'notes'), /отключено/);
  await assert.rejects(extensions.patchInstall(project.id, id, { enabled: 'true' }), /true или false/);
  await extensions.removeInstall(project.id, id);
  await assert.rejects(extensions.removeInstall(project.id, id), /не установлено/);
  await extensions.removeFromLibrary(author.id, id);
  assert.deepEqual(await extensions.library(author.id), []);
});

test('жалобы, удаление и бан отражаются в каталоге и журнале модерации', async () => {
  const author = await user('moderated');
  const admin = await user('moderator');
  const project = await projects.createProject('Модерация', null, admin.id);
  const version = await extensions.publish(author.id, fixture('fixture-moderated', '1.0.0'), { autoApprove: true });
  const id = version.extension_id;
  await extensions.addToLibrary(admin.id, id);
  await extensions.install(project.id, admin.id, id, []);
  await assert.rejects(extensions.report(id, admin.id, 'нет'), /Опишите жалобу/);
  await extensions.report(id, admin.id, 'Проверить публикацию');
  await assert.rejects(extensions.report(id, admin.id, 'Повтор жалобы'), /уже рассматривается/);
  const open = (await extensions.reports()).find((r) => r.extension_id === id);
  await extensions.resolveReport(open.id, admin.id);
  assert.equal((await extensions.reports()).some((r) => r.id === open.id), false);
  assert.equal((await extensions.reports(false)).some((r) => r.id === open.id), true);
  await extensions.removeByModerator(id, admin.id, 'Требуется проверка');
  assert.equal((await extensions.forProject(project.id))[0].unusable, 'REMOVED');
  assert.equal((await extensions.catalog(admin.id, 'fixture-moderated')).length, 0);
  await extensions.restore(id, admin.id);
  await extensions.ban(admin.id, author.username, 'Повторное нарушение');
  assert.equal((await extensions.forProject(project.id))[0].unusable, 'BANNED');
  assert.equal((await extensions.bans())[0].user_id, author.id);
  await assert.rejects(extensions.publish(author.id, fixture('fixture-moderated', '2.0.0')), /запрещено публиковать/);
  await extensions.unban(admin.id, author.id);
  assert.equal((await extensions.forProject(project.id))[0].usable, true);
  assert.ok((await platform.logList()).some((r) => r.action === 'AUTHOR_UNBAN'));
  assert.ok((await extensions.listAll('fixture-moderated')).some((r) => r.id === id));
});
