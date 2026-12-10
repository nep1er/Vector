import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { ThemeProvider } from '../../theme/ThemeContext';
import { columns, members, root, todo } from '../../test/kanban';
import type { ExtPermission } from '../../types';
import ExtensionFrame from './ExtensionFrame';

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 7, username: 'Анна' } }) }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const permissions: ExtPermission[] = ['tasks:read', 'tasks:write', 'kanban:read', 'kanban:write',
  'members:read', 'storage:read', 'data:read', 'data:write', 'ui:task-panel'];

function open(demo = false, granted = permissions) {
  const height = vi.fn();
  const view = render(<ThemeProvider>
    <ExtensionFrame title="Расширение" src="about:blank" projectId={1} extensionId={2}
      viewId="summary" demo={demo} permissions={granted} panel onHeight={height} context={{ taskId: 6 }} />
  </ThemeProvider>);
  const iframe = screen.getByTitle<HTMLIFrameElement>('Расширение');
  const source = iframe.contentWindow!;
  const post = vi.spyOn(source, 'postMessage').mockImplementation(() => {});
  const receive = (data: object, sender: Window = source) => act(async () => {
    window.dispatchEvent(new MessageEvent('message', { source: sender, data: { vector: 1, ...data } }));
  });
  let id = 0;
  const call = async (method: string, params = {}) => {
    const requestId = ++id;
    await receive({ id: requestId, method, params });
    const answer = post.mock.calls.find(([message]) => message.id === requestId)?.[0];
    expect(answer).toBeDefined();
    return answer;
  };
  return { ...view, iframe, post, receive, call, height };
}

it('передаёт контекст, списки проекта и разрешённые изменения через мост', async () => {
  const tree = vi.spyOn(api.tasks, 'tree').mockResolvedValue([{ ...root, description: 'План', children: [todo] }]);
  const statuses = vi.spyOn(api.tasks, 'statuses').mockResolvedValue([{ id: 1, code: 'DONE', name: 'Готово' }]);
  const dates = vi.spyOn(api.tasks, 'updateDates').mockResolvedValue({ ...todo, start_date: '2026-03-05', end_date: null });
  const status = vi.spyOn(api.tasks, 'setStatus').mockResolvedValue({ ...todo, status_id: 1 });
  const board = vi.spyOn(api.kanban, 'getBoard').mockResolvedValue(columns);
  const move = vi.spyOn(api.kanban, 'moveCard').mockResolvedValue(columns[0].cards[0]);
  vi.spyOn(api.projects, 'participants').mockResolvedValue(members);
  vi.spyOn(api.storage, 'list').mockResolvedValue([{ id: 4, name: 'Файлы', files: [{
    id: 5, name: 'План', resource_path: 'https://example.test/plan', project_storage_id: 4,
    resource_type: 'LINK', uploaded_by: 7, created_at: '2026-03-05',
  }], project_id: 1, description: null, created_at: '2026-03-05', visible_roles: [] }]);
  const list = vi.spyOn(api.extensions, 'dataList').mockResolvedValue([{ key: 'plan', value: 1 }]);
  const set = vi.spyOn(api.extensions, 'dataSet').mockResolvedValue(undefined);
  const remove = vi.spyOn(api.extensions, 'dataRemove').mockResolvedValue(undefined);
  const audit = vi.spyOn(api.extensions, 'recordAudit').mockResolvedValue(undefined);
  const frame = open();
  expect(frame.iframe.getAttribute('sandbox')).toBe('allow-scripts');
  await frame.receive({ event: 'hello' }, window);
  expect(frame.post.mock.calls.some(([m]) => m.event === 'ready')).toBe(false);
  await frame.receive({ event: 'hello' });
  expect(frame.post).toHaveBeenCalledWith(expect.objectContaining({ event: 'ready',
    context: expect.objectContaining({ projectId: 1, user: { id: 7, username: 'Анна' }, taskId: 6,
      permissions, theme: 'light', viewId: 'summary' }) }), '*');
  expect((await frame.call('tasks.list')).result).toEqual([
    expect.objectContaining({ id: root.id, parent_id: null, description: 'План' }),
    expect.objectContaining({ id: todo.id, parent_id: root.id }),
  ]);
  expect((await frame.call('tasks.statuses')).result).toEqual([{ id: 1, name: 'Готово' }]);
  expect(tree).toHaveBeenCalledWith(1);
  expect(statuses).toHaveBeenCalledOnce();
  expect((await frame.call('tasks.updateDates', { id: 6, startDate: '2026-03-05' })).result.start_date).toBe('2026-03-05');
  expect(dates).toHaveBeenCalledWith(6, '2026-03-05', undefined, false);
  expect((await frame.call('tasks.setStatus', { id: 6, statusId: 1 })).result.status_id).toBe(1);
  expect(status).toHaveBeenCalledWith(6, 1);
  expect((await frame.call('kanban.board', { todoId: 6 })).result[0].cards[0]).toMatchObject({
    id: 31, done: false, work_date: '2026-03-05', assignees: members.map((m) => m.username),
  });
  expect(board).toHaveBeenCalledWith(6);
  expect((await frame.call('kanban.moveCard', { cardId: 31, columnId: 12, index: 0 })).result).toEqual({ ok: true });
  expect(move).toHaveBeenCalledWith(31, 12, 0);
  expect((await frame.call('members.list')).result[0]).toEqual({
    user_id: members[0].user_id, username: 'Анна', avatar_url: null, roles: [],
  });
  expect((await frame.call('storage.list')).result).toEqual([{ id: 4, name: 'Файлы', files: [{ id: 5, name: 'План' }] }]);
  expect((await frame.call('data.list', { collection: 'notes' })).result).toEqual([{ key: 'plan', value: 1 }]);
  await frame.call('data.set', { collection: 'notes', key: 'plan', value: 2 });
  await frame.call('data.remove', { collection: 'notes', key: 'plan' });
  expect(list).toHaveBeenCalledWith(1, 2, 'notes');
  expect(set).toHaveBeenCalledWith(1, 2, 'notes', 'plan', 2);
  expect(remove).toHaveBeenCalledWith(1, 2, 'notes', 'plan');
  expect((await frame.call('ui.resize', { height: 900 })).result.height).toBe(600);
  expect(frame.height).toHaveBeenLastCalledWith(600);
  frame.unmount();
  expect(audit).toHaveBeenCalledWith(1, 2, expect.arrayContaining([
    { method: 'data.set', ok: true }, { method: 'tasks.updateDates', ok: true },
  ]));
  expect(audit.mock.calls[0][2].some((entry) => entry.method === 'ui.resize')).toBe(false);
});

