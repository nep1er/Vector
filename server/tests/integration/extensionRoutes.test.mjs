import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { mockServerModule } from '../helpers/http.mjs';
import { listen } from '../helpers/listen.mjs';
import { createMemoryPostgres } from '../helpers/memoryPostgres.mjs';

const storage = await mkdtemp(path.join(tmpdir(), 'vector-extension-http-'));
process.env.STORAGE_DIR = storage;
process.env.JWT_SECRET = 'vector-extension-http-fixture';
process.env.PLATFORM_ADMIN_EMAILS = 'staff-admin@example.test';
process.env.EXTENSIONS_AUTO_APPROVE = 'false';
process.env.CLIENT_ORIGIN = 'https://vector.example.test';
const db = await createMemoryPostgres(new URL('../../db/migrations/011_extension_data.sql', import.meta.url));
mockServerModule('config/db.js', { pool: db.pool });
const { default: app } = await import('../../app.js');
const http = await listen(app);
after(async () => {
  await http.close();
  await db.close();
  await rm(storage, { recursive: true, force: true });
});
const { generateToken } = await import('../../middleware/authMiddleware.js');
const { UserRepository } = await import('../../db/UserRepository.js');
const { ExtensionRepository } = await import('../../db/ExtensionRepository.js');
const { ProjectRepository } = await import('../../db/ProjectRepository.js');
const { readVersionText } = await import('../../utils/extensionStore.js');
const archive = await readFile(new URL('../../../extensions/examples/task-timeline.zip', import.meta.url));

async function actor(name) {
  const record = await UserRepository.createUser(name, name + '@example.test', 'fixture-hash');
  return { ...record, token: generateToken(record.id, record.email) };
}

async function request(actor, method, route, status, body) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(http.url + route, {
    method,
    headers: {
      ...(actor && { Authorization: 'Bearer ' + actor.token }),
      ...(body !== undefined && { 'Content-Type': binary ? 'application/zip' : 'application/json' }),
    },
    body: binary ? body : JSON.stringify(body),
  });
  const text = await response.text();
  assert.equal(response.status, status, `${method} ${route} — ${text}`);
  const data = response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text;
  return { data, headers: response.headers };
}

const api = async (actor, method, route, status = 200, body) =>
  (await request(actor, method, '/api' + route, status, body)).data;
const admin = await actor('staff-admin');

test('администратор назначает модератора, проверяет список и отзывает роль', async () => {
  const candidate = await actor('staff-candidate');
  await api(candidate, 'GET', '/platform/moderators', 403);
  await api(admin, 'POST', '/platform/moderators', 400, { identifier: '' });
  await api(admin, 'POST', '/platform/moderators', 404, { identifier: 'absent@example.test' });
  await api(admin, 'POST', '/platform/moderators', 400, { identifier: admin.email });
  await api(admin, 'POST', '/platform/moderators', 201, { identifier: candidate.email.toUpperCase() });
  assert.deepEqual((await api(admin, 'GET', '/platform/moderators')).map((u) => [u.id, u.role]),
    [[admin.id, 'ADMIN'], [candidate.id, 'MODERATOR']]);
  assert.equal((await api(candidate, 'GET', '/platform/me')).role, 'MODERATOR');
  assert.deepEqual(await api(candidate, 'GET', '/moderation/queue'), []);
  await api(admin, 'DELETE', '/platform/moderators/' + candidate.id);
  await api(admin, 'DELETE', '/platform/moderators/' + candidate.id, 404);
  await api(candidate, 'GET', '/moderation/queue', 403);
});

