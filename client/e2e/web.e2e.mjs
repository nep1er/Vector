import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import webdriver from 'selenium-webdriver';
import chrome from 'selenium-webdriver/chrome.js';
import { mockServerModule } from '../../server/tests/helpers/http.mjs';
import { listen } from '../../server/tests/helpers/listen.mjs';
import { createPostgresFixture } from '../../server/tests/helpers/postgres.mjs';

const { Builder, Browser, By, until } = webdriver;
const { static: serveStatic } = createRequire(new URL('../../server/package.json', import.meta.url))('express');
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const artifacts = resolve(process.env.VECTOR_E2E_ARTIFACTS ?? 'coverage/selenium');
const password = 'Vector-fixture-2026!';
let database;
let http;

before(async () => {
  assert.ok(process.env.VECTOR_TEST_DATABASE_URL, 'Задайте VECTOR_TEST_DATABASE_URL для тестовой PostgreSQL');
  await access(resolve(dist, 'index.html'));
  database = await createPostgresFixture(process.env.VECTOR_TEST_DATABASE_URL);
  mockServerModule('config/db.js', { pool: database.pool });
  process.env.JWT_SECRET = randomUUID();

  const { default: web } = await import('../../server/app.js');
  web.use('/api', (_req, res) => res.status(404).json({ message: 'Маршрут API не найден' }));
  web.use(serveStatic(dist));
  web.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  http = await listen(web);
});

after(async () => {
  try {
    await http?.close();
  } finally {
    await database?.close();
  }
});

async function register(username) {
  const email = `${username}@example.test`;
  const response = await fetch(http.url + '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, email, password }),
  });
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return { email, token: body.token, id: body.user.id };
}

async function withChrome(t, slug, run) {
  const builder = new Builder().forBrowser(Browser.CHROME)
    .setChromeOptions(new chrome.Options().addArguments('--headless', '--window-size=1440,1000'));
  if (process.env.VECTOR_CHROMEDRIVER) {
    builder.setChromeService(new chrome.ServiceBuilder(process.env.VECTOR_CHROMEDRIVER));
  }
  const driver = await builder.build();
  try {
    await driver.manage().setTimeouts({ pageLoad: 15_000 });
    await run(driver);
  } catch (error) {
    try {
      await mkdir(artifacts, { recursive: true });
      await writeFile(resolve(artifacts, slug + '.png'), Buffer.from(await driver.takeScreenshot(), 'base64'));
    } catch (screenshotError) {
      t.diagnostic(`Не удалось сохранить снимок браузера. ${screenshotError.message}`);
    }
    throw error;
  } finally {
    await driver.quit();
  }
}

async function visible(driver, selector) {
  const element = await driver.wait(until.elementLocated(By.css(selector)), 10_000);
  return driver.wait(until.elementIsVisible(element), 10_000);
}

async function submitLogin(driver, email, value) {
  const emailField = await visible(driver, 'form input[type="email"]');
  await emailField.clear();
  await emailField.sendKeys(email);
  const passwordField = await visible(driver, 'form input[type="password"]');
  await passwordField.clear();
  await passwordField.sendKeys(value);
  await (await visible(driver, 'form button[type="submit"], .auth-card button')).click();
}

