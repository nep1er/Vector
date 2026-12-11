import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import bcrypt from 'bcrypt';
import { generateToken } from '../../middleware/authMiddleware.js';
import { mockServerModule } from '../helpers/http.mjs';
import { listen } from '../helpers/listen.mjs';

const password = 'example-password';
const profile = { id: 21, username: 'Tester', email: 'tester@example.test', avatar_url: null };
const record = { ...profile, password_hash: await bcrypt.hash(password, 4) };
const users = {
  findByEmail: mock.fn(),
  createUser: mock.fn(),
  findById: mock.fn(),
  findByIdWithPassword: mock.fn(),
  updateUsername: mock.fn(),
  updateEmail: mock.fn(),
  updatePassword: mock.fn(),
  updateAvatar: mock.fn(),
  deleteUser: mock.fn(),
};

process.env.JWT_SECRET = 'vector-http-auth-test';
mockServerModule('db/UserRepository.js', { UserRepository: users });
let http;

before(async () => {
  const { default: app } = await import('../../app.js');
  http = await listen(app);
});
after(() => http?.close());
beforeEach(() => {
  for (const fn of Object.values(users)) {
    fn.mock.resetCalls();
    fn.mock.mockImplementation(() => undefined);
  }
});

async function request(path, { method = 'GET', body, token, contentType = 'application/json', headers = {} } = {}) {
  const response = await fetch(http.url + '/api/auth' + path, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': contentType }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: contentType === 'application/json' ? JSON.stringify(body) : body,
  });
  const cookie = response.headers.get('set-cookie');
  return { status: response.status, data: await response.json(), ...(cookie && { cookie }) };
}

test('веб-вход выдаёт HttpOnly cookie и завершает сессию через logout', async () => {
  users.findByEmail.mock.mockImplementation(() => record);
  users.findById.mock.mockImplementation(() => profile);
  const web = { 'X-Vector-Session': 'web' };
  assert.equal((await request('/me')).status, 401);
  const login = await request('/login', {
    method: 'POST', body: { email: profile.email, password }, headers: web,
  });
  assert.equal(login.status, 200);
  assert.equal(login.data.token, undefined);
  assert.match(login.cookie, /^vector_session=.+;.*HttpOnly; SameSite=Lax/);
  assert.match(login.cookie, /; Max-Age=21600;/);
  const cookie = login.cookie.split(';')[0];
  assert.deepEqual((await request('/me', { headers: { Cookie: cookie } })).data, profile);
  const blocked = await request('/profile/username', {
    method: 'PATCH', body: { username: 'Новый' }, headers: { Cookie: cookie },
  });
  assert.equal(blocked.status, 403);
  assert.equal(users.updateUsername.mock.callCount(), 0);
  users.updateUsername.mock.mockImplementation(() => ({ ...profile, username: 'Новый' }));
  const updated = await request('/profile/username', {
    method: 'PATCH', body: { username: 'Новый' }, headers: { ...web, Cookie: cookie },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.username, 'Новый');
  assert.equal((await request('/logout', { method: 'POST', headers: { Cookie: cookie } })).status, 403);
  const logout = await request('/logout', { method: 'POST', headers: { ...web, Cookie: cookie } });
  assert.equal(logout.status, 200);
  assert.match(logout.cookie, /^vector_session=;/);
  assert.equal((await request('/me', { headers: { Cookie: 'vector_session=' } })).status, 401);
});

test('регистрация веб-пользователя выдаёт cookie, а удаление аккаунта очищает её', async (t) => {
  const previous = process.env.NODE_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  process.env.NODE_ENV = 'production';
  users.createUser.mock.mockImplementation(() => profile);
  users.findById.mock.mockImplementation(() => profile);
  const web = { 'X-Vector-Session': 'web' };
  const registered = await request('/register', {
    method: 'POST', headers: web, body: { username: profile.username, email: profile.email, password },
  });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.token, undefined);
  assert.match(registered.cookie, /; Secure;/);
  const deleted = await request('/account', {
    method: 'DELETE', headers: { ...web, Cookie: registered.cookie.split(';')[0] },
  });
  assert.equal(deleted.status, 200);
  assert.match(deleted.cookie, /^vector_session=;/);
});

