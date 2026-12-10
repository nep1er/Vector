import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const endpoint = 'http://127.0.0.1:45318';
const desktop = fileURLToPath(new URL('../../', import.meta.url));
const suffix = process.platform === 'win32' ? '.exe' : '';
const binary = resolve(process.env.VECTOR_E2E_BINARY || resolve(desktop, `src-tauri/target/release/vector${suffix}`));
const elementKey = 'element-6066-11e4-a52e-4f735466cecf';

async function webdriver(method, path, body) {
  const response = await fetch(endpoint + path, {
    method,
    signal: AbortSignal.timeout(35_000),
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const { value } = await response.json();
  if (!response.ok) throw new Error(value?.message ?? `WebDriver ${response.status}`);
  return value;
}

async function eventually(check, timeout = 20_000) {
  const start = performance.now();
  let lastError;
  while (performance.now() - start < timeout) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(120);
  }
  throw new Error('Timed out waiting for Vector', { cause: lastError });
}

async function startApp() {
  const start = performance.now();
  const session = await webdriver('POST', '/session', {
    capabilities: { alwaysMatch: { 'tauri:options': { application: binary, args: [] } } },
  });
  const command = (method, path, body) => webdriver(method, `/session/${session.sessionId}${path}`, body);
  const evaluate = (script, ...args) => command('POST', '/execute/sync', { script, args });
  const find = (selector) => eventually(async () =>
    (await command('POST', '/elements', { using: 'css selector', value: selector }))[0]?.[elementKey]);
  return {
    elapsed: () => Math.round(performance.now() - start),
    evaluate,
    text: (selector) => eventually(() => evaluate('return document.querySelector(arguments[0])?.innerText', selector)),
    contains: (selector, text) => eventually(() => evaluate(
      'return document.querySelector(arguments[0])?.innerText.includes(arguments[1])', selector, text)),
    click: async (selector) => command('POST', `/element/${await find(selector)}/click`, {}),
    type: async (selector, text) => command('POST', `/element/${await find(selector)}/value`, { text, value: [...text] }),
    quit: () => command('DELETE', ''),
  };
}

function apiFixture() {
  const signer = randomBytes(32);
  const sessions = new Map();
  const firstUser = { id: 501, username: 'Первый участник', email: 'first@example.test', avatar_url: null };
  const secondUser = { id: 502, username: 'Второй участник', email: 'second@example.test', avatar_url: null };
  const fixture = { revision: 1, unavailable: false, outages: 0, writes: 0 };
  fixture.revoke = () => sessions.clear();
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const auth = (user) => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: user.id, exp })}`;
    const token = `${body}.${createHmac('sha256', signer).update(body).digest('base64url')}`;
    sessions.set(token, user);
    return { token, user };
  };
  const handle = async (req, res) => {
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    if (fixture.unavailable) {
      fixture.outages++;
      return json(503, { message: 'Test API briefly unavailable' });
    }
    if (req.method === 'POST' && ['/api/auth/login', '/api/auth/register'].includes(req.url)) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { email, password } = JSON.parse(Buffer.concat(chunks).toString());
      if (password !== 'fixture-password') return json(400, { message: 'Неверный пароль' });
      if (req.url.endsWith('/register') && email === secondUser.email) return json(201, auth(secondUser));
      if (req.url.endsWith('/login') && email === firstUser.email) return json(200, auth(firstUser));
      return json(400, { message: 'Пользователь не найден' });
    }
    const user = sessions.get(req.headers.authorization?.replace(/^Bearer /, ''));
    if (!user) return json(401, { message: 'Сессия истекла' });
    if (req.url === '/api/auth/me') return json(200, user);
    if (req.url === '/api/notifications/unread-count') return json(200, { count: 0, hidden: 0 });
    if (req.url === '/api/projects') {
      if (req.method === 'POST') fixture.writes++;
      return json(200, [{
        id: user.id, title: `Проект ${user.id} v${fixture.revision}`, description: 'Тест REST API',
        avatar_url: null, created_at: '2026-01-01T00:00:00Z',
      }]);
    }
    return json(404, { message: 'Раздел не задан в тестовой фикстуре' });
  };
  let server;
  fixture.connect = () => new Promise((done, reject) => {
    server = createServer((req, res) => void handle(req, res).catch(() => res.writeHead(500).end()));
    server.once('error', reject);
    server.listen(45317, '127.0.0.1', done);
  });
  fixture.disconnect = () => new Promise((done) => {
    if (!server?.listening) return done();
    server.close(done);
    server.closeAllConnections();
  });
  return fixture;
}

async function logout(app) {
  await app.click('.user-btn');
  await app.click('.user-menu [role=menuitem]:last-child');
  await app.contains('.auth-card h2', 'Вход в Vector');
}

test('Windows/Linux Tauri app authenticates, restores a disconnected session and revalidates data', {
  skip: process.platform === 'darwin' && 'WKWebView is outside the open-source tauri-driver support',
  timeout: 125_000,
}, async (t) => {
  assert.ok(existsSync(binary), `Build the test fixture binary first using npm run build:e2e (${binary}).`);
  const fixture = apiFixture();
  await fixture.connect();
  const args = ['--port', '45318', '--native-port', '45319'];
  if (process.env.VECTOR_NATIVE_WEBDRIVER) args.push('--native-driver', process.env.VECTOR_NATIVE_WEBDRIVER);
  const driver = spawn(process.env.VECTOR_TAURI_DRIVER || 'tauri-driver', args, {
    stdio: 'inherit',
    env: { ...process.env, MSEDGEDRIVER_TELEMETRY_OPTOUT: '1' },
  });
  let driverError;
  driver.on('error', (error) => { driverError = error; });
  let app;
  try {
    await eventually(() => webdriver('GET', '/status'), 12_000).catch((error) => { throw driverError ?? error; });
    app = await startApp();
    await app.contains('.auth-card h2', 'Вход в Vector');
    t.diagnostic(`First launch to login via WebDriver: ${app.elapsed()} ms`);
    const origin = await app.evaluate('return location.protocol + "//" + location.host');
    assert.match(origin, /^(tauri:\/\/localhost|http:\/\/tauri\.localhost)$/);
    await app.type('input[type=email]', 'first@example.test');
    await app.type('input[type=password]', 'fixture-password');
    await app.click('.auth-card button');
    await app.contains('.tiles', 'Проект 501 v1');
    assert.equal(await app.evaluate("return localStorage.getItem('vector_token')"), null);
    await app.click('.user-btn');
    await app.click('.theme-switch button:nth-child(4)');
    await eventually(() => app.evaluate("return document.documentElement.dataset.theme === 'plain-dark'"));
    await app.click('.user-menu [role=menuitem]:first-of-type');
    await app.contains('.hero-name', 'Первый участник');
    assert.equal(await app.evaluate('return location.hash'), '#/profile');
    // Let queued asynchronous IPC commits finish before ending the process.
    await delay(400);
    await fixture.disconnect();
    await app.quit();

    app = await startApp();
    await app.contains('.hero-name', 'Первый участник');
    t.diagnostic(`Offline relaunch to cached profile via WebDriver: ${app.elapsed()} ms`);
    await app.contains('.vector-desktop-status', 'Офлайн-просмотр');
    assert.equal(await app.evaluate('return location.hash'), '#/profile');
    assert.equal(await app.evaluate('return document.documentElement.dataset.theme'), 'plain-dark');
    await app.click('.sidebar-brand');
    await app.contains('.tiles', 'Проект 501 v1');
    await app.click('.page-head button');
    await app.type('input[placeholder="Название проекта"]', 'Blocked offline write');
    await app.click('button[type=submit]');
    await app.contains('.notice-err', 'требуется подключение');
    assert.equal(fixture.writes, 0);

    fixture.revision = 2;
    fixture.unavailable = true;
    await fixture.connect();
    await app.evaluate("window.dispatchEvent(new Event('online'))");
    await eventually(() => fixture.outages > 0);
    await app.contains('.vector-desktop-status', 'Офлайн-просмотр');
    fixture.unavailable = false;
    await app.evaluate("window.dispatchEvent(new Event('online'))");
    await app.contains('.tiles', 'Проект 501 v2');
    await logout(app);
    await app.click('.auth-switch a');
    await app.type('input[autocomplete=username]', 'second');
    await app.type('input[type=email]', 'second@example.test');
    await app.type('input[type=password]', 'fixture-password');
    await app.click('.auth-card button');
    await app.contains('.tiles', 'Проект 502 v2');
    assert.doesNotMatch(await app.text('.tiles'), /501/);
    fixture.revoke();
    await app.click('.side-nav a[href="#/tasks"]');
    await app.contains('.auth-card h2', 'Вход в Vector');
    await delay(400);
    await app.quit();

    await fixture.disconnect();
    app = await startApp();
    await app.contains('.auth-card h2', 'Вход в Vector');
    assert.equal(await app.evaluate('return location.hash'), '#/login');
    t.diagnostic(`Logged-out warm start to login via WebDriver: ${app.elapsed()} ms`);
  } finally {
    await app?.quit().catch(() => {});
    await fixture.disconnect();
    driver.kill();
  }
});
