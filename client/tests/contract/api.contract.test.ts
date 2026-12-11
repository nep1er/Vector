import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../../src/api';

const webHeaders = (headers: Record<string, string> = {}) => new Headers({ ...headers, 'X-Vector-Session': 'web' });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

type RequestCase = [string, () => Promise<unknown>, string, string, unknown?];
const shift = { roadmapId: 3, fromDate: '2026-03-05', days: -2 };
const change = { title: 'План' };
const requests: RequestCase[] = [
  ['список проектов', () => api.projects.list(), 'GET', '/projects'],
  ['проект', () => api.projects.get(71), 'GET', '/projects/71'],
  ['новый проект', () => api.projects.create('План'), 'POST', '/projects', change],
  ['изменение проекта', () => api.projects.update(71, change), 'PATCH', '/projects/71', change],
  ['добавление участника', () => api.projects.addParticipant(71, 8), 'POST', '/projects/71/participants', { userId: 8 }],
  ['участники', () => api.projects.participants(71), 'GET', '/projects/71/participants'],
  ['добавление роли участнику', () => api.projects.addParticipantRole(71, 8, 2), 'POST', '/projects/71/participants/8/roles', { roleId: 2 }],
  ['снятие роли участника', () => api.projects.removeParticipantRole(71, 8, 2), 'DELETE', '/projects/71/participants/8/roles/2'],
  ['смена роли участника', () => api.projects.setParticipantRole(71, 8, 2), 'PATCH', '/projects/71/participants/8/role', { roleId: 2 }],
  ['выход из проекта', () => api.projects.leave(71), 'POST', '/projects/71/leave'],
  ['удаление участника', () => api.projects.removeParticipant(71, 8), 'DELETE', '/projects/71/participants/8'],
  ['приглашение', () => api.projects.invite(71, 'reader@example.test'), 'POST', '/projects/71/invitations', { identifier: 'reader@example.test' }],
  ['список приглашений', () => api.projects.invitations(71), 'GET', '/projects/71/invitations'],
  ['отзыв приглашения', () => api.projects.cancelInvitation(71, 10), 'DELETE', '/projects/71/invitations/10'],
  ['принятие приглашения', () => api.invitations.accept(10), 'POST', '/invitations/10/accept'],
  ['отклонение приглашения', () => api.invitations.decline(10), 'POST', '/invitations/10/decline'],
  ['дерево задач', () => api.tasks.tree(71), 'GET', '/tasks/projects/71/tree'],
  ['переименование задачи', () => api.tasks.updateTitle(3, 'План'), 'PATCH', '/tasks/3/title', change],
  ['переименование подтипа', () => api.tasks.updateSubtypeTitle(3, 'ROADMAP', 'План'), 'PATCH', '/tasks/3/subtype-title', { type: 'ROADMAP', title: 'План' }],
  ['перенос дат', () => api.tasks.updateDates(3, '2026-03-05', undefined, true), 'PATCH', '/tasks/3/dates', { startDate: '2026-03-05', shiftChildren: true }],
  ['видимость задачи', () => api.tasks.visibility(3), 'GET', '/tasks/3/visibility'],
  ['изменение видимости задачи', () => api.tasks.setVisibility(3, [2]), 'PUT', '/tasks/3/visibility', { roleIds: [2] }],
  ['статусы задач', () => api.tasks.statuses(), 'GET', '/tasks/statuses'],
  ['статус задачи', () => api.tasks.setStatus(3, 1), 'PATCH', '/tasks/3/status', { statusId: 1 }],
  ['доска', () => api.kanban.getBoard(22), 'GET', '/kanban/todo/22/board'],
  ['добавление колонки', () => api.kanban.createColumn(22, 'План', 1), 'POST', '/kanban/columns', { todoTaskId: 22, title: 'План', position: 1 }],
  ['удаление пустой колонки', () => api.kanban.deleteColumn(6), 'DELETE', '/kanban/columns/6'],
  ['удаление колонки с переносом', () => api.kanban.deleteColumn(6, { moveTo: 7 }), 'DELETE', '/kanban/columns/6?moveTo=7'],
  ['удаление колонки с карточками', () => api.kanban.deleteColumn(6, { withCards: true }), 'DELETE', '/kanban/columns/6?withCards=true'],
  ['перемещение карточки', () => api.kanban.moveCard(50, 6, 0), 'PATCH', '/kanban/cards/50/move', { targetColumnId: 6, index: 0 }],
  ['изменение карточки', () => api.kanban.updateCardDetails(50, change), 'PATCH', '/kanban/cards/50/details', change],
  ['статус карточки', () => api.kanban.updateCardStatus(50, 1), 'PATCH', '/kanban/cards/50/status', { cardStatusId: 1 }],
  ['файлы карточки', () => api.kanban.cardFiles(50), 'GET', '/kanban/cards/50/files'],
  ['ссылка карточки', () => api.kanban.addCardLink(50, 'https://example.test/plan'), 'POST', '/kanban/cards/50/files', { url: 'https://example.test/plan' }],
  ['добавление исполнителя', () => api.kanban.addCardParticipant(50, 8), 'POST', '/kanban/cards/50/participants', { projectParticipantId: 8 }],
  ['удаление исполнителя', () => api.kanban.removeCardParticipant(50, 8), 'DELETE', '/kanban/cards/50/participants', { projectParticipantId: 8 }],
  ['прикрепление тега', () => api.kanban.addCardTag(50, 9), 'POST', '/kanban/cards/50/tags/9'],
  ['открепление тега', () => api.kanban.removeCardTag(50, 9), 'DELETE', '/kanban/cards/50/tags/9'],
  ['комментарии', () => api.kanban.comments(50), 'GET', '/kanban/cards/50/comments'],
  ['создание комментария', () => api.kanban.addComment(50, 'Сводка'), 'POST', '/kanban/cards/50/comments', { content: 'Сводка' }],
  ['изменение комментария', () => api.kanban.updateComment(9, 'Сводка'), 'PATCH', '/kanban/comments/9', { content: 'Сводка' }],
  ['удаление комментария', () => api.kanban.deleteComment(9), 'DELETE', '/kanban/comments/9'],
  ['права роли', () => api.roles.accessRights(), 'GET', '/roles/access-rights'],
  ['назначение роли', () => api.roles.assignToParticipant(8, 2), 'POST', '/roles/assign-to-participant', { participantId: 8, roleId: 2 }],
  ['теги Канбана', () => api.kanbanTags.listByProject(71), 'GET', '/kanban-tags/project/71'],
  ['новый тег Канбана', () => api.kanbanTags.create(71, 'Релиз', '#223344'), 'POST', '/kanban-tags/project/71', { name: 'Релиз', color: '#223344' }],
  ['отвязка тега Канбана', () => api.kanbanTags.removeFromCard(50, 9), 'DELETE', '/kanban-tags/remove-from-card', { cardId: 50, tagId: 9 }],
  ['теги задачи', () => api.taskTags.forTask(3), 'GET', '/task-tags/tasks/3'],
  ['замена тегов задачи', () => api.taskTags.setForTask(3, [9]), 'PUT', '/task-tags/tasks/3', { tagIds: [9] }],
  ['скрытые уведомления', () => api.notifications.list('hidden'), 'GET', '/notifications?folder=hidden'],
  ['прочитать основную папку', () => api.notifications.readAll(), 'POST', '/notifications/read-all?folder=main'],
  ['создание хранилища', () => api.storage.createFolder(71, 'План'), 'POST', '/storage/project/71', { name: 'План', roleIds: [] }],
  ['внешняя ссылка хранилища', () => api.storage.addLink(4, 'План', 'https://example.test/plan'), 'POST', '/storage/4/files',
    { resourceType: 'LINK', name: 'План', resourcePath: 'https://example.test/plan' }],
  ['предпросмотр сдвига', () => api.shifts.preview(71, shift), 'POST', '/task-shifts/projects/71/preview', shift],
  ['применение сдвига', () => api.shifts.apply(71, shift), 'POST', '/task-shifts/projects/71/apply', shift],
  ['отмена сдвига', () => api.shifts.undo(17), 'POST', '/task-shifts/17/undo'],
  ['каталог расширений с поиском', () => api.extensions.catalog('план & отчёт'), 'GET',
    '/extensions?q=%D0%BF%D0%BB%D0%B0%D0%BD%20%26%20%D0%BE%D1%82%D1%87%D1%91%D1%82'],
  ['список расширений проекта', () => api.extensions.forProject(71), 'GET', '/extensions/projects/71'],
  ['установка расширения', () => api.extensions.install(71, 4, ['ui:view']), 'POST', '/extensions/projects/71',
    { extension_id: 4, permissions: ['ui:view'] }],
  ['изменение прав расширения', () => api.extensions.patchInstall(71, 4, { enabled: false }), 'PATCH', '/extensions/projects/71/4', { enabled: false }],
  ['обновление расширения', () => api.extensions.updateInstall(71, 4, ['data:read']), 'POST', '/extensions/projects/71/4/update', { permissions: ['data:read'] }],
  ['удаление расширения проекта', () => api.extensions.removeInstall(71, 4), 'DELETE', '/extensions/projects/71/4'],
  ['аудит расширения', () => api.extensions.audit(71, 4), 'GET', '/extensions/projects/71/4/audit'],
  ['запись аудита', () => api.extensions.recordAudit(71, 4, [{ method: 'data.list', ok: false }]), 'POST', '/extensions/projects/71/4/audit',
    { entries: [{ method: 'data.list', ok: false }] }],
  ['чтение данных расширения', () => api.extensions.dataList(71, 4, 'release notes'), 'GET', '/extensions/projects/71/4/data/release%20notes'],
  ['запись данных расширения', () => api.extensions.dataSet(71, 4, 'release notes', 'a/b', 5), 'PUT', '/extensions/projects/71/4/data/release%20notes/a%2Fb', { value: 5 }],
  ['удаление данных расширения', () => api.extensions.dataRemove(71, 4, 'notes', 'a/b'), 'DELETE', '/extensions/projects/71/4/data/notes/a%2Fb'],
  ['очередь модерации', () => api.moderation.queue(), 'GET', '/moderation/queue'],
  ['список файлов версии', () => api.moderation.files(23), 'GET', '/moderation/versions/23/files'],
  ['текст файла версии', () => api.moderation.fileText(23, 'pages/help.html'), 'GET', '/moderation/versions/23/files?path=pages%2Fhelp.html'],
  ['решение модерации', () => api.moderation.approve(23), 'POST', '/moderation/versions/23/approve', {}],
  ['отклонение версии', () => api.moderation.reject(23, 'Описание'), 'POST', '/moderation/versions/23/reject', { note: 'Описание' }],
  ['закрытие жалобы', () => api.moderation.resolveReport(12), 'POST', '/moderation/reports/12/resolve'],
  ['назначение модератора', () => api.platform.addModerator('reader@example.test'), 'POST', '/platform/moderators', { identifier: 'reader@example.test' }],
  ['снятие модератора', () => api.platform.removeModerator(8), 'DELETE', '/platform/moderators/8'],
];

