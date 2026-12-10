import type { KanbanCard, KanbanColumn, KanbanTag, Participant, TaskNode } from '../types';

export const createdAt = '2026-03-05T12:00:00Z';
export const tag: KanbanTag = { id: 8, name: 'Релиз', color_code: '#224466', project_id: 1 };
export const members: Participant[] = ['Анна', 'Олег', 'Ирина', 'Сергей'].map((username, index) => ({
  participant_id: 20 + index, user_id: 3 + index, username, email: 'user' + index + '@example.test',
  avatar_url: null, roles: [],
}));
export const card: KanbanCard = {
  id: 31, kanban_column_id: 11, title: 'Проверить сборку', description: 'План проверки',
  status_id: 0, position: 1, created_at: createdAt, work_date: createdAt, tags: [tag],
  participants: members.map((member) => ({ ...member, avatar_url: null })), comments_count: 2, files_count: 1,
};
export const columns: KanbanColumn[] = [
  { column_id: 11, column_title: 'К выполнению', column_color: '#c0392b', position: 1, cards: [card] },
  { column_id: 12, column_title: 'Готово', column_color: null, position: 2, cards: [] },
];
export const todo: TaskNode = {
  id: 6, project_id: 1, type: 'TODO', title: 'Проверка релиза', start_date: null, end_date: null,
  parent_roadmap_id: 5, status_id: 3, tags: [], visible_roles: [], children: [],
};
export const root: TaskNode = { ...todo, id: 5, type: 'ROADMAP', title: 'Годовой план', parent_roadmap_id: null, children: [todo] };
