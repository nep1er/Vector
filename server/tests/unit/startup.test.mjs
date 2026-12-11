import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mock, test } from 'node:test';

test('запуск использует настроенный порт и сообщает адрес документации', async (t) => {
  process.env.PORT = '43123';
  process.env.JWT_SECRET = 'vector-startup-test-secret';
  const listen = t.mock.fn((_port, started) => started());
  const log = t.mock.method(console, 'log', () => {});
  const stub = mock.module(new URL('../../app.js', import.meta.url).href, { defaultExport: { listen } });
  try {
    await import('../../index.js');
    assert.equal(listen.mock.calls[0].arguments[0], '43123');
    assert.ok(log.mock.calls.some((item) => item.arguments[0].includes('http://localhost:43123/docs')));
  } finally {
    stub.restore();
  }
});

test('пул PostgreSQL преобразует bigint и регистрирует события соединения', async (t) => {
  const parser = t.mock.fn();
  const pool = new EventEmitter();
  class Pool {
    constructor() { return pool; }
  }
  const stub = mock.module('pg', { defaultExport: { Pool, types: { setTypeParser: parser } } });
  const log = t.mock.method(console, 'log', () => {});
  const onError = t.mock.method(console, 'error', () => {});
  try {
    assert.equal((await import('../../config/db.js')).pool, pool);
    const [oid, parse] = parser.mock.calls[0].arguments;
    assert.equal(oid, 20);
    assert.equal(parse('4096'), 4096);
    pool.emit('connect');
    assert.ok(log.mock.calls.some((item) => item.arguments[0].includes('Соединение установлено')));
    const failure = new Error('Проверка события пула');
    pool.emit('error', failure);
    assert.ok(onError.mock.calls.some((item) => item.arguments.includes(failure)));
  } finally {
    stub.restore();
  }
});