it.each(requests)('%s использует ожидаемый метод, адрес и тело', async (_title, run, method, path, body) => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ value: 1 })));
  expect(await run()).toEqual({ value: 1 });
  const headers = webHeaders(body === undefined ? {} : { 'Content-Type': 'application/json' });
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api' + path,
    { method, credentials: 'include', headers, body: body === undefined ? undefined : JSON.stringify(body) });
});

it('передаёт байты файла и кодирует кириллицу в заголовке', async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  const file = new File(['report'], 'План.txt', { type: 'text/plain' });
  await api.storage.uploadFile(4, file);
  await api.kanban.uploadCardFile(50, file);
  for (const [call, path] of [[1, '/api/storage/4/upload'], [2, '/api/kanban/cards/50/files/upload']] as const) {
    expect(fetchMock).toHaveBeenNthCalledWith(call, path, { method: 'POST', credentials: 'include', body: file, headers: webHeaders({
      'Content-Type': 'text/plain', 'X-File-Name': '%D0%9F%D0%BB%D0%B0%D0%BD.txt',
    }) });
  }
});

it('возвращает отчёт 422 для архива и сообщает об ошибках загрузки', async () => {
  const archive = new File(['archive'], 'plan.zip');
  const details = { ok: false, errors: ['нет манифеста'] };
  fetchMock.mockResolvedValueOnce(Response.json(details, { status: 422 }))
    .mockResolvedValueOnce(Response.json({ message: 'Запрещено' }, { status: 403 }))
    .mockRejectedValueOnce(new TypeError('network'));
  expect(await api.extensions.validate(archive)).toEqual(details);
  expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/extensions?dryRun=1', {
    method: 'POST', credentials: 'include', headers: webHeaders({ 'Content-Type': 'application/zip' }), body: archive,
  });
  await expect(api.extensions.upload(archive)).rejects.toMatchObject({ status: 403, message: 'Запрещено' });
  await expect(api.extensions.upload(archive)).rejects.toMatchObject({ status: 0 });
});

it('скачивает файл с авторизацией, освобождает URL и передаёт ошибку сервера', async () => {
  vi.useFakeTimers();
  const create = vi.fn(() => 'blob:fixture');
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  const downloads: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
  fetchMock.mockResolvedValueOnce(new Response('bytes'))
    .mockResolvedValueOnce(Response.json({ message: 'Файл удалён' }, { status: 404 }))
    .mockResolvedValueOnce(new Response('<p>Error</p>', { status: 500 }))
    .mockRejectedValueOnce(new TypeError('offline'));
  await api.kanban.downloadCardFile(19, 'План.txt');
  expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/kanban/files/19/download', { credentials: 'include', headers: webHeaders() });
  expect(downloads).toEqual(['План.txt']);
  expect(create).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  vi.advanceTimersByTime(10_000);
  expect(revoke).toHaveBeenCalledWith('blob:fixture');
  await expect(api.storage.download(20, 'План.txt')).rejects.toMatchObject({ status: 404, message: 'Файл удалён' });
  await expect(api.storage.download(20, 'План.txt')).rejects.toMatchObject({ status: 500, message: 'Ошибка сервера (500)' });
  await expect(api.storage.download(20, 'План.txt')).rejects.toMatchObject({ status: 0 });
});