test('публикация, предпросмотр, модерация и библиотека работают с настоящим архивом', async () => {
  const author = await actor('archive-author');
  const reader = await actor('archive-reader');
  await api(author, 'POST', '/extensions', 400, Buffer.alloc(0));
  const rejected = await api(author, 'POST', '/extensions', 422, Buffer.from('not a zip'));
  assert.equal(rejected.ok, false);
  assert.equal((await api(author, 'POST', '/extensions?dryRun=1', 200, archive)).ok, true);
  assert.deepEqual(await api(author, 'GET', '/extensions/mine'), []);
  const publication = await api(author, 'POST', '/extensions', 201, archive);
  const vid = publication.version.id;
  const eid = publication.version.extension_id;
  const extension = '/extensions/' + eid;
  const version = '/moderation/versions/' + vid;
  const preview = '/extensions/versions/' + vid + '/preview-token';
  const entry = publication.manifest.views[0].entry;
  const asset = '/ext/' + vid + '/' + entry;
  await api(reader, 'GET', '/extensions/none', 400);
  await api(reader, 'GET', extension, 404);
  await api(reader, 'POST', preview, 403);
  await api(reader, 'POST', '/extensions/versions/9999/preview-token', 404);
  await request(null, 'GET', asset, 404);
  assert.equal((await api(admin, 'GET', '/moderation/queue'))[0].id, vid);
  const { files } = await api(admin, 'GET', version + '/files');
  assert.ok(files.some((f) => f.path === entry && f.size > 0));
  assert.match((await api(admin, 'GET', version + '/files?path=' + entry)).text, /<html/i);
  await api(admin, 'GET', version + '/files?path=missing.html', 404);
  await assert.rejects(readVersionText(vid, entry, 1), /слишком большой/);
  const { token } = await api(author, 'POST', preview);
  const previewPath = '/extp/' + token + '/' + vid + '/' + entry;
  assert.match((await request(null, 'GET', previewPath, 200)).data, /<html/i);
  await request(null, 'GET', '/extp/invalid/' + vid + '/' + entry, 403);
  await request(null, 'GET', '/extp/' + token + '/9999/' + entry, 403);
  await api(admin, 'POST', version + '/approve', 200, { note: 'Проверено' });
  const served = await request(null, 'GET', asset, 200);
  assert.match(served.headers.get('content-type'), /text\/html/);
  assert.match(served.headers.get('content-security-policy'), /frame-ancestors https:\/\/vector\.example\.test/);
  assert.equal(served.headers.get('cache-control'), 'no-store');
  await request(null, 'GET', '/ext/' + vid + '/missing.html', 404);
  assert.equal((await api(reader, 'GET', '/extensions?q=' + publication.manifest.id))[0].id, eid);
  await api(reader, 'POST', extension + '/library', 201);
  assert.equal((await api(reader, 'GET', '/extensions/library'))[0].id, eid);
  await api(reader, 'POST', extension + '/report', 201, { reason: 'Требуется дополнительная проверка' });
  await api(reader, 'POST', extension + '/report', 409, { reason: 'Повторное обращение' });
  const report = (await api(admin, 'GET', '/moderation/reports'))[0];
  await api(admin, 'POST', '/moderation/reports/' + report.id + '/resolve');
  assert.deepEqual(await api(admin, 'GET', '/moderation/reports'), []);
  assert.equal((await api(admin, 'GET', '/moderation/reports?all=1'))[0].id, report.id);
  await api(admin, 'POST', '/moderation/extensions/' + eid + '/remove', 200, { reason: 'Проверка снятия с публикации' });
  await request(null, 'GET', asset, 404);
  await api(admin, 'POST', '/moderation/extensions/' + eid + '/restore');
  await request(null, 'GET', asset, 200);
  await api(admin, 'POST', '/moderation/bans', 201, { identifier: author.email, reason: 'Временная блокировка' });
  await api(admin, 'POST', '/moderation/bans', 409, { identifier: author.email, reason: 'Повторная блокировка' });
  assert.equal((await api(admin, 'GET', '/moderation/bans'))[0].user_id, author.id);
  await api(author, 'POST', '/extensions', 403, archive);
  await request(null, 'GET', asset, 404);
  await api(admin, 'DELETE', '/moderation/bans/' + author.id);
  await api(admin, 'DELETE', '/moderation/bans/' + author.id, 404);
  assert.ok((await api(admin, 'GET', '/moderation/log')).some((item) => item.target_id === eid));
  assert.ok((await api(admin, 'GET', '/moderation/extensions')).some((item) => item.id === eid));
  await api(reader, 'DELETE', extension + '/library');
  assert.deepEqual(await api(reader, 'GET', '/extensions/library'), []);
  await api(author, 'DELETE', extension);
  await request(null, 'GET', previewPath, 404);
});

test('расширение проекта обновляется с явными правами и ведёт аудит операций', async () => {
  const owner = await actor('project-owner');
  const observer = await actor('project-observer');
  const moderator = await actor('version-reviewer');
  const project = await ProjectRepository.createProject('План расширений', null, owner.id);
  await ProjectRepository.addParticipantWithRole(project.id, observer.id);
  const publish = (version, permissions, autoApprove = true) => ExtensionRepository.publish(owner.id, {
    manifest: { id: 'notes-fixture', name: 'Заметки', description: 'Сводка этапов', version, permissions },
    sha256: 'a'.repeat(64), warnings: [], size: 12, files: ['index.html'], contents: new Map(),
  }, { autoApprove });
  const first = await publish('1.0.0', ['data:read']);
  const path = '/extensions/projects/' + project.id;
  const extended = path + '/' + first.extension_id;
  const id = first.extension_id;
  await api(observer, 'POST', path, 403, { extension_id: id });
  await api(owner, 'POST', path, 400, { extension_id: id });
  await api(owner, 'POST', '/extensions/' + id + '/library', 201);
  await api(owner, 'POST', path, 201, { extension_id: id, permissions: ['data:read'] });
  assert.equal((await api(observer, 'GET', path))[0].version_id, first.id);
  await api(owner, 'PATCH', extended, 200, { enabled: false });
  assert.equal((await api(owner, 'GET', path))[0].enabled, false);
  await api(owner, 'PATCH', extended, 200, { enabled: true });
  const update = await publish('2.0.0', ['data:read', 'data:write']);
  await api(owner, 'POST', extended + '/update', 400, { permissions: [] });
  await api(owner, 'POST', extended + '/update', 200, { permissions: ['data:write'] });
  assert.equal((await api(owner, 'GET', path))[0].version_id, update.id);
  const data = extended + '/data/notes';
  await api(observer, 'PUT', data + '/plan', 403, { value: 'Сводка' });
  await api(owner, 'PUT', data + '/plan', 204, { value: 'Сводка' });
  assert.deepEqual(await api(observer, 'GET', data), [{ key: 'plan', value: 'Сводка' }]);
  await api(owner, 'DELETE', data + '/plan', 204);
  assert.deepEqual(await api(observer, 'GET', data), []);
  const audit = extended + '/audit';
  await api(observer, 'POST', audit, 204, { entries: [{ method: 'data.list', ok: true }] });
  await api(observer, 'GET', audit, 403);
  assert.equal((await api(owner, 'GET', audit))[0].method, 'data.list');
  await api(owner, 'DELETE', extended);
  assert.deepEqual(await api(observer, 'GET', path), []);
  await api(admin, 'POST', '/platform/moderators', 201, { identifier: moderator.email });
  const pending = await publish('3.0.0', [], false);
  await api(moderator, 'POST', '/moderation/versions/' + pending.id + '/reject', 200, { note: 'Нужны изменения' });
  assert.equal((await api(owner, 'GET', '/extensions/' + id)).versions.find((item) => item.id === pending.id).status, 'REJECTED');
});