for (const [label, invalid, message] of [
  ['нет имени', { username: '  ' }, /обязательные поля/],
  ['нет email', { email: '' }, /обязательные поля/],
  ['нет пароля', { password: '' }, /обязательные поля/],
  ['неверный email', { email: 'example' }, /корректный email/],
  ['длинное имя', { username: 'x'.repeat(51) }, /50 символов/],
  ['короткий пароль', { password: '12345' }, /6 символов/],
]) {
  test(`регистрация: ${label} → 400, пользователь не создан`, async () => {
    users.createUser.mock.mockImplementation(() => profile);
    const body = { username: profile.username, email: profile.email, password, ...invalid };
    const response = await request('/register', { method: 'POST', body });
    assert.equal(response.status, 400);
    assert.match(response.data.message, message);
    assert.equal(users.createUser.mock.callCount(), 0);
  });
}

test('регистрация → 201, пароль захеширован, JWT открывает /me', async () => {
  users.createUser.mock.mockImplementation(() => profile);
  users.findById.mock.mockImplementation(() => profile);
  const { status, data } = await request('/register', {
    method: 'POST',
    body: { username: ' Tester ', email: ' tester@example.test ', password: '123456' },
  });
  assert.equal(status, 201);
  assert.deepEqual(data.user, profile);
  const [username, email, hash] = users.createUser.mock.calls[0].arguments;
  assert.equal(username, profile.username);
  assert.equal(email, profile.email);
  assert.ok(await bcrypt.compare('123456', hash));
  assert.deepEqual(await request('/me', { token: data.token }), { status: 200, data: profile });
  assert.deepEqual(users.findById.mock.calls[0].arguments, [profile.id]);
});

test('повторная регистрация с тем же email → 409', async () => {
  users.findByEmail.mock.mockImplementation(() => record);
  const result = await request('/register', {
    method: 'POST', body: { username: 'Second', email: profile.email, password },
  });
  assert.equal(result.status, 409);
  assert.match(result.data.message, /уже зарегистрирован/);
  assert.equal(users.createUser.mock.callCount(), 0);
});

test('вход: неизвестный email и неверный пароль возвращают 400 без токена', async () => {
  const login = (value) => request('/login', {
    method: 'POST', body: { email: profile.email, password: value },
  });
  const unknown = await login(password);
  assert.deepEqual(unknown, { status: 400, data: { message: 'Пользователь не найден' } });
  users.findByEmail.mock.mockImplementation(() => record);
  const wrongPassword = await login('incorrect');
  assert.deepEqual(wrongPassword, { status: 400, data: { message: 'Введен неверный пароль' } });
});

