import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cacheable, restorableRoute, unavailable } from '../../src/policy.mts';

test('only selected read requests participate in offline storage', () => {
  for (const path of ['/api/projects/7', '/api/notifications?folder=main', '/api/kanban/todo/2/board']) {
    assert.equal(cacheable('GET', path), true);
    assert.equal(cacheable('PATCH', path), false);
  }
  for (const path of ['/api/auth/login', '/api/projects/7/invitations', '/api/moderation/queue', '/api/storage/files/1/download']) {
    assert.equal(cacheable('GET', path), false);
  }
});

test('last route rejects auth pages and preserves only the supported card query', () => {
  assert.equal(restorableRoute('/projects/12/todo/9?card=10'), '/projects/12/todo/9?card=10');
  assert.equal(restorableRoute('/projects/12/todo/9?other=10'), '/projects/12/todo/9');
  assert.equal(restorableRoute('/profile?unknown=sensitive'), '/profile');
  assert.equal(restorableRoute('/login'), null);
  assert.equal(restorableRoute('//example.org/'), null);
});

test('auth and authorization failures never select offline fallback', () => {
  for (const status of [0, 408, 500, 502, 503, 504]) assert.equal(unavailable(status), true);
  for (const status of [400, 401, 403, 404, 409, 422, 429]) assert.equal(unavailable(status), false);
});
