import { expect, test } from 'vitest';
import { cacheable, restorableRoute, unavailable } from '../../src/policy.mts';

test('only selected read requests participate in offline storage', () => {
  for (const path of ['/api/projects/7', '/api/notifications?folder=main', '/api/kanban/todo/2/board']) {
    expect(cacheable('GET', path)).toBe(true);
    expect(cacheable('PATCH', path)).toBe(false);
  }
  for (const path of ['/api/auth/login', '/api/projects/7/invitations', '/api/moderation/queue', '/api/storage/files/1/download']) {
    expect(cacheable('GET', path)).toBe(false);
  }
});

test('last route rejects auth pages and preserves only the supported card query', () => {
  expect(restorableRoute('/projects/12/todo/9?card=10')).toBe('/projects/12/todo/9?card=10');
  expect(restorableRoute('/projects/12/todo/9?other=10')).toBe('/projects/12/todo/9');
  expect(restorableRoute('/profile?unknown=sensitive')).toBe('/profile');
  expect(restorableRoute('/login')).toBeNull();
  expect(restorableRoute('//example.org/')).toBeNull();
});

test('auth and authorization failures never select offline fallback', () => {
  for (const status of [0, 408, 500, 502, 503, 504]) expect(unavailable(status)).toBe(true);
  for (const status of [400, 401, 403, 404, 409, 422, 429]) expect(unavailable(status)).toBe(false);
});