test('вход возвращает публичный профиль и валидный JWT, /me требует действующего пользователя', async () => {
  users.findByEmail.mock.mockImplementation(() => record);
  const result = await request('/login', {
    method: 'POST', body: { email: ' tester@example.test  ', password },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.data.user, profile);
  assert.deepEqual(users.findByEmail.mock.calls[0].arguments, [profile.email]);

  assert.equal((await request('/me')).status, 401);
  assert.equal(users.findById.mock.callCount(), 0);
  const deleted = await request('/me', { token: result.data.token });
  assert.equal(deleted.status, 401);
  assert.deepEqual(users.findById.mock.calls[0].arguments, [profile.id]);
});

function patchProfile(section, body) {
  return request('/profile/' + section, { method: 'PATCH', body, token: generateToken(profile.id, profile.email) });
}

for (const [section, body] of [
  ['username', {}],
  ['username', { username: 'x'.repeat(51) }],
  ['email', { email: 'not-an-email' }],
  ['password', { oldPassword: password, newPassword: '12345' }],
  ['avatar', { avatarUrl: 'x'.repeat(513) }],
]) {
  test(`профиль: некорректное поле ${section} → 400 до сохранения`, async () => {
    const result = await patchProfile(section, body);
    assert.equal(result.status, 400);
    assert.ok(result.data.message);
    for (const fn of [users.updateUsername, users.updateEmail, users.updatePassword, users.updateAvatar]) {
      assert.equal(fn.mock.callCount(), 0);
    }
  });
}

test('профиль: имя обрезается, занятое имя возвращает 409', async () => {
  const updated = { ...profile, username: 'Новое имя' };
  users.updateUsername.mock.mockImplementation(() => updated);
  assert.deepEqual(await patchProfile('username', { username: ' Новое имя ' }), { status: 200, data: updated });
  assert.deepEqual(users.updateUsername.mock.calls[0].arguments, [profile.id, updated.username]);
  users.updateUsername.mock.mockImplementation(() => {
    throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'users_username_key' });
  });
  const duplicate = await patchProfile('username', { username: 'Занято' });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.data.message, /имя пользователя/i);
});

test('профиль: свой прежний email допустим, чужой email отклоняется', async () => {
  users.findByEmail.mock.mockImplementation(() => ({ ...record, id: profile.id + 1 }));
  const duplicate = await patchProfile('email', { email: profile.email });
  assert.equal(duplicate.status, 409);
  assert.equal(users.updateEmail.mock.callCount(), 0);

  users.findByEmail.mock.mockImplementation(() => record);
  users.updateEmail.mock.mockImplementation(() => profile);
  assert.deepEqual(await patchProfile('email', { email: ' ' + profile.email + ' ' }), { status: 200, data: profile });
  assert.deepEqual(users.updateEmail.mock.calls[0].arguments, [profile.id, profile.email]);
});

test('профиль: меняет только пароль текущего пользователя после проверки старого', async () => {
  const newPassword = 'new-password';
  const payload = { oldPassword: password, newPassword };
  assert.equal((await patchProfile('password', payload)).status, 401);
  users.findByIdWithPassword.mock.mockImplementation(() => ({ ...record, email: 'updated@example.test' }));
  assert.equal((await patchProfile('password', { ...payload, oldPassword: 'wrong-password' })).status, 400);
  assert.equal(users.updatePassword.mock.callCount(), 0);
  assert.equal((await patchProfile('password', payload)).status, 200);
  const [id, hash] = users.updatePassword.mock.calls[0].arguments;
  assert.equal(id, profile.id);
  assert.ok(await bcrypt.compare(newPassword, hash));
});

test('профиль: очищает аватар и отклоняет файл с неверной сигнатурой', async () => {
  users.updateAvatar.mock.mockImplementation(() => profile);
  assert.deepEqual(await patchProfile('avatar', { avatarUrl: '' }), { status: 200, data: profile });
  assert.deepEqual(users.updateAvatar.mock.calls[0].arguments, [profile.id, '']);

  const result = await request('/profile/avatar/upload', {
    method: 'POST', token: generateToken(profile.id, profile.email),
    body: Buffer.from('not an image'), contentType: 'image/png',
  });
  assert.equal(result.status, 400);
  assert.match(result.data.message, /PNG, JPEG или WebP/);
  assert.equal(users.updateAvatar.mock.callCount(), 1);
});

test('удаление аккаунта требует JWT и передаёт репозиторию только id текущего пользователя', async () => {
  const method = 'DELETE';
  assert.equal((await request('/account', { method })).status, 401);
  assert.equal(users.deleteUser.mock.callCount(), 0);
  users.findById.mock.mockImplementation(() => profile);
  const deleted = await request('/account', { method, token: generateToken(profile.id, profile.email) });
  assert.equal(deleted.status, 200);
  assert.match(deleted.data.message, /аккаунт.*удалены/);
  assert.deepEqual(users.deleteUser.mock.calls[0].arguments, [profile.id]);
});