it('изолирует демонстрационные данные от API и удаляет записи из памяти', async () => {
  const tasks = vi.spyOn(api.tasks, 'tree');
  const write = vi.spyOn(api.extensions, 'dataSet');
  const audit = vi.spyOn(api.extensions, 'recordAudit');
  const frame = open(true);
  expect((await frame.call('tasks.list')).result).toHaveLength(5);
  expect((await frame.call('tasks.statuses')).result).toHaveLength(6);
  expect((await frame.call('tasks.updateDates', { id: 1, startDate: '2026-03-05' })).result.ok).toBe(true);
  expect((await frame.call('tasks.setStatus', { id: 1, statusId: 2 })).result.ok).toBe(true);
  expect((await frame.call('kanban.board', { todoId: 3 })).result).toEqual([]);
  expect((await frame.call('members.list')).result).toHaveLength(2);
  expect((await frame.call('storage.list')).result[0].name).toBe('Документы');
  const entry = { collection: 'notes', key: 'plan' };
  await frame.call('data.set', { ...entry, value: 'Сводка' });
  expect((await frame.call('data.list', entry)).result).toEqual([{ key: 'plan', value: 'Сводка' }]);
  await frame.call('data.remove', entry);
  expect((await frame.call('data.list', entry)).result).toEqual([]);
  expect((await frame.call('ui.resize', { height: 20 })).result.height).toBe(80);
  frame.unmount();
  expect(tasks).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(audit).not.toHaveBeenCalled();
});

it('отвечает понятной ошибкой на неверные параметры и сохраняет отказ в журнале', async () => {
  vi.spyOn(api.tasks, 'tree').mockResolvedValue([root]);
  const update = vi.spyOn(api.tasks, 'updateDates');
  const audit = vi.spyOn(api.extensions, 'recordAudit').mockResolvedValue(undefined);
  const frame = open(false, ['tasks:write', 'data:read']);
  expect(await frame.call('tasks.updateDates', { id: todo.id, startDate: 'не дата' }))
    .toMatchObject({ ok: false, error: { code: 'DENIED', message: /формате/ } });
  expect(await frame.call('tasks.updateDates', { id: 4000 }))
    .toMatchObject({ ok: false, error: { code: 'DENIED', message: /не принадлежит/ } });
  expect(await frame.call('data.list')).toMatchObject({ ok: false, error: { code: 'DENIED', message: /collection/ } });
  expect(await frame.call('members.list')).toMatchObject({ ok: false, error: { code: 'DENIED' } });
  expect(await frame.call('ui.resize', { height: 160 })).toMatchObject({ ok: false, error: { code: 'DENIED' } });
  expect(await frame.call('notSupported')).toMatchObject({ ok: false, error: { code: 'UNKNOWN' } });
  expect(update).not.toHaveBeenCalled();
  frame.unmount();
  expect(audit).toHaveBeenCalledWith(1, 2, expect.arrayContaining([{ method: 'data.list', ok: false }]));
});

it('отправляет iframe актуальные параметры темы', async () => {
  const frame = open(true);
  await waitFor(() => expect(frame.post).toHaveBeenCalledWith(
    expect.objectContaining({ event: 'theme', theme: 'light' }), '*',
  ));
});