async function createForBrowser(actor, route, body) {
  const response = await fetch(http.url + '/api' + route, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + actor.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const record = await response.json();
  assert.equal(response.status, 201, JSON.stringify(record));
  return record;
}

test('WEB-05: поиск по графу проекта открывает вложенный этап', { timeout: 60_000 }, async (t) => {
  const owner = await register('browser-graph');
  const project = await createForBrowser(owner, '/projects', { title: 'Граф для Selenium' });
  const stage = await createForBrowser(owner, '/tasks/projects/' + project.id + '/roadmap', { title: 'Подготовка выпуска' });
  const projectUrl = http.url + '/projects/' + project.id;
  await withChrome(t, 'web-05', async (driver) => {
    await driver.get(http.url + '/login');
    await submitLogin(driver, owner.email, password);
    await visible(driver, '.page-head h1');
    await driver.get(projectUrl);
    await (await visible(driver, 'button[aria-label="Граф проекта"]')).click();
    const graph = 'dialog[open][aria-label="Граф проекта"]';
    const input = await visible(driver, graph + ' input[type="search"]');
    await input.sendKeys('ВЫПУСКА');
    const result = await visible(driver, graph + ' .project-graph-results button');
    assert.match(await result.getText(), /Подготовка выпуска/);
    await result.click();
    const link = await visible(driver, graph + ' [data-node-id="' + stage.id + '"]');
    assert.equal(await driver.executeScript('return document.activeElement === arguments[0]', link), true);
    await (await visible(driver, graph + ' .project-graph-view-switch button:last-child')).click();
    await (await visible(driver, graph + ' [data-node-id="' + stage.id + '"]')).click();
    await driver.wait(until.urlIs(projectUrl + '/roadmap/' + stage.id), 10_000);
    assert.equal((await driver.findElements(By.css(graph))).length, 0);
    await (await visible(driver, 'button[aria-label="Граф проекта"]')).click();
    assert.equal(await (await visible(driver, graph + ' .project-graph-view-switch button:last-child')).getAttribute('aria-pressed'), 'true');
  });
});

test('WEB-06: удалённая из проекта страница расширения показывает причину недоступности', { timeout: 60_000 }, async (t) => {
  const owner = await register('browser-extension-missing');
  const project = await createForBrowser(owner, '/projects', { title: 'Проект без расширений' });
  const projectUrl = http.url + '/projects/' + project.id;
  await withChrome(t, 'web-06', async (driver) => {
    await driver.get(http.url + '/login');
    await submitLogin(driver, owner.email, password);
    await visible(driver, '.page-head h1');
    await driver.get(projectUrl + '/ext/9999/overview');
    assert.equal(await (await visible(driver, '.ext-page .notice-err')).getText(), 'Расширение не подключено к этому проекту');
    assert.equal((await driver.findElements(By.css('.ext-page iframe'))).length, 0);
    await (await visible(driver, '.ext-page a')).click();
    await driver.wait(until.urlIs(projectUrl), 10_000);
  });
});

test('WEB-01: отказ при неверном пароле, повторный вход и выход', { timeout: 60_000 }, async (t) => {
  const { email } = await register('browser-login');
  await withChrome(t, 'web-01', async (driver) => {
    await driver.get(http.url + '/');
    await driver.wait(until.urlIs(http.url + '/login'), 10_000);
    await submitLogin(driver, email, 'wrong-password');
    assert.equal(await (await visible(driver, '[role="alert"]')).getText(), 'Введен неверный пароль');
    assert.equal(await driver.getCurrentUrl(), http.url + '/login');
    await submitLogin(driver, email, password);
    assert.equal(await (await visible(driver, '.page-head h1')).getText(), 'Проекты');
    assert.equal(await driver.executeScript("return localStorage.getItem('vector_token')"), null);
    await driver.get(http.url + '/api/auth/me');
    const cookie = await driver.manage().getCookie('vector_session');
    assert.equal(cookie?.httpOnly, true);
    assert.equal(cookie.path, '/api');
    assert.equal(await driver.executeScript("return document.cookie.includes('vector_session=')"), false);
    await driver.get(http.url + '/');
    await visible(driver, '.page-head h1');
    await (await visible(driver, '.user-btn')).click();
    const logout = await visible(driver, '.user-menu [role="menuitem"]:last-child');
    assert.equal(await logout.getText(), 'Выйти');
    await logout.click();
    await driver.wait(until.urlIs(http.url + '/login'), 10_000);
    await driver.get(http.url + '/profile');
    await driver.wait(until.urlIs(http.url + '/login'), 10_000);
  });
});

test('WEB-02: создание проекта через форму и загрузка RoadMap после обновления', { timeout: 60_000 }, async (t) => {
  const { email, id } = await register('browser-project');
  const title = 'Проект Selenium';
  await withChrome(t, 'web-02', async (driver) => {
    await driver.get(http.url + '/login');
    await submitLogin(driver, email, password);
    await (await visible(driver, '.page-head button')).click();
    await (await visible(driver, '[role="dialog"] button[type="submit"]')).click();
    assert.equal(await (await visible(driver, '[role="dialog"] .notice-err')).getText(), 'Введите название проекта');
    await (await visible(driver, '[role="dialog"] input[placeholder="Название проекта"]')).sendKeys(title);
    await (await visible(driver, '[role="dialog"] button[type="submit"]')).click();
    await driver.wait(until.urlMatches(/\/projects\/\d+$/), 10_000);
    assert.equal(await (await visible(driver, '.crumb-current')).getText(), title);
    await driver.navigate().refresh();
    assert.equal(await (await visible(driver, '.crumb-current')).getText(), title);
    assert.ok(await visible(driver, 'button[aria-label="Добавить участника"]'));
    await (await visible(driver, '[aria-label="Vector — к списку проектов"]')).click();
    assert.equal(await (await visible(driver, '.tile-title')).getText(), title);
  });
  const result = await database.pool.query(
    `SELECT p.title, t.title AS roadmap_title FROM project p
     JOIN project_participants pp ON pp.project_id = p.id
     JOIN task t ON t.project_id = p.id AND t.parent_roadmap_id IS NULL
     WHERE pp.user_id = $1`, [id],
  );
  assert.deepEqual(result.rows, [{ title, roadmap_title: `Главный план: ${title}` }]);
});

test('WEB-03: чужой проект недоступен через браузер и API', { timeout: 60_000 }, async (t) => {
  const owner = await register('browser-owner');
  const guest = await register('browser-guest');
  const created = await fetch(http.url + '/api/projects', {
    method: 'POST',
    headers: { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Закрытый проект' }),
  });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const projectUrl = http.url + '/projects/' + id;
  const denied = await fetch(http.url + '/api/projects/' + id, { headers: { Authorization: `Bearer ${guest.token}` } });
  assert.equal(denied.status, 403);
  assert.match((await denied.json()).message, /Нет доступа/);

  await withChrome(t, 'web-03', async (driver) => {
    await driver.get(http.url + '/login');
    await submitLogin(driver, guest.email, password);
    await visible(driver, '.page-head h1');
    await driver.get(projectUrl);
    assert.match(await (await visible(driver, '.notice-err')).getText(), /Нет доступа/);
    assert.equal((await driver.findElements(By.css('.crumb-current'))).length, 0);
  });
});

test('WEB-04: регистрация через браузер и восстановление сессии после обновления', { timeout: 60_000 }, async (t) => {
  const username = 'browser-registration';
  const email = username + '@example.test';
  await withChrome(t, 'web-04', async (driver) => {
    await driver.get(http.url + '/register');
    await (await visible(driver, 'form input[autocomplete="username"]')).sendKeys(username);
    await submitLogin(driver, email, '12345');
    assert.equal(await (await visible(driver, '[role="alert"]')).getText(), 'Пароль должен быть не короче 6 символов');
    assert.equal(await driver.getCurrentUrl(), http.url + '/register');
    await submitLogin(driver, email, password);
    assert.equal(await (await visible(driver, '.page-head h1')).getText(), 'Проекты');
    await driver.navigate().refresh();
    assert.equal(await (await visible(driver, '.page-head h1')).getText(), 'Проекты');
    assert.match(await (await visible(driver, '.user-btn')).getText(), /browser-registration/);
  });
  const result = await database.pool.query('SELECT username FROM users WHERE email = $1', [email]);
  assert.deepEqual(result.rows, [{ username }]);
});

test('DB-01: ошибка внешнего ключа откатывает создание проекта', async () => {
  const { ProjectRepository } = await import('../../server/db/ProjectRepository.js');
  const title = 'Проект, который должен быть откачен';
  await assert.rejects(ProjectRepository.createProject(title, null, -1), { code: '23503' });
  const result = await database.pool.query('SELECT id FROM project WHERE title = $1', [title]);
  assert.deepEqual(result.rows, []);
});

test('DB-02: даты этапа должны укладываться в период родительского этапа', async () => {
  const { id } = await register('roadmap-owner');
  const { ProjectRepository } = await import('../../server/db/ProjectRepository.js');
  const { RoadmapRepository } = await import('../../server/db/RoadmapRepository.js');
  const project = await ProjectRepository.createProject('Проверка дат', null, id);
  const first = '2026-03-02T00:00:00.000Z';
  const last = '2026-03-08T23:59:59.000Z';
  const parent = await RoadmapRepository.createRoadmapStage(
    project.id, 'Родительский этап', first, last,
  );
  await assert.rejects(
    RoadmapRepository.createRoadmapStage(project.id, 'Слишком поздно', first, '2026-03-09T00:00:00.000Z', parent.id),
    /позже окончания родительского этапа/,
  );
  const child = await RoadmapRepository.createRoadmapStage(
    project.id, 'Разрешённый этап', first, last, parent.id,
  );
  const result = await database.pool.query(
    'SELECT t.id, r.title FROM task t JOIN roadmap_task r ON r.task_id = t.id WHERE t.parent_roadmap_id = $1', [parent.id],
  );
  assert.deepEqual(result.rows, [{ id: child.id, title: 'Разрешённый этап' }]);
});
